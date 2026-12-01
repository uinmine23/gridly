// Transform math, hit-testing and crop math.
//
// Crop model (all units are pixels of the ORIGINAL image):
//   The image is rotated by `angle` degrees around its own center. In that
//   rotated frame, the crop is an axis-aligned rect centered at (cx, cy)
//   (relative to the image center) with size cw × ch.

export const DEG = Math.PI / 180;

export function rot(x, y, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}

export function itemCorners(it) {
  const hw = it.w / 2;
  const hh = it.h / 2;
  const a = it.rotation * DEG;
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => {
    const [rx, ry] = rot(x, y, a);
    return [it.cx + rx, it.cy + ry];
  });
}

export function bounds(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

export function toLocal(it, x, y) {
  return rot(x - it.cx, y - it.cy, -it.rotation * DEG);
}

export function hitItem(it, x, y) {
  const [lx, ly] = toLocal(it, x, y);
  return Math.abs(lx) <= it.w / 2 && Math.abs(ly) <= it.h / 2;
}

export function toWorldFromLocal(it, lx, ly) {
  const [rx, ry] = rot(lx, ly, it.rotation * DEG);
  return [it.cx + rx, it.cy + ry];
}

// ---------- crop ----------

export function largestRect(iw, ih, aspect) {
  if (!aspect) return [iw, ih];
  if (iw / ih > aspect) return [ih * aspect, ih];
  return [iw, iw / aspect];
}

export function defaultCrop(iw, ih, aspect = null, ratio = 'free') {
  const [cw, ch] = largestRect(iw, ih, aspect);
  return { cx: 0, cy: 0, cw, ch, angle: 0, ratio };
}

export function cropFits(c, iw, ih, eps = 0.5) {
  const a = -c.angle * DEG;
  const hw = c.cw / 2;
  const hh = c.ch / 2;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const [x, y] = rot(c.cx + sx * hw, c.cy + sy * hh, a);
    if (Math.abs(x) > iw / 2 + eps || Math.abs(y) > ih / 2 + eps) return false;
  }
  return true;
}

// Looser rule used once the picture has been zoomed out to be smaller than
// its frame. Per axis: if the crop is smaller than the picture it must stay
// on the picture; if it is bigger, the picture must stay inside the frame.
export function cropLoose(c, iw, ih, eps = 0.5) {
  if (cropFits(c, iw, ih, eps)) return true;
  const a = c.angle * DEG;
  const bw = Math.abs(iw * Math.cos(a)) + Math.abs(ih * Math.sin(a));
  const bh = Math.abs(iw * Math.sin(a)) + Math.abs(ih * Math.cos(a));
  const okX = Math.abs(c.cx) <= Math.abs(c.cw - bw) / 2 + eps;
  const okY = Math.abs(c.cy) <= Math.abs(c.ch - bh) / 2 + eps;
  return okX && okY;
}

// Is this crop "zoomed out" (picture smaller than the frame on some side)?
export const isZoomedOut = (c, iw, ih) => !cropFits(c, iw, ih, 1);

// Slide the crop center toward the picture center until cropLoose holds.
export function looseCenter(c, iw, ih) {
  if (cropLoose(c, iw, ih)) return c;
  const moved = (t) => ({ ...c, cx: c.cx * (1 - t), cy: c.cy * (1 - t) });
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (cropLoose(moved(m), iw, ih)) hi = m;
    else lo = m;
  }
  return moved(hi);
}

// Make the crop fit inside the (rotated) image: first slide it toward the
// center, then shrink it if sliding alone is not enough.
export function clampCrop(c, iw, ih) {
  if (cropFits(c, iw, ih)) return c;
  const moved = (k) => ({ ...c, cx: c.cx * (1 - k), cy: c.cy * (1 - k) });
  if (cropFits(moved(1), iw, ih)) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 24; i++) {
      const m = (lo + hi) / 2;
      if (cropFits(moved(m), iw, ih)) hi = m;
      else lo = m;
    }
    return moved(hi);
  }
  const shr = (k) => ({ ...c, cx: 0, cy: 0, cw: c.cw * k, ch: c.ch * k });
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (cropFits(shr(m), iw, ih)) lo = m;
    else hi = m;
  }
  return shr(lo);
}

export function lerpCrop(a, b, t) {
  return {
    ...b,
    cx: a.cx + (b.cx - a.cx) * t,
    cy: a.cy + (b.cy - a.cy) * t,
    cw: a.cw + (b.cw - a.cw) * t,
    ch: a.ch + (b.ch - a.ch) * t,
  };
}

// Move from `from` toward `to` as far as possible while staying inside.
export function towardFit(from, to, iw, ih) {
  if (cropFits(to, iw, ih)) return to;
  if (!cropFits(from, iw, ih)) return clampCrop(to, iw, ih);
  let lo = 0, hi = 1;
  for (let i = 0; i < 20; i++) {
    const m = (lo + hi) / 2;
    if (cropFits(lerpCrop(from, to, m), iw, ih)) lo = m;
    else hi = m;
  }
  return lerpCrop(from, to, lo);
}

// Largest t in [0,1] for which make(t) fits inside the image (make(0) is
// assumed to be the current, valid state).
function searchFit(make, iw, ih, check = cropFits) {
  if (check(make(1), iw, ih)) return 1;
  if (!check(make(0), iw, ih)) return 0;
  let lo = 0, hi = 1;
  for (let i = 0; i < 22; i++) {
    const m = (lo + hi) / 2;
    if (check(make(m), iw, ih)) lo = m;
    else hi = m;
  }
  return lo;
}

// Move the crop by (dx, dy) from c0. When it hits the image edge it keeps
// sliding along the axis that is still free, so it follows the mouse.
export function panCrop(c0, dx, dy, iw, ih) {
  const at = (x, y) => ({ ...c0, cx: c0.cx + x, cy: c0.cy + y });
  // zoomed-out pictures move freely inside their frame
  const check = isZoomedOut(c0, iw, ih) ? cropLoose : cropFits;
  if (check(at(dx, dy), iw, ih)) return at(dx, dy);
  const tx = searchFit((t) => at(dx * t, 0), iw, ih, check);
  const ty1 = searchFit((t) => at(dx * tx, dy * t), iw, ih, check);
  const ty = searchFit((t) => at(0, dy * t), iw, ih, check);
  const tx2 = searchFit((t) => at(dx * t, dy * ty), iw, ih, check);
  const cands = [at(dx * tx, dy * ty1), at(dx * tx2, dy * ty)];
  // When the picture is straightened, also slide along the picture's own
  // axes so a tight crop can still travel along the tilted picture.
  if (c0.angle) {
    const a = c0.angle * DEG;
    const u = [Math.cos(a), Math.sin(a)];
    const v = [-Math.sin(a), Math.cos(a)];
    const du = dx * u[0] + dy * u[1];
    const dv = dx * v[0] + dy * v[1];
    for (const [p, q, dp, dq] of [[u, v, du, dv], [v, u, dv, du]]) {
      const t1 = searchFit((t) => at(p[0] * dp * t, p[1] * dp * t), iw, ih, check);
      const bx = p[0] * dp * t1, by = p[1] * dp * t1;
      const t2 = searchFit((t) => at(bx + q[0] * dq * t, by + q[1] * dq * t), iw, ih, check);
      cands.push(at(bx + q[0] * dq * t2, by + q[1] * dq * t2));
    }
  }
  // pick the candidate that lands closest to where the mouse wants it
  const err = (c) => Math.hypot(c.cx - (c0.cx + dx), c.cy - (c0.cy + dy));
  return cands.reduce((best, c) => (err(c) < err(best) ? c : best));
}

// A photo's visible "frame" f = {cx, cy, w, h} on the canvas shows crop c at
// scale k = f.w / c.cw. Moving the frame's edges (d = {l, r, t, b}, positive =
// outward) reveals or hides picture while the picture itself stays put.
export function applyEdges(f, c, rotDeg, sx, sy, d) {
  const k = f.w / c.cw;
  const l = d.l || 0, r = d.r || 0, t = d.t || 0, b = d.b || 0;
  const [wx, wy] = rot((r - l) / 2, (b - t) / 2, rotDeg * DEG);
  return {
    f: { cx: f.cx + wx, cy: f.cy + wy, w: f.w + l + r, h: f.h + t + b },
    c: {
      ...c,
      cw: c.cw + (l + r) / k,
      ch: c.ch + (t + b) / k,
      cx: c.cx + (((r - l) / 2) * sx) / k,
      cy: c.cy + (((b - t) / 2) * sy) / k,
    },
  };
}

// applyEdges, limited so the crop stays inside the picture and the frame
// does not get smaller than minSize.
export function edgesClamped(f, c, rotDeg, sx, sy, d, iw, ih, minSize = 40) {
  const make = (t) => applyEdges(f, c, rotDeg, sx, sy, { l: (d.l || 0) * t, r: (d.r || 0) * t, t: (d.t || 0) * t, b: (d.b || 0) * t });
  const ok = (t) => {
    const res = make(t);
    return res.f.w >= minSize && res.f.h >= minSize && cropFits(res.c, iw, ih);
  };
  if (ok(1)) return make(1);
  let lo = 0, hi = 1;
  for (let i = 0; i < 22; i++) {
    const m = (lo + hi) / 2;
    if (ok(m)) lo = m;
    else hi = m;
  }
  return make(lo);
}

// Resize a photo's frame by moving edges (like SCRL). Pulling an edge
// inward trims the picture. Pulling it outward first reveals hidden picture;
// once there is no more picture on that side, the picture is enlarged
// (anchored at the opposite edge/corner) so the frame can keep growing to
// any shape.
export function resizeFrame(f, c, rotDeg, sx, sy, d, iw, ih, minSize = 40) {
  const dd = { l: d.l || 0, r: d.r || 0, t: d.t || 0, b: d.b || 0 };
  // never smaller than minSize
  const fixAxis = (a, b, size) => {
    const total = dd[a] + dd[b];
    if (size + total < minSize && total < 0) {
      const k = (minSize - size) / total;
      dd[a] *= k;
      dd[b] *= k;
    }
  };
  fixAxis('l', 'r', f.w);
  fixAxis('t', 'b', f.h);
  const res = applyEdges(f, c, rotDeg, sx, sy, dd);
  if (isZoomedOut(c, iw, ih)) return { f: res.f, c: looseCenter(res.c, iw, ih) };
  if (cropFits(res.c, iw, ih)) return res;

  // anchor = middle of the fixed side(s), in crop coordinates
  const k = f.w / c.cw;
  const ax = dd.l && !dd.r ? res.f.w / 2 : dd.r && !dd.l ? -res.f.w / 2 : 0;
  const ay = dd.t && !dd.b ? res.f.h / 2 : dd.b && !dd.t ? -res.f.h / 2 : 0;
  const Ax = res.c.cx + (ax * sx) / k;
  const Ay = res.c.cy + (ay * sy) / k;
  const make = (s) => ({
    ...res.c,
    cx: Ax + (res.c.cx - Ax) * s,
    cy: Ay + (res.c.cy - Ay) * s,
    cw: res.c.cw * s,
    ch: res.c.ch * s,
  });
  const minS = 24 / Math.min(res.c.cw, res.c.ch);
  if (!cropFits(make(minS), iw, ih)) return { f: res.f, c: clampCrop(res.c, iw, ih) };
  let lo = minS, hi = 1;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (cropFits(make(m), iw, ih)) lo = m;
    else hi = m;
  }
  return { f: res.f, c: make(lo) };
}

// SCRL-style side handle: the frame's edge moves (opposite edge stays), but
// the crop keeps its center, so the picture stays centered in the new frame
// at the same size. If the frame outgrows the picture, the picture is
// enlarged just enough to fill it.
export function resizeFrameCentered(f, c, rotDeg, d, iw, ih, minSize = 40) {
  const dd = { l: d.l || 0, r: d.r || 0, t: d.t || 0, b: d.b || 0 };
  if (f.w + dd.l + dd.r < minSize) {
    const k = (minSize - f.w) / (dd.l + dd.r);
    dd.l *= k; dd.r *= k;
  }
  if (f.h + dd.t + dd.b < minSize) {
    const k = (minSize - f.h) / (dd.t + dd.b);
    dd.t *= k; dd.b *= k;
  }
  const [wx, wy] = rot((dd.r - dd.l) / 2, (dd.b - dd.t) / 2, rotDeg * DEG);
  const nf = { cx: f.cx + wx, cy: f.cy + wy, w: f.w + dd.l + dd.r, h: f.h + dd.t + dd.b };
  const k = f.w / c.cw;
  const make = (s) => ({ ...c, cw: (nf.w / k) * s, ch: (nf.h / k) * s });
  if (isZoomedOut(c, iw, ih)) return { f: nf, c: looseCenter(make(1), iw, ih) };
  if (cropFits(make(1), iw, ih)) return { f: nf, c: make(1) };
  // zoom the picture in (smaller crop, same center) until it fits
  const minS = 24 / Math.min(nf.w / k, nf.h / k);
  if (!cropFits(make(minS), iw, ih)) return { f: nf, c: clampCrop(make(1), iw, ih) };
  let lo = minS, hi = 1;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (cropFits(make(m), iw, ih)) lo = m;
    else hi = m;
  }
  return { f: nf, c: make(lo) };
}

// After the crop changed size/center at the same scale k, where must the
// frame go so the picture does not move on the canvas?
export function frameForCrop(f, cOld, cNew, rotDeg, sx, sy) {
  const k = f.w / cOld.cw;
  const [wx, wy] = rot((cNew.cx - cOld.cx) * sx * k, (cNew.cy - cOld.cy) * sy * k, rotDeg * DEG);
  return { cx: f.cx + wx, cy: f.cy + wy, w: cNew.cw * k, h: cNew.ch * k };
}

// Zoom the picture inside a fixed frame (f < 1 zooms in).
export function zoomCrop(c, f, iw, ih) {
  const cand = { ...c, cw: c.cw * f, ch: c.ch * f };
  if (cropFits(cand, iw, ih)) return cand;
  return clampCrop(cand, iw, ih);
}

// Make the crop fit by zooming in around its own center (used when
// straightening), falling back to moving it.
export function fitByZoom(c, iw, ih, loose = false) {
  if (cropFits(c, iw, ih)) return c;
  if (loose) return looseCenter(c, iw, ih);
  const make = (t) => ({ ...c, cw: c.cw * (1 - t * 0.98), ch: c.ch * (1 - t * 0.98) });
  if (!cropFits(make(1), iw, ih)) return clampCrop(c, iw, ih);
  // smallest zoom-in that fits
  let lo = 0, hi = 1;
  for (let i = 0; i < 22; i++) {
    const m = (lo + hi) / 2;
    if (cropFits(make(m), iw, ih)) hi = m;
    else lo = m;
  }
  return make(hi);
}

// Change the crop's aspect ratio but keep its zoom level, center and angle.
export function refitCrop(c, aspect, iw, ih) {
  const [bw] = largestRect(iw, ih, c.cw / c.ch);
  const z = Math.min(1, c.cw / bw);
  const [nw, nh] = largestRect(iw, ih, aspect);
  return clampCrop({ ...c, cw: nw * z, ch: nh * z }, iw, ih);
}
