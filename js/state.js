// Project model and every edit operation. Operations mutate the project in
// place; callers wrap them in app.change() which records undo history.
//
// project = { version, ratio, background, format, slides: [{ id }],
//             items: [photo | grid] }   (items order = layer order)
// photo   = { id, imageId, cx, cy, w, h, rotation, flipX, flipY, crop }
// grid    = see grid.js
import { uid } from './util.js';
import { getLayout } from './layouts.js';
import { defaultCrop, rot, DEG, itemCorners, bounds } from './geometry.js';
import {
  isGrid, makeGrid, cellFrame, setGridCell, refitGridCells, setGridLayout, DEFAULT_STYLE,
} from './grid.js';

export const SLIDE_W = 2160;
export const MAX_SLIDES = 20;

// `flip` = the same shape turned the other way (portrait <-> landscape)
export const RATIOS = {
  '1:1': { w: 1, h: 1, label: 'Square', flip: '1:1' },
  '4:5': { w: 4, h: 5, label: 'Portrait', flip: '5:4' },
  '3:4': { w: 3, h: 4, label: 'Portrait', flip: '4:3' },
  '2:3': { w: 2, h: 3, label: 'Portrait', flip: '3:2' },
  '9:16': { w: 9, h: 16, label: 'Story', flip: '16:9' },
  '5:4': { w: 5, h: 4, label: 'Landscape', flip: '4:5' },
  '4:3': { w: 4, h: 3, label: 'Landscape', flip: '3:4' },
  '3:2': { w: 3, h: 2, label: 'Landscape', flip: '2:3' },
  '16:9': { w: 16, h: 9, label: 'Widescreen', flip: '9:16' },
  '1.91:1': { w: 1.91, h: 1, label: 'Instagram landscape', flip: '4:5' },
};
export const isLandscape = (ratio) => RATIOS[ratio].w > RATIOS[ratio].h;
export const orientationOf = (ratio) => (RATIOS[ratio].w === RATIOS[ratio].h ? 'square' : isLandscape(ratio) ? 'landscape' : 'portrait');

export const slideH = (ratio) => Math.round((SLIDE_W * RATIOS[ratio].h) / RATIOS[ratio].w);
export const slideOfX = (x) => Math.floor(x / SLIDE_W);

export function newProject(ratio = '4:5') {
  return { version: 2, ratio, background: '#ffffff', format: 'jpg', slides: [newSlide()], items: [] };
}

export const newSlide = () => ({ id: uid() });

export function isValidProject(p) {
  return p && Array.isArray(p.slides) && p.slides.length > 0 && Array.isArray(p.items) && RATIOS[p.ratio];
}

// Version 1 kept grid layouts inside slides; turn them into grid items.
export function migrate(p) {
  const W = SLIDE_W, H = slideH(p.ratio);
  const grids = [];
  p.slides.forEach((s, si) => {
    if (s.layoutId && getLayout(s.layoutId)) {
      const g = makeGrid(s.layoutId, si * W + W / 2, H / 2, W, H, { gap: s.gap ?? 16, inset: s.gap ?? 16 });
      g.cells = g.cells.map((c, j) => (s.cells && s.cells[j]) ? { imageId: s.cells[j].imageId || null, crop: s.cells[j].crop || null } : c);
      grids.push(g);
    }
    delete s.layoutId;
    delete s.cells;
    delete s.gap;
  });
  p.items = [...grids, ...p.items];
  p.version = 2;
  return p;
}

export function referencedImages(p) {
  const s = new Set();
  for (const it of p.items) {
    if (isGrid(it)) for (const c of it.cells) c.imageId && s.add(c.imageId);
    else if (it.imageId) s.add(it.imageId);
  }
  return s;
}

// Image ids needed to render slide `si`.
export function imagesForSlide(p, si) {
  const W = SLIDE_W, H = slideH(p.ratio);
  const s = new Set();
  for (const it of p.items) {
    const b = bounds(itemCorners(it));
    if (!(b.maxX > si * W && b.minX < (si + 1) * W && b.maxY > 0 && b.minY < H)) continue;
    if (isGrid(it)) for (const c of it.cells) c.imageId && s.add(c.imageId);
    else if (it.imageId) s.add(it.imageId);
  }
  return s;
}

export const findItem = (p, id) => p.items.find((i) => i.id === id);
export const gridCell = (p, id, ci) => {
  const g = findItem(p, id);
  return isGrid(g) ? g.cells[ci] : null;
};

// ---------- grids ----------

export function addGrid(p, layoutId, si, full = false) {
  const W = SLIDE_W, H = slideH(p.ratio);
  const g = full
    ? makeGrid(layoutId, si * W + W / 2, H / 2, W, H)
    : makeGrid(layoutId, si * W + W / 2, H / 2, W * 0.7, H * 0.7);
  p.items.push(g); // on top, so it is never hidden behind other layers
  return g;
}

// Fill the clicked cell, then this grid's following empty cells, then empty
// cells of grids further right. Leftover photos become free photos.
export function fillCells(p, gridId, ci, ids, dims) {
  const queue = [...ids];
  const g0 = findItem(p, gridId);
  if (!isGrid(g0)) return [];
  const grids = [g0, ...p.items.filter((g) => isGrid(g) && g !== g0 && g.cx > g0.cx).sort((a, b) => a.cx - b.cx)];
  grids.forEach((g, gi) => {
    for (let c = gi === 0 ? ci : 0; c < g.cells.length && queue.length; c++) {
      if (!g.cells[c].imageId || (gi === 0 && c === ci)) setGridCell(g, c, queue.shift(), dims);
    }
  });
  return addItems(p, queue, dims, Math.max(0, Math.min(p.slides.length - 1, slideOfX(g0.cx))));
}

export function swapCells(p, a, b, dims) {
  const ga = findItem(p, a.id), gb = findItem(p, b.id);
  const ca = ga.cells[a.ci], cb = gb.cells[b.ci];
  ga.cells[a.ci] = cb;
  gb.cells[b.ci] = ca;
  refitGridCells(ga, dims);
  if (gb !== ga) refitGridCells(gb, dims);
}

export function clearCell(p, id, ci) {
  const g = findItem(p, id);
  if (isGrid(g) && g.cells[ci]) g.cells[ci] = { imageId: null, crop: null };
}

export function changeGridLayout(p, id, layoutId, dims) {
  const g = findItem(p, id);
  if (!isGrid(g)) return;
  const extra = setGridLayout(g, layoutId, dims);
  const at = p.items.indexOf(g) + 1;
  extra.forEach((c, k) => {
    const f = c.frame;
    p.items.splice(at + k, 0, {
      id: uid(), imageId: c.imageId, cx: f.cx, cy: f.cy, w: f.w, h: f.h,
      rotation: g.rotation, flipX: false, flipY: false, crop: { ...c.crop, ratio: 'free' },
    });
  });
}

// ---------- frames & swapping ----------
// A "frame" is anywhere a photo can sit: a free photo { kind: 'item', id }
// or a collage cell { kind: 'cell', id, ci }. Frames keep their own size and
// shape; only the picture inside changes. A frame can also be empty.

export function frameImage(p, ref) {
  const it = findItem(p, ref.id);
  if (!it) return null;
  if (ref.kind === 'cell') return isGrid(it) && it.cells[ref.ci] ? it.cells[ref.ci].imageId || null : null;
  return isGrid(it) ? null : it.imageId || null;
}

// Put a picture into a frame, filling it (cover) — or empty the frame.
export function putImage(p, ref, imageId, dims) {
  const it = findItem(p, ref.id);
  if (!it) return;
  if (ref.kind === 'cell') {
    if (!isGrid(it)) return;
    if (imageId) setGridCell(it, ref.ci, imageId, dims);
    else it.cells[ref.ci] = { imageId: null, crop: null };
    return;
  }
  if (isGrid(it)) return;
  delete it.adjust;
  if (!imageId) {
    it.imageId = null;
    it.crop = null;
    return;
  }
  const d = dims(imageId);
  it.imageId = imageId;
  it.crop = defaultCrop(d.w, d.h, it.w / it.h, 'free');
}

// the photo edits (colour, styles…) of a frame — they travel with the photo
export function frameAdjust(p, ref) {
  const it = findItem(p, ref.id);
  if (!it) return null;
  if (ref.kind === 'cell') return isGrid(it) && it.cells[ref.ci] ? it.cells[ref.ci].adjust || null : null;
  return isGrid(it) ? null : it.adjust || null;
}
export function setFrameAdjust(p, ref, adjust) {
  const it = findItem(p, ref.id);
  if (!it) return;
  const o = ref.kind === 'cell' ? (isGrid(it) ? it.cells[ref.ci] : null) : isGrid(it) ? null : it;
  if (!o) return;
  if (adjust) o.adjust = adjust;
  else delete o.adjust;
}

export function swapFrames(p, a, b, dims) {
  const ia = frameImage(p, a), aa = frameAdjust(p, a);
  const ib = frameImage(p, b), ab = frameAdjust(p, b);
  putImage(p, a, ib, dims);
  putImage(p, b, ia, dims);
  setFrameAdjust(p, a, ab);
  setFrameAdjust(p, b, aa);
}

// ---------- free photos ----------

export function makeItem(p, imageId, dims, si) {
  const d = dims(imageId);
  const W = SLIDE_W, H = slideH(p.ratio);
  const s = Math.min((W * 0.8) / d.w, (H * 0.8) / d.h);
  return {
    id: uid(), imageId,
    cx: si * W + W / 2, cy: H / 2,
    w: d.w * s, h: d.h * s,
    rotation: 0, flipX: false, flipY: false,
    crop: defaultCrop(d.w, d.h),
  };
}

export function addItems(p, ids, dims, startSlide) {
  const out = [];
  ids.forEach((id, k) => {
    const si = Math.min(startSlide + k, p.slides.length - 1);
    const it = makeItem(p, id, dims, si);
    p.items.push(it);
    out.push(it);
  });
  return out;
}

export function duplicateItem(p, id) {
  const i = p.items.findIndex((x) => x.id === id);
  if (i < 0) return null;
  const copy = { ...JSON.parse(JSON.stringify(p.items[i])), id: uid() };
  copy.cx += 80;
  copy.cy += 80;
  p.items.splice(i + 1, 0, copy);
  return copy;
}

export function deleteItem(p, id) {
  p.items = p.items.filter((x) => x.id !== id);
}

export function reorderItem(p, id, where) {
  const i = p.items.findIndex((x) => x.id === id);
  if (i < 0) return;
  const [it] = p.items.splice(i, 1);
  let j = i;
  if (where === 'forward') j = Math.min(p.items.length, i + 1);
  else if (where === 'backward') j = Math.max(0, i - 1);
  else if (where === 'front') j = p.items.length;
  else if (where === 'back') j = 0;
  p.items.splice(j, 0, it);
}

export function moveItemTo(p, from, to) {
  const [it] = p.items.splice(from, 1);
  p.items.splice(to, 0, it);
}

export function replaceImage(p, sel, imageId, dims) {
  const d = dims(imageId);
  if (sel.type === 'item') {
    const it = findItem(p, sel.id);
    if (!it || isGrid(it)) return;
    // an empty frame keeps its shape; a photo takes the new picture's shape
    if (!it.imageId) return putImage(p, { kind: 'item', id: it.id }, imageId, dims);
    const s = Math.max(it.w, it.h) / Math.max(d.w, d.h);
    Object.assign(it, { imageId, w: d.w * s, h: d.h * s, crop: defaultCrop(d.w, d.h) });
  } else if (sel.type === 'cell') {
    const g = findItem(p, sel.id);
    if (isGrid(g)) setGridCell(g, sel.cell, imageId, dims);
  }
}

// Apply an edited crop. Free photos keep their scale and the kept part of
// the picture stays where it was on the canvas.
export function applyCrop(p, target, c) {
  if (target.type === 'item') {
    const it = findItem(p, target.id);
    if (!it || isGrid(it)) return;
    const old = it.crop;
    const k = it.w / old.cw;
    let dx = (c.cx - old.cx) * k;
    let dy = (c.cy - old.cy) * k;
    if (it.flipX) dx = -dx;
    if (it.flipY) dy = -dy;
    const [rx, ry] = rot(dx, dy, it.rotation * DEG);
    it.cx += rx;
    it.cy += ry;
    it.w = c.cw * k;
    it.h = c.ch * k;
    it.crop = { ...c };
  } else {
    const cell = gridCell(p, target.id, target.cell);
    if (cell) cell.crop = { ...c };
  }
}

// ---------- slides ----------

export function insertSlide(p, at, slide) {
  for (const it of p.items) if (it.cx >= at * SLIDE_W) it.cx += SLIDE_W;
  p.slides.splice(at, 0, slide);
}

export function deleteSlide(p, idx) {
  if (p.slides.length <= 1) return;
  p.items = p.items.filter((it) => slideOfX(it.cx) !== idx);
  for (const it of p.items) if (it.cx >= (idx + 1) * SLIDE_W) it.cx -= SLIDE_W;
  p.slides.splice(idx, 1);
}

export function moveSlide(p, idx, dir) {
  const j = idx + dir;
  if (j < 0 || j >= p.slides.length) return;
  for (const it of p.items) {
    const s = slideOfX(it.cx);
    if (s === idx) it.cx += dir * SLIDE_W;
    else if (s === j) it.cx -= dir * SLIDE_W;
  }
  [p.slides[idx], p.slides[j]] = [p.slides[j], p.slides[idx]];
}

// Move slide `from` so it ends up at index `to`; everything that sits on a
// slide (photos, collages) travels with it.
export function moveSlideTo(p, from, to) {
  const n = p.slides.length;
  if (from === to || from < 0 || to < 0 || from >= n || to >= n) return;
  const order = p.slides.map((_, i) => i);
  const [m] = order.splice(from, 1);
  order.splice(to, 0, m);
  const newIndex = new Map(order.map((old, i) => [old, i]));
  for (const it of p.items) {
    const s = slideOfX(it.cx);
    if (s >= 0 && s < n) it.cx += (newIndex.get(s) - s) * SLIDE_W;
  }
  p.slides = order.map((i) => p.slides[i]);
}

export function duplicateSlide(p, idx) {
  const copy = { ...JSON.parse(JSON.stringify(p.slides[idx])), id: uid() };
  const clones = p.items
    .filter((it) => slideOfX(it.cx) === idx)
    .map((it) => ({ ...JSON.parse(JSON.stringify(it)), id: uid() }));
  insertSlide(p, idx + 1, copy);
  for (const c of clones) {
    c.cx += SLIDE_W;
    p.items.push(c);
  }
}

export function setRatio(p, ratio, dims) {
  const oldH = slideH(p.ratio);
  p.ratio = ratio;
  const k = slideH(ratio) / oldH;
  for (const it of p.items) {
    it.cy *= k;
    // grids keep filling the same share of the slide's height
    if (isGrid(it)) {
      it.h *= k;
      refitGridCells(it, dims);
    }
  }
}

export { cellFrame, DEFAULT_STYLE };
