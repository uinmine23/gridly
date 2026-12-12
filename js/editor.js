// The canvas editor: draws the strip, handles selection, move/scale/rotate,
// snapping, cell drag-to-swap, pan and zoom.
import { el, icon } from './util.js';
import { SLIDE_W, slideH, findItem, swapFrames, moveSlideTo } from './state.js';
import { drawItems, drawCropped } from './render.js';
import { isGrid, hitGridCell, cellFrame, refitGridCells } from './grid.js';
import {
  itemCorners, bounds, hitItem, toWorldFromLocal, rot, DEG,
  panCrop, resizeFrame, resizeFrameCentered, zoomCrop,
} from './geometry.js';

// edge handles: side, outward normal in the photo's local space
const EDGES = [
  { side: 'l', n: [-1, 0] },
  { side: 'r', n: [1, 0] },
  { side: 't', n: [0, -1] },
  { side: 'b', n: [0, 1] },
];
const CORNER_SIDES = [['l', 't'], ['r', 't'], ['r', 'b'], ['l', 'b']];

const ACCENT = '#4f8cff';
const GUIDE = '#ff4fa3';

export function createEditor(app, host) {
  const canvas = el('canvas', { class: 'editor-canvas' });
  const overlay = el('div', { class: 'editor-overlay' });
  host.append(canvas, overlay);
  const ctx = canvas.getContext('2d');

  const view = { zoom: 0.2, panX: 40, panY: 40 };
  let dpr = 1, vw = 1, vh = 1;
  let drag = null;
  let guides = [];
  let spaceDown = false;
  let raf = 0;
  let tags = [];
  const addBtn = el('button', { class: 'add-slide', title: 'Add slide', onclick: () => app.slides.addAtEnd() }, icon('plus'));
  // small floating bar above the selection: delete, duplicate, lock
  const selBar = el('div', { class: 'sel-bar' });
  let selBarKey = '';
  overlay.append(addBtn, selBar);

  // zoom bar (bottom right): − slider + percent Fit. 100% = whole carousel fits.
  const zRange = el('input', { type: 'range', min: -2, max: 3, step: 0.01, value: 0, class: 'zoom-range', title: 'Zoom' });
  const zLabel = el('button', { class: 'zoom-pct', title: 'Fit to window (⌘0)' }, '100%');
  const zStep = (f) => zoomTo(view.zoom * f);
  const zoomBar = el('div', { class: 'zoom-bar' },
    el('button', { class: 'zoom-btn', title: 'Zoom out', onclick: () => zStep(1 / 1.25) }, icon('zoomOut')),
    zRange,
    el('button', { class: 'zoom-btn', title: 'Zoom in', onclick: () => zStep(1.25) }, icon('zoomIn')),
    zLabel);
  zRange.addEventListener('input', () => zoomTo(fitZoom() * Math.pow(2, Number(zRange.value))));
  zLabel.addEventListener('click', () => fit());
  zoomBar.addEventListener('pointerdown', (e) => e.stopPropagation());
  host.append(zoomBar);
  function updateZoomBar() {
    const rel = view.zoom / fitZoom();
    if (document.activeElement !== zRange) zRange.value = Math.log2(rel);
    zLabel.textContent = Math.round(rel * 100) + '%';
  }

  const W = SLIDE_W;
  const H = () => slideH(app.project.ratio);
  const N = () => app.project.slides.length;

  // pointer position inside the canvas (from clientX/Y, which stays correct
  // even when the page is scaled)
  const ox = (e) => e.clientX - canvas.getBoundingClientRect().left;
  const oy = (e) => e.clientY - canvas.getBoundingClientRect().top;
  // Slides are drawn GAP screen pixels apart (editor only, never exported),
  // so slide k is shifted right by k * GAP. A point exactly on a seam belongs
  // to the slide on its `hint` side (-1 left, +1 right, 0 = middle of the gap).
  const GAP = 6;
  let fixedK = null; // while cropping, the whole frame uses one slide's shift
  function slideOf(x, hint = 0) {
    const n = N();
    const q = x / W, r = Math.round(q);
    let k = Math.floor(q);
    if (Math.abs(q - r) < 1e-7 && r > 0 && r < n) k = hint < 0 ? r - 1 : hint > 0 ? r : r - 0.5;
    return Math.max(0, Math.min(n - 1, k));
  }
  const gapOff = (x, hint) => (fixedK != null ? fixedK : slideOf(x, hint)) * GAP;
  const toScreen = (x, y, hint = 0) => [x * view.zoom + view.panX + gapOff(x, hint), y * view.zoom + view.panY];
  function toWorld(sx, sy) {
    const wy = (sy - view.panY) / view.zoom;
    const u = sx - view.panX;
    if (fixedK != null) return [(u - fixedK * GAP) / view.zoom, wy];
    const n = N(), sw = W * view.zoom, step = sw + GAP;
    const k = Math.floor(u / step);
    if (k < 0) return [u / view.zoom, wy];
    if (k > n - 1) return [(u - (n - 1) * GAP) / view.zoom, wy];
    const local = u - k * step;
    return [local > sw ? (k + 1) * W : k * W + local / view.zoom, wy]; // inside a gap = on the seam
  }
  // an item's corners on screen (corners on a seam stay with the item's side)
  const cornersOnScreen = (f) => itemCorners(f).map(([x, y]) => toScreen(x, y, Math.sign(f.cx - x)));
  // keep world point (wx, wy) under screen point (sx, sy) at zoom z
  function anchorView(wx, wy, sx, sy, z) {
    view.zoom = z;
    view.panX = sx - wx * z - gapOff(wx, 0);
    view.panY = sy - wy * z;
  }

  function resize() {
    const r = host.getBoundingClientRect();
    vw = Math.max(1, r.width);
    vh = Math.max(1, r.height);
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    canvas.style.width = vw + 'px';
    canvas.style.height = vh + 'px';
    if (autoFit) fit();
    else paint();
  }
  // Keep the strip fitted to the window until the user pans or zooms.
  let autoFit = true;
  new ResizeObserver(resize).observe(host);

  // room left around the strip when fitting (less on a phone)
  // (on iPhone/iPad the floating controls cover some of the top and bottom)
  const insets = () => (app.fitInsets ? app.fitInsets() : { top: 0, bottom: 0 });
  const fitZoom = () => {
    const padX = vw < 600 ? 70 : 150;
    const ins = insets();
    const avail = vh - ins.top - ins.bottom;
    return Math.max(0.01, Math.min((vw - padX - (N() - 1) * GAP) / (W * N()), (avail - (ins.top ? 90 : 130)) / H()));
  };
  // zoom keeping the screen point (sx, sy) still (default: the middle)
  function zoomTo(z, sx = vw / 2, sy = vh / 2) {
    z = Math.min(4, Math.max(0.01, z));
    const [wx, wy] = toWorld(sx, sy);
    anchorView(wx, wy, sx, sy, z);
    autoFit = false;
    draw();
  }

  function fit() {
    if (!app.project) return;
    const sw = W * N();
    const sh = H();
    view.zoom = fitZoom();
    const padX = vw < 600 ? 70 : 150;
    view.panX = (vw - sw * view.zoom - (N() - 1) * GAP) / 2 - 18;
    const ins = insets();
    view.panY = ins.top + (vh - ins.top - ins.bottom - sh * view.zoom) / 2 - 14;
    autoFit = true;
    draw();
  }

  function draw() {
    if (!raf) raf = requestAnimationFrame(paint);
  }

  function centerSlide() {
    const [x] = toWorld(vw / 2, vh / 2);
    return Math.max(0, Math.min(N() - 1, Math.floor(x / W)));
  }

  // ---------- hit testing ----------
  // The grid cell under (x, y), if the top-most thing there is a grid.
  function hitCell(x, y) {
    const it = hitTopItem(x, y);
    if (!isGrid(it)) return null;
    const ci = hitGridCell(it, x, y);
    return ci >= 0 ? { id: it.id, ci, g: it } : null;
  }

  // The frame under (x, y): a collage cell or a free photo (even empty).
  function hitFrame(x, y) {
    const it = hitTopItem(x, y);
    if (!it) return null;
    if (isGrid(it)) {
      const ci = hitGridCell(it, x, y);
      return ci >= 0 ? { kind: 'cell', id: it.id, ci } : null;
    }
    return { kind: 'item', id: it.id };
  }
  function frameOf(ref) {
    const it = findItem(app.project, ref.id);
    if (!it) return null;
    if (ref.kind === 'cell') {
      const f = cellFrame(it, ref.ci);
      return f && { ...f, rotation: it.rotation };
    }
    return it;
  }
  function imageOf(ref) {
    const it = findItem(app.project, ref.id);
    if (!it) return null;
    return ref.kind === 'cell' ? it.cells[ref.ci] && it.cells[ref.ci].imageId : it.imageId;
  }

  function hitTopItem(x, y) {
    const items = app.project.items;
    for (let i = items.length - 1; i >= 0; i--) if (hitItem(items[i], x, y)) return items[i];
    return null;
  }

  function rotateHandlePos(it) {
    const [wx, wy] = toWorldFromLocal(it, 0, it.h / 2);
    const [bx, by] = toScreen(wx, wy, Math.sign(it.cx - wx));
    const [dx, dy] = rot(0, 1, it.rotation * DEG);
    return [bx + dx * 28, by + dy * 28, bx, by];
  }

  // Screen positions of the mid-edge handles (hidden when the side is short).
  function edgeHandles(it) {
    return EDGES.map((e) => {
      const len = (e.n[0] ? it.h : it.w) * view.zoom;
      const [wx, wy] = toWorldFromLocal(it, (e.n[0] * it.w) / 2, (e.n[1] * it.h) / 2);
      const [x, y] = toScreen(wx, wy, Math.sign(it.cx - wx));
      return { ...e, x, y, show: len > 46 };
    });
  }

  function hitHandle(it, sx, sy, { rotate = true, edges = true } = {}) {
    const pts = cornersOnScreen(it);
    const R = touchMode ? 22 : 11; // fingers need a bigger target
    for (let i = 0; i < 4; i++) if (Math.hypot(pts[i][0] - sx, pts[i][1] - sy) < R) return { type: 'corner', i };
    if (edges) for (const e of edgeHandles(it)) if (e.show && Math.hypot(e.x - sx, e.y - sy) < R) return { type: 'edge', ...e };
    if (rotate) {
      const [rx, ry] = rotateHandlePos(it);
      if (Math.hypot(rx - sx, ry - sy) < (touchMode ? 24 : 13)) return { type: 'rotate' };
    }
    return null;
  }

  // world delta -> photo-local delta
  const localDelta = (dx, dy, rotDeg) => rot(dx, dy, -rotDeg * DEG);

  // Is world point (x, y) on the (full, uncropped) picture being cropped?
  function onFullPicture(x, y, cc) {
    const k = cc.frame.w / cc.c.cw;
    const [lx, ly] = localDelta(x - cc.frame.cx, y - cc.frame.cy, cc.rot);
    const qx = cc.c.cx + (lx * cc.sx) / k;
    const qy = cc.c.cy + (ly * cc.sy) / k;
    const [ix, iy] = rot(qx, qy, -cc.c.angle * DEG);
    return Math.abs(ix) <= cc.iw / 2 && Math.abs(iy) <= cc.ih / 2;
  }

  function cellAtClient(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    const [x, y] = toWorld(clientX - r.left, clientY - r.top);
    return hitCell(x, y);
  }
  function frameAtClient(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    const [x, y] = toWorld(clientX - r.left, clientY - r.top);
    return hitFrame(x, y);
  }

  // ---------- snapping ----------
  // Lines things snap to: slide edges, seams and centers, plus the edges and
  // centers of every other photo / collage (so pictures line up together).
  function snapLines(excludeId) {
    const lx = [], ly = [0, H() / 2, H()];
    for (let k = 0; k <= N(); k++) {
      lx.push(k * W);
      if (k < N()) lx.push(k * W + W / 2);
    }
    // slide lines come first and are marked, so they can win over the edge
    // of another photo that sits just past the slide edge
    lx.slide = lx.length;
    ly.slide = ly.length;
    for (const o of app.project.items) {
      if (o.id === excludeId) continue;
      const b = bounds(itemCorners(o));
      lx.push(b.minX, (b.minX + b.maxX) / 2, b.maxX);
      ly.push(b.minY, (b.minY + b.maxY) / 2, b.maxY);
    }
    return { lx, ly };
  }
  // the closest line to any of the values vs within the snap distance:
  // slide edges / seams / centers first, other photos only if none is near
  function bestSnap(vs, lines) {
    const thr = snapThr();
    const n = lines.slide ?? lines.length;
    for (const [from, to] of [[0, n], [n, lines.length]]) {
      let best = null;
      for (const v of vs) for (let i = from; i < to; i++) {
        const d = lines[i] - v;
        if (Math.abs(d) < thr && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, L: lines[i] };
      }
      if (best) return best;
    }
    return null;
  }
  // snap distance in screen pixels: wider for a finger than for a mouse
  const snapThr = () => (touchMode ? 18 : 10) / view.zoom;
  // nearest line to value v within the snap distance: { d, L } or null
  function nearest(v, lines) {
    return bestSnap([v], lines);
  }

  // Snap a side handle being dragged (straight items only) to guide lines.
  function snapEdge(it, f0, h, d, off) {
    guides = [];
    if (off || Math.abs(it.rotation) > 0.01) return d;
    const { lx, ly } = snapLines(it.id);
    if (h.n[0]) {
      const pos = f0.cx + h.n[0] * (f0.w / 2 + d);
      const sn = nearest(pos, lx);
      if (!sn) return d;
      guides = [{ x: sn.L }];
      return (sn.L - f0.cx) * h.n[0] - f0.w / 2;
    }
    const pos = f0.cy + h.n[1] * (f0.h / 2 + d);
    const sn = nearest(pos, ly);
    if (!sn) return d;
    guides = [{ y: sn.L }];
    return (sn.L - f0.cy) * h.n[1] - f0.h / 2;
  }

  function snapMove(it, ncx, ncy) {
    const b = bounds(itemCorners({ ...it, cx: ncx, cy: ncy }));
    const xs = [b.minX, ncx, b.maxX];
    const ys = [b.minY, ncy, b.maxY];
    const { lx, ly } = snapLines(it.id);
    const bx = bestSnap(xs, lx);
    const by = bestSnap(ys, ly);
    const g = [];
    if (bx) { ncx += bx.d; g.push({ x: bx.L }); }
    if (by) { ncy += by.d; g.push({ y: by.L }); }
    return { ncx, ncy, g };
  }

  // ---------- painting ----------
  function paint() {
    raf = 0;
    const p = app.project;
    if (!p) return;
    const h = H(), n = N();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0e0f11';
    ctx.fillRect(0, 0, vw, vh);

    const cc0 = app.cropper.active ? app.cropper.ctx() : null;
    fixedK = cc0 ? slideOf(cc0.frame.cx) : null;
    // each slide is drawn on its own, shifted by its gap, so the gap is real
    // empty space and never covers part of a photo
    for (let k = 0; k < n; k++) {
      ctx.setTransform(dpr * view.zoom, 0, 0, dpr * view.zoom, dpr * (view.panX + k * GAP), dpr * view.panY);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.save();
      ctx.beginPath();
      ctx.rect(k * W, 0, W, h);
      ctx.clip();
      ctx.fillStyle = p.background;
      ctx.fillRect(k * W, 0, W, h);
      drawItems(ctx, p, app.getPreview, { placeholders: true });
      ctx.restore();
    }

    // screen-space overlays
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const [x0, y0] = toScreen(0, 0);
    const [x1, y1] = toScreen(W * n, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    for (let k = 0; k < n; k++) {
      const [a] = toScreen(k * W, 0, 1), [b] = toScreen((k + 1) * W, 0, -1);
      ctx.strokeRect(Math.round(a) - 0.5, Math.round(y0) - 0.5, Math.round(b - a) + 1, Math.round(y1 - y0) + 1);
    }

    for (const g of guides) {
      ctx.strokeStyle = GUIDE;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (g.x != null) {
        const sx = Math.round(toScreen(g.x, 0)[0]) + 0.5;
        ctx.moveTo(sx, y0 - 12);
        ctx.lineTo(sx, y1 + 12);
      } else {
        const sy = Math.round(toScreen(0, g.y)[1]) + 0.5;
        ctx.moveTo(x0 - 12, sy);
        ctx.lineTo(x1 + 12, sy);
      }
      ctx.stroke();
    }

    if (slideDrag) drawSlideDrag();
    if (app.cropper.active) drawCropMode();
    else drawSelection();

    if (drag && drag.mode === 'swap') drawSwap();
    updateOverlay();
  }

  function drawEdgeBars(it, color, fill) {
    const a = it.rotation * DEG;
    for (const e of edgeHandles(it)) {
      if (!e.show) continue;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(a + (e.n[0] ? Math.PI / 2 : 0));
      ctx.beginPath();
      ctx.roundRect(-11, -3.5, 22, 7, 3.5);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawCropMode() {
    const cc = app.cropper.ctx();
    if (!cc) return;
    const f = cc.frame;
    const c = cc.c;
    const k = f.w / c.cw;
    // dim everything, then show the whole picture faded and the kept part solid
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, 0, vw, vh);
    ctx.save();
    ctx.setTransform(dpr * view.zoom, 0, 0, dpr * view.zoom, dpr * (view.panX + (fixedK || 0) * GAP), dpr * view.panY);
    ctx.globalAlpha = 0.42;
    ctx.translate(f.cx, f.cy);
    ctx.rotate(cc.rot * DEG);
    ctx.scale(cc.sx * k, cc.sy * k);
    ctx.translate(-c.cx, -c.cy);
    ctx.rotate(c.angle * DEG);
    ctx.drawImage(cc.src.bitmap, -cc.iw / 2, -cc.ih / 2, cc.iw, cc.ih);
    ctx.restore();
    ctx.save();
    ctx.setTransform(dpr * view.zoom, 0, 0, dpr * view.zoom, dpr * (view.panX + (fixedK || 0) * GAP), dpr * view.panY);
    drawCropped(ctx, cc.src, c, f.cx, f.cy, f.w, f.h, cc.rot, cc.sx < 0, cc.sy < 0);
    ctx.restore();

    // frame: thirds grid, outline, corner brackets, edge bars
    const fi = { ...f, rotation: cc.rot };
    const pts = cornersOnScreen(fi);
    const L = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const t of [1 / 3, 2 / 3]) {
      const a = L(pts[0], pts[1], t), b = L(pts[3], pts[2], t);
      const d = L(pts[0], pts[3], t), e = L(pts[1], pts[2], t);
      ctx.moveTo(...a); ctx.lineTo(...b);
      ctx.moveTo(...d); ctx.lineTo(...e);
    }
    ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    if (!cc.isCell) {
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const p0 = pts[i];
        const pa = pts[(i + 1) % 4], pb = pts[(i + 3) % 4];
        const da = Math.hypot(pa[0] - p0[0], pa[1] - p0[1]), db = Math.hypot(pb[0] - p0[0], pb[1] - p0[1]);
        const s = Math.min(20, da / 3, db / 3);
        ctx.beginPath();
        ctx.moveTo(p0[0] + ((pa[0] - p0[0]) / da) * s, p0[1] + ((pa[1] - p0[1]) / da) * s);
        ctx.lineTo(p0[0], p0[1]);
        ctx.lineTo(p0[0] + ((pb[0] - p0[0]) / db) * s, p0[1] + ((pb[1] - p0[1]) / db) * s);
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
      if (!cc.lock) drawEdgeBars(fi, '#fff', 'rgba(0,0,0,0.6)');
    }
  }

  function drawSelection() {
    const sel = app.selection;
    if (!sel) return;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = ACCENT;
    if (sel.type === 'item') {
      const it = findItem(app.project, sel.id);
      if (!it) return;
      const pts = cornersOnScreen(it);
      if (it.locked) ctx.setLineDash([6, 4]);
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      if (it.locked) return; // locked: outline only, no handles
      drawEdgeBars(it, ACCENT, '#fff');
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1.5;
      const [rx, ry, bx, by] = rotateHandlePos(it);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(rx, ry);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      for (const [x, y] of pts) {
        ctx.fillRect(x - 5, y - 5, 10, 10);
        ctx.strokeRect(x - 5, y - 5, 10, 10);
      }
      ctx.beginPath();
      ctx.arc(rx, ry, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (sel.type === 'cell') {
      const g = findItem(app.project, sel.id);
      if (!isGrid(g)) return;
      // faint outline of the whole grid + strong outline of the cell
      const pts = cornersOnScreen(g);
      ctx.strokeStyle = 'rgba(79,140,255,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.stroke();
      strokeCell(g, sel.cell, 2.5);
    }
  }

  function strokePoly(f, color, width, dash) {
    const pts = cornersOnScreen(f);
    ctx.save();
    if (dash) ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
    return pts;
  }

  // While swapping: dim the source frame, outline the drop target, and show
  // a small copy of the picture under the mouse.
  function drawSwap() {
    const src = frameOf(drag.from);
    if (src) {
      const pts = cornersOnScreen(src);
      ctx.save();
      ctx.fillStyle = 'rgba(14,15,17,0.55)';
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      strokePoly(src, 'rgba(255,255,255,0.6)', 1.5, [4, 4]);
    }
    if (drag.target) {
      const tf = frameOf(drag.target);
      if (tf) strokePoly(tf, ACCENT, 3, [8, 5]);
    }
    const id = imageOf(drag.from);
    const pic = id && app.getPreview(id);
    if (pic) {
      const s = 90 / Math.max(pic.w, pic.h);
      const w = pic.w * s, h = pic.h * s;
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 14;
      ctx.drawImage(pic.bitmap, drag.px - w / 2, drag.py - h / 2, w, h);
      ctx.restore();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.strokeRect(drag.px - w / 2, drag.py - h / 2, w, h);
    }
  }

  function strokeCell(g, ci, width) {
    const f = cellFrame(g, ci);
    if (!f) return;
    const pts = cornersOnScreen({ ...f, rotation: g.rotation });
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = width;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.stroke();
  }

  // ---------- dragging whole slides ----------
  let slideDrag = null; // { from, to, x }
  function startSlideDrag(e, k, grip) {
    if (app.cropper.active) return;
    e.preventDefault();
    e.stopPropagation();
    try { grip.setPointerCapture(e.pointerId); } catch {}
    slideDrag = { from: k, to: k, x: ox(e) };
    const move = (ev) => {
      slideDrag.x = ox(ev);
      const [wx] = toWorld(slideDrag.x, 0);
      slideDrag.to = Math.max(0, Math.min(N() - 1, Math.floor(wx / W)));
      draw();
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      const { from, to } = slideDrag;
      slideDrag = null;
      if (from !== to) {
        app.change((p) => moveSlideTo(p, from, to));
        app.select(null);
      }
      draw();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
    draw();
  }

  // dim the slide being moved, highlight where it will go, and show a
  // small copy of it under the pointer
  function drawSlideDrag() {
    const h = H();
    const { from, to } = slideDrag;
    const [ax, ay] = toScreen(from * W, 0, 1);
    const sw = W * view.zoom, sh = h * view.zoom;
    ctx.fillStyle = 'rgba(14,15,17,0.6)';
    ctx.fillRect(ax, ay, sw, sh);
    const [tx, ty] = toScreen(to * W, 0, 1);
    ctx.save();
    ctx.setLineDash([8, 5]);
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 3;
    ctx.strokeRect(tx + 1.5, ty + 1.5, sw - 3, sh - 3);
    ctx.restore();
    // floating preview of the slide
    const pw = Math.min(140, sw * 0.6), ph = (pw * h) / W;
    const px = slideDrag.x - pw / 2, py = ay + sh / 2 - ph / 2;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = app.project.background;
    ctx.fillRect(px, py, pw, ph);
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, pw, ph);
    ctx.clip();
    const k = pw / W;
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (px - from * W * k), dpr * py);
    drawItems(ctx, app.project, app.getPreview, { placeholders: true });
    ctx.restore();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.strokeRect(px, py, pw, ph);
  }

  function updateOverlay() {
    const n = N();
    if (tags.length !== n) {
      tags.forEach((t) => t.remove());
      tags = [];
      for (let k = 0; k < n; k++) {
        const more = el('button', { class: 'tag-more', title: 'Slide options' }, icon('more'));
        more.addEventListener('click', (e) => {
          e.stopPropagation();
          app.slides.openMenu(k, more);
        });
        // grip: drag left/right to move the whole slide
        const grip = el('button', { class: 'tag-grip', title: 'Drag to move this slide' }, icon('grip'));
        grip.addEventListener('pointerdown', (e) => startSlideDrag(e, k, grip));
        const t = el('div', { class: 'slide-tag' }, grip, el('span', { class: 'num' }, String(k + 1)), more);
        overlay.append(t);
        tags.push(t);
      }
    }
    const h = H();
    const slidePx = W * view.zoom; // on-screen width of one slide
    for (let k = 0; k < n; k++) {
      const [sx, sy] = toScreen(k * W + W / 2, h);
      tags[k].style.transform = `translate(${sx}px, ${sy + 10}px) translateX(-50%)`;
      // small slides (phone): drop the number so the tags don't overlap
      tags[k].classList.toggle('compact', slidePx < 130);
    }
    const [ax, ay] = toScreen(n * W, h / 2);
    addBtn.style.transform = `translate(${ax + 22}px, ${ay}px) translateY(-50%)`;
    addBtn.disabled = n >= 20;
    updateSelBar();
    updateZoomBar();
  }

  function updateSelBar() {
    const sel = app.selection;
    const busy = app.cropper.active || (drag && drag.moved) || (drag && ['scale', 'rotate', 'edge', 'gridEdge', 'swap'].includes(drag.mode));
    let frame = null, rotDeg = 0, it = null;
    if (sel && !busy) {
      it = findItem(app.project, sel.id);
      if (it && sel.type === 'item') { frame = it; rotDeg = it.rotation; }
      else if (isGrid(it) && sel.type === 'cell') { frame = cellFrame(it, sel.cell); rotDeg = it.rotation; }
    }
    if (!frame) {
      selBar.style.display = 'none';
      selBarKey = '';
      return;
    }
    const key = `${sel.type}:${sel.id}:${sel.cell ?? ''}:${it.locked ? 1 : 0}`;
    if (key !== selBarKey) {
      selBarKey = key;
      selBar.innerHTML = '';
      const b = (ic, title, fn, cls = '') => {
        const x = el('button', { class: 'sel-btn ' + cls, title }, icon(ic));
        x.addEventListener('pointerdown', (e) => e.stopPropagation());
        x.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
        return x;
      };
      if (sel.type === 'cell') {
        selBar.append(b('adjust', 'Edit photo (colour, light, styles)', () => app.actions.editPhoto()), b('replace', 'Replace photo', () => app.actions.replace()), b('trash', 'Remove photo from cell', () => app.actions.remove(), 'danger'));
      } else {
        if (!isGrid(it) && it.imageId) selBar.append(b('adjust', 'Edit photo (colour, light, styles)', () => app.actions.editPhoto()));
        if (!isGrid(it) && it.imageId) selBar.append(b('emptyFrame', 'Empty frame (keep the frame, remove the photo)', () => app.actions.emptyFrame()));
        if (!it.locked) {
          selBar.append(
            b('fit', 'Fill the slide', () => app.actions.fill('slide')),
            b('fillW', 'Fill left to right', () => app.actions.fill('width')),
            b('fillH', 'Fill top to bottom', () => app.actions.fill('height')),
            el('span', { class: 'sel-sep' }),
          );
        }
        selBar.append(
          b('trash', 'Delete', () => app.actions.remove(true), 'danger'),
          b('copy', 'Duplicate', () => app.actions.duplicate()),
          b(it.locked ? 'lock' : 'unlock', it.locked ? 'Unlock layer' : 'Lock layer', () => app.actions.toggleLock(), it.locked ? 'on' : ''),
        );
      }
    }
    const pts = cornersOnScreen({ ...frame, rotation: rotDeg });
    const minY = Math.min(...pts.map((q) => q[1]));
    const maxY = Math.max(...pts.map((q) => q[1]));
    const cx = pts.reduce((a, q) => a + q[0], 0) / 4;
    const above = minY - 44 > 4;
    selBar.style.display = 'flex';
    // keep the whole bar on screen when the item is near the edge
    const half = selBar.offsetWidth / 2 + 8;
    const bx = half * 2 < vw ? Math.min(vw - half, Math.max(half, cx)) : vw / 2;
    selBar.style.transform = `translate(${bx}px, ${above ? minY - 44 : maxY + 40}px) translateX(-50%)`;
  }

  // ---------- pointer ----------
  const handleCursor = (h) =>
    h.type === 'rotate' ? 'grab' : h.type === 'edge' ? (h.n[0] ? 'ew-resize' : 'ns-resize') : h.i % 2 ? 'nesw-resize' : 'nwse-resize';

  function setCursor(e) {
    if (spaceDown) return (canvas.style.cursor = 'grab');
    const [x, y] = toWorld(ox(e), oy(e));
    if (app.cropper.active) {
      const cc = app.cropper.ctx();
      if (!cc) return;
      const h = cc.isCell ? null : hitHandle({ ...cc.frame, rotation: cc.rot }, ox(e), oy(e), { rotate: false, edges: !cc.lock });
      canvas.style.cursor = h ? handleCursor(h) : onFullPicture(x, y, cc) || hitItem({ ...cc.frame, rotation: cc.rot }, x, y) ? 'grab' : 'default';
      return;
    }
    const sel = app.selection;
    if (sel && sel.type === 'item') {
      const it = findItem(app.project, sel.id);
      const h = it && !it.locked && hitHandle(it, ox(e), oy(e));
      if (h) return (canvas.style.cursor = handleCursor(h));
    }
    const c = hitCell(x, y);
    const gridSel = c && sel && sel.id === c.id;
    if (c && gridSel && !c.g.cells[c.ci].imageId) return (canvas.style.cursor = 'pointer');
    const top = hitTopItem(x, y);
    if (top) return (canvas.style.cursor = top.locked ? 'default' : 'move');
    canvas.style.cursor = 'default';
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 2) return;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    const [x, y] = toWorld(ox(e), oy(e));
    const p = app.project;
    if (spaceDown || e.button === 1) {
      drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, px: view.panX, py: view.panY };
      return;
    }
    if (app.cropper.active) {
      const cc = app.cropper.ctx();
      if (!cc) return app.cropper.cancel();
      const fi = { ...cc.frame, rotation: cc.rot };
      const h = cc.isCell ? null : hitHandle(fi, ox(e), oy(e), { rotate: false, edges: !cc.lock });
      if (h) {
        drag = { mode: 'cropResize', h, sx: x, sy: y, f0: { ...cc.frame }, c0: { ...cc.c } };
      } else if (onFullPicture(x, y, cc) || hitItem(fi, x, y)) {
        drag = { mode: 'cropPan', sx: x, sy: y, c0: { ...cc.c } };
      } else {
        app.cropper.done();
      }
      return;
    }
    const sel = app.selection;
    if (sel && sel.type === 'item') {
      const it = findItem(p, sel.id);
      const h = it && !it.locked && hitHandle(it, ox(e), oy(e));
      if (h && h.type === 'edge' && isGrid(it)) {
        drag = { mode: 'gridEdge', id: it.id, before: app.snapshot(), h, sx: x, sy: y, f0: { cx: it.cx, cy: it.cy, w: it.w, h: it.h }, cells0: JSON.parse(JSON.stringify(it.cells)) };
        return;
      }
      if (h && h.type === 'edge' && !it.imageId) {
        // empty photo frame: just stretch the frame
        drag = { mode: 'gridEdge', id: it.id, before: app.snapshot(), h, sx: x, sy: y, f0: { cx: it.cx, cy: it.cy, w: it.w, h: it.h }, cells0: null };
        return;
      }
      if (h && h.type === 'edge') {
        const src = app.getPreview(it.imageId);
        if (src) {
          drag = { mode: 'edge', id: it.id, before: app.snapshot(), h, sx: x, sy: y, f0: { cx: it.cx, cy: it.cy, w: it.w, h: it.h }, c0: { ...it.crop }, iw: src.w, ih: src.h };
          return;
        }
      }
      if (h && h.type === 'corner') {
        const pts = itemCorners(it);
        const o = pts[(h.i + 2) % 4];
        const c = pts[h.i];
        drag = { mode: 'scale', id: it.id, before: app.snapshot(), o, d: [c[0] - o[0], c[1] - o[1]], w0: it.w, h0: it.h, cells0: isGrid(it) ? JSON.parse(JSON.stringify(it.cells)) : null };
        return;
      }
      if (h && h.type === 'rotate') {
        drag = { mode: 'rotate', id: it.id, before: app.snapshot(), a0: Math.atan2(y - it.cy, x - it.cx) / DEG, r0: it.rotation };
        return;
      }
    }
    const it = hitTopItem(x, y);
    if (it) {
      const ci = isGrid(it) ? hitGridCell(it, x, y) : -1;
      const filled = ci >= 0 && !!it.cells[ci].imageId;
      const s0 = app.selection;
      const wasSel = !!s0 && s0.id === it.id; // grid itself or one of its cells
      const cellSel = !!s0 && s0.type === 'cell' && s0.id === it.id && s0.cell === ci;
      // the picture that could be dragged into another frame
      const ref = filled ? { kind: 'cell', id: it.id, ci } : !isGrid(it) && it.imageId ? { kind: 'item', id: it.id } : null;
      if (cellSel && filled) {
        // a selected photo cell: drag straight away to swap
        drag = { mode: 'swap', from: ref, ox: ox(e), oy: oy(e), px: ox(e), py: oy(e), target: null };
        return;
      }
      if (!(s0 && s0.type === 'cell' && s0.id === it.id)) app.select({ type: 'item', id: it.id });
      const d = { mode: 'move', id: it.id, before: app.snapshot(), sx: x, sy: y, cx: it.cx, cy: it.cy,
        ox: ox(e), oy: oy(e), moved: false, ci, filled, wasSel, empty: !isGrid(it) && !it.imageId };
      // press and hold (without moving) to pick the picture up and swap it
      if (ref) {
        d.timer = setTimeout(() => {
          if (drag !== d || d.moved) return;
          drag = { mode: 'swap', from: ref, ox: d.ox, oy: d.oy, px: d.ox, py: d.oy, target: null };
          canvas.style.cursor = 'grabbing';
          draw();
        }, 380);
      }
      drag = d;
      return;
    }
    // with a finger, wait: this may be the first finger of a two-finger
    // pinch on the selected layer, so only a plain tap clears the selection
    const tapClears = e.pointerType === 'touch' && !!app.selection;
    if (app.selection && !tapClears) app.select(null);
    drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, px: view.panX, py: view.panY, tapClears };
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return setCursor(e);
    const [x, y] = toWorld(ox(e), oy(e));
    const p = app.project;
    switch (drag.mode) {
      case 'pan':
        if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
        autoFit = false;
        view.panX = drag.px + (e.clientX - drag.sx);
        view.panY = drag.py + (e.clientY - drag.sy);
        canvas.style.cursor = 'grabbing';
        break;
      case 'move': {
        if (!drag.moved && Math.hypot(ox(e) - drag.ox, oy(e) - drag.oy) < 3) break;
        clearTimeout(drag.timer);
        const it = findItem(p, drag.id);
        if (it.locked) break; // locked layers can't be moved
        drag.moved = true;
        let ncx = drag.cx + (x - drag.sx);
        let ncy = drag.cy + (y - drag.sy);
        guides = [];
        if (!e.altKey) ({ ncx, ncy, g: guides } = snapMove(it, ncx, ncy));
        it.cx = ncx;
        it.cy = ncy;
        break;
      }
      case 'edge': {
        // drag a side handle (SCRL style): the frame changes shape, the
        // picture stays centered in it at the same size
        const it = findItem(p, drag.id);
        const [lx, ly] = localDelta(x - drag.sx, y - drag.sy, it.rotation);
        const d = { [drag.h.side]: snapEdge(it, drag.f0, drag.h, lx * drag.h.n[0] + ly * drag.h.n[1], e.altKey) };
        const res = resizeFrameCentered(drag.f0, drag.c0, it.rotation, d, drag.iw, drag.ih);
        Object.assign(it, res.f, { crop: { ...res.c, ratio: 'free' } });
        break;
      }
      case 'cropPan': {
        const cc = app.cropper.ctx();
        if (!cc) break;
        const k = cc.frame.w / drag.c0.cw;
        const [lx, ly] = localDelta(x - drag.sx, y - drag.sy, cc.rot);
        cc.set(cc.frame, panCrop(drag.c0, (-lx * cc.sx) / k, (-ly * cc.sy) / k, cc.iw, cc.ih));
        canvas.style.cursor = 'grabbing';
        break;
      }
      case 'cropResize': {
        const cc = app.cropper.ctx();
        if (!cc) break;
        const [lx, ly] = localDelta(x - drag.sx, y - drag.sy, cc.rot);
        const { f0 } = drag;
        let d;
        if (drag.h.type === 'edge') {
          d = { [drag.h.side]: lx * drag.h.n[0] + ly * drag.h.n[1] };
        } else {
          const [xs, ys] = CORNER_SIDES[drag.h.i];
          let dx = xs === 'r' ? lx : -lx;
          let dy = ys === 'b' ? ly : -ly;
          if (cc.lock) {
            const s = ((f0.w + dx) / f0.w + (f0.h + dy) / f0.h) / 2;
            dx = f0.w * (s - 1);
            dy = f0.h * (s - 1);
          }
          d = { [xs]: dx, [ys]: dy };
        }
        const res = resizeFrame(f0, drag.c0, cc.rot, cc.sx, cc.sy, d, cc.iw, cc.ih);
        cc.set(res.f, res.c);
        break;
      }
      case 'scale': {
        const it = findItem(p, drag.id);
        const [dx, dy] = drag.d;
        const len2 = dx * dx + dy * dy;
        const minS = 40 / Math.min(drag.w0, drag.h0);
        let s = Math.max(minS, ((x - drag.o[0]) * dx + (y - drag.o[1]) * dy) / len2);
        guides = [];
        if (!e.altKey) {
          // let the dragged corner land on a guide line
          const { lx, ly } = snapLines(it.id);
          const cX = drag.o[0] + dx * s, cY = drag.o[1] + dy * s;
          const sx = Math.abs(dx) > 1e-6 ? nearest(cX, lx) : null;
          const sy = Math.abs(dy) > 1e-6 ? nearest(cY, ly) : null;
          const pick = sx && (!sy || Math.abs(sx.d) <= Math.abs(sy.d)) ? { s: (sx.L - drag.o[0]) / dx, g: { x: sx.L } } : sy ? { s: (sy.L - drag.o[1]) / dy, g: { y: sy.L } } : null;
          if (pick && pick.s >= minS) {
            s = pick.s;
            guides = [pick.g];
          }
        }
        it.w = drag.w0 * s;
        it.h = drag.h0 * s;
        it.cx = drag.o[0] + (dx * s) / 2;
        it.cy = drag.o[1] + (dy * s) / 2;
        if (drag.cells0) refitGridCells(it, app.dims, drag.cells0);
        break;
      }
      case 'gridEdge': {
        // stretch a grid freely from one side; the opposite side stays put
        const g = findItem(p, drag.id);
        const [lx, ly] = localDelta(x - drag.sx, y - drag.sy, g.rotation);
        const { f0, h } = drag;
        const horiz = !!h.n[0];
        let d = lx * h.n[0] + ly * h.n[1];
        d = snapEdge(g, f0, h, d, e.altKey);
        d = Math.max(d, 80 - (horiz ? f0.w : f0.h));
        const [wx, wy] = rot((h.n[0] * d) / 2, (h.n[1] * d) / 2, g.rotation * DEG);
        g.cx = f0.cx + wx;
        g.cy = f0.cy + wy;
        g.w = f0.w + (horiz ? d : 0);
        g.h = f0.h + (horiz ? 0 : d);
        if (drag.cells0) refitGridCells(g, app.dims, drag.cells0);
        break;
      }
      case 'rotate': {
        const it = findItem(p, drag.id);
        let a = drag.r0 + Math.atan2(y - it.cy, x - it.cx) / DEG - drag.a0;
        if (e.shiftKey) a = Math.round(a / 15) * 15;
        else {
          const q = Math.round(a / 90) * 90;
          if (Math.abs(a - q) < 2.5) a = q;
        }
        a = ((((a + 180) % 360) + 360) % 360) - 180;
        it.rotation = a;
        canvas.style.cursor = 'grabbing';
        break;
      }
      case 'swap': {
        drag.px = ox(e);
        drag.py = oy(e);
        if (Math.hypot(ox(e) - drag.ox, oy(e) - drag.oy) > 4) drag.moved = true;
        const t = hitFrame(x, y);
        const same = t && t.kind === drag.from.kind && t.id === drag.from.id && t.ci === drag.from.ci;
        drag.target = t && !same ? t : null;
        canvas.style.cursor = 'grabbing';
        break;
      }
    }
    draw();
  });

  function endDrag() {
    if (!drag) return;
    const d = drag;
    drag = null;
    guides = [];
    clearTimeout(d.timer);
    if (d.mode === 'pan' && d.tapClears && !d.moved) app.select(null);
    if (d.mode === 'move' && !d.moved) {
      // a click (no drag) on a grid: empty cell -> add photos; photo cell of
      // an already-selected grid -> select that cell
      if (d.empty && d.wasSel) app.actions.fillFrame({ kind: 'item', id: d.id });
      else if (d.ci >= 0 && !d.filled && d.wasSel) app.actions.fillFromCell(d.id, d.ci);
      else if (d.ci >= 0 && d.filled && d.wasSel) app.select({ type: 'cell', id: d.id, cell: d.ci });
      else if (d.ci >= 0) app.select({ type: 'item', id: d.id });
    } else if (['move', 'scale', 'rotate', 'edge', 'gridEdge'].includes(d.mode)) app.commitLive(d.before);
    else if (d.mode === 'swap' && d.target) {
      // swap the pictures; every frame keeps its own size and shape. If the
      // target was empty, the source frame is left empty.
      const to = d.target;
      app.change((p) => swapFrames(p, d.from, to, app.dims));
      app.select(to.kind === 'cell' ? { type: 'cell', id: to.id, cell: to.ci } : { type: 'item', id: to.id });
    }
    draw();
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('dblclick', (e) => onDoubleClick(ox(e), oy(e)));
  function onDoubleClick(sx, sy) {
    if (app.cropper.active) return app.cropper.done();
    const [x, y] = toWorld(sx, sy);
    const c = hitCell(x, y);
    if (c) {
      if (c.g.cells[c.ci].imageId) app.actions.crop({ type: 'cell', id: c.id, cell: c.ci });
      return;
    }
    const it = hitTopItem(x, y);
    if (it && !isGrid(it)) {
      if (!it.imageId) app.actions.fillFrame({ kind: 'item', id: it.id });
      else app.actions.crop({ type: 'item', id: it.id });
    }
  }

  // ---------- touch: two fingers, double tap ----------
  // Runs before the normal pointer handlers (capture phase). With two fingers
  // down: in crop mode pinch zooms the picture; on the selected layer pinch /
  // twist / move scale, rotate and move it; anywhere else they zoom and pan
  // the view. A quick double tap acts like a double click.
  let touchMode = false;
  const touches = new Map(); // pointerId -> [x, y] (canvas px)
  let gesture = null;
  let lastTap = null;
  let selAtDown = null; // the selection before the first finger touched
  const sameSel = (x, y) => JSON.stringify(x || null) === JSON.stringify(y || null);
  const two = () => [...touches.values()].slice(0, 2);
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);

  function startGesture() {
    // the first finger was really the start of a pinch: undo anything it
    // did (a small move, a new selection) instead of keeping it
    if (drag) {
      clearTimeout(drag.timer);
      if (drag.before && drag.moved !== false) {
        app.project = JSON.parse(drag.before);
        app.save();
      }
      drag = null;
      guides = [];
    }
    if (!app.cropper.active && !sameSel(app.selection, selAtDown)) app.select(selAtDown);
    const [a, b] = two();
    const c = mid(a, b);
    const base = { d0: dist(a, b), a0: ang(a, b), c0: c, dPrev: dist(a, b) };
    if (app.cropper.active) return (gesture = { kind: 'crop', ...base });
    // a photo/collage resizes only when it was already selected and the
    // pinch is on it; otherwise two fingers always zoom the view
    const sel = app.selection;
    const it = sel && sel.type === 'item' ? findItem(app.project, sel.id) : null;
    const on = (p) => it && hitItem(it, ...toWorld(p[0], p[1]));
    if (it && !it.locked && on(c) && (on(a) || on(b))) {
      return (gesture = {
        kind: 'item', ...base, id: it.id, before: app.snapshot(), wc0: toWorld(c[0], c[1]),
        it0: { cx: it.cx, cy: it.cy, w: it.w, h: it.h, rotation: it.rotation },
        cells0: isGrid(it) ? JSON.parse(JSON.stringify(it.cells)) : null,
      });
    }
    gesture = { kind: 'view', ...base, zoom0: view.zoom, wc0: toWorld(c[0], c[1]) };
  }

  function moveGesture() {
    const [a, b] = two();
    const c = mid(a, b);
    const d = Math.max(1, dist(a, b));
    const g = gesture;
    if (g.kind === 'crop') {
      app.cropper.zoomBy(g.dPrev / d);
      g.dPrev = d;
      return;
    }
    if (g.kind === 'view') {
      const z = Math.min(4, Math.max(0.01, g.zoom0 * (d / g.d0)));
      anchorView(g.wc0[0], g.wc0[1], c[0], c[1], z);
      autoFit = false;
      return draw();
    }
    const it = findItem(app.project, g.id);
    if (!it) return;
    const s = Math.max(40 / Math.min(g.it0.w, g.it0.h), d / g.d0);
    const da = ang(a, b) - g.a0;
    const [wx, wy] = toWorld(c[0], c[1]);
    // scale/rotate around the fingers' midpoint and follow it as it moves
    const [vx, vy] = rot((g.it0.cx - g.wc0[0]) * s, (g.it0.cy - g.wc0[1]) * s, da);
    it.cx = wx + vx;
    it.cy = wy + vy;
    it.w = g.it0.w * s;
    it.h = g.it0.h * s;
    let r = g.it0.rotation + da / DEG;
    const q = Math.round(r / 90) * 90;
    if (Math.abs(r - q) < 3) r = q; // settle on straight angles
    it.rotation = ((((r + 180) % 360) + 360) % 360) - 180;
    // straight items snap their edges/center to slide edges, seams and
    // other photos, with guide lines, just like a one-finger drag
    guides = [];
    if (it.rotation === 0 || Math.abs(Math.abs(it.rotation) - 90) < 1e-9) {
      const sn = snapMove(it, it.cx, it.cy);
      it.cx = sn.ncx;
      it.cy = sn.ncy;
      guides = sn.g;
    }
    if (g.cells0) refitGridCells(it, app.dims, g.cells0);
    draw();
  }

  function endGesture() {
    const g = gesture;
    gesture = null;
    guides = [];
    if (g && g.kind === 'item') app.commitLive(g.before);
    draw();
  }

  canvas.addEventListener('pointerdown', (e) => {
    touchMode = e.pointerType === 'touch' || e.pointerType === 'pen';
    if (e.pointerType !== 'touch') return;
    if (touches.size === 0) selAtDown = app.selection ? { ...app.selection } : null;
    touches.set(e.pointerId, [ox(e), oy(e), performance.now()]);
    if (touches.size === 2) {
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      startGesture();
      e.stopImmediatePropagation();
    } else if (touches.size > 2 || gesture) e.stopImmediatePropagation();
  }, true);

  canvas.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    const t = touches.get(e.pointerId);
    touches.set(e.pointerId, [ox(e), oy(e), t[2]]);
    if (gesture && touches.size >= 2) {
      moveGesture();
      e.stopImmediatePropagation();
    }
  }, true);

  const touchUp = (e) => {
    if (!touches.has(e.pointerId)) return;
    const t = touches.get(e.pointerId);
    touches.delete(e.pointerId);
    if (gesture) {
      if (touches.size < 2) endGesture();
      e.stopImmediatePropagation();
      return;
    }
    // double tap: two quick taps close together
    const x = ox(e), y = oy(e);
    const quick = performance.now() - t[2] < 300 && Math.hypot(x - t[0], y - t[1]) < 12;
    if (!quick || e.type === 'pointercancel') return (lastTap = null);
    const now = performance.now();
    if (lastTap && now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) {
      lastTap = null;
      // let the normal tap finish first, then act like a double click
      setTimeout(() => onDoubleClick(x, y));
    } else lastTap = { t: now, x, y };
  };
  canvas.addEventListener('pointerup', touchUp, true);
  canvas.addEventListener('pointercancel', touchUp, true);

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (app.cropper.active) {
        // In crop mode the wheel/pinch zooms the picture (like two fingers
        // on iPad): pinch out or scroll up = bigger, pinch in or scroll down = smaller.
        const f = Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.003));
        app.cropper.zoomBy(f);
        return;
      }
      autoFit = false;
      if (e.ctrlKey || e.metaKey) {
        const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002));
        const z = Math.min(4, Math.max(0.01, view.zoom * f));
        const [wx, wy] = toWorld(ox(e), oy(e));
        anchorView(wx, wy, ox(e), oy(e), z);
      } else {
        view.panX -= e.deltaX;
        view.panY -= e.deltaY;
      }
      draw();
    },
    { passive: false },
  );

  const typing = () => {
    const a = document.activeElement;
    return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
  };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !typing() && !e.repeat) {
      spaceDown = true;
      canvas.style.cursor = 'grab';
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      spaceDown = false;
      canvas.style.cursor = 'default';
    }
  });

  return { draw, fit, centerSlide, cellAtClient, frameAtClient, canvas };
}
