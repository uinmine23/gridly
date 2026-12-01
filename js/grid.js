// Grid (collage) objects: a layout of photo cells that can be moved,
// resized freely, rotated and styled, like any other item on the canvas.
//
// grid = { id, type: 'grid', cx, cy, w, h, rotation, layoutId,
//          cells: [{ imageId, crop }], style }
import { uid } from './util.js';
import { getLayout } from './layouts.js';
import { rot, DEG, refitCrop, defaultCrop } from './geometry.js';

export const DEFAULT_STYLE = {
  gap: 0, // space between cells (none by default: no lines between photos)
  inset: 0, // space around the outside
  opacity: 1,
  radius: 0, // corner radius of each cell
  borderWidth: 0,
  borderColor: '#000000',
  fill: null, // paper color for templates with a card (polaroid, film)
};

export const isGrid = (it) => !!it && it.type === 'grid';
export const gridStyle = (g) => ({ ...DEFAULT_STYLE, ...(g.style || {}) });

export function makeGrid(layoutId, cx, cy, w, h, style) {
  const L = getLayout(layoutId) || getLayout('grid2x2');
  return {
    id: uid(), type: 'grid', cx, cy, w, h, rotation: 0, layoutId: L.id,
    cells: L.cells.map(() => ({ imageId: null, crop: null })),
    style: { ...DEFAULT_STYLE, ...(L.style || {}), ...(style || {}) },
  };
}

// Cell rectangles in the grid's own (unrotated, centered) coordinates.
export function cellLocalRects(g) {
  const L = getLayout(g.layoutId);
  if (!L) return [];
  const s = gridStyle(g);
  const ins = Math.max(0, Math.min(s.inset, g.w / 2 - 2, g.h / 2 - 2));
  const iw = g.w - 2 * ins, ih = g.h - 2 * ins;
  const half = s.gap / 2;
  const e = 1e-6;
  return L.cells.map(([x, y, w, h]) => {
    const l = -g.w / 2 + ins + x * iw + (x > e ? half : 0);
    const r = -g.w / 2 + ins + (x + w) * iw - (x + w < 1 - e ? half : 0);
    const t = -g.h / 2 + ins + y * ih + (y > e ? half : 0);
    const b = -g.h / 2 + ins + (y + h) * ih - (y + h < 1 - e ? half : 0);
    return { x: l, y: t, w: Math.max(1, r - l), h: Math.max(1, b - t) };
  });
}

// A cell's frame on the canvas: { cx, cy, w, h } (rotated by g.rotation).
export function cellFrame(g, ci) {
  const r = cellLocalRects(g)[ci];
  if (!r) return null;
  const [wx, wy] = rot(r.x + r.w / 2, r.y + r.h / 2, g.rotation * DEG);
  return { cx: g.cx + wx, cy: g.cy + wy, w: r.w, h: r.h };
}

export function hitGridCell(g, x, y) {
  const [lx, ly] = rot(x - g.cx, y - g.cy, -g.rotation * DEG);
  const rs = cellLocalRects(g);
  for (let i = rs.length - 1; i >= 0; i--) {
    const r = rs[i];
    if (lx >= r.x && lx <= r.x + r.w && ly >= r.y && ly <= r.y + r.h) return i;
  }
  return -1;
}

export function setGridCell(g, ci, imageId, dims) {
  const r = cellLocalRects(g)[ci];
  const d = dims(imageId);
  g.cells[ci] = { imageId, crop: defaultCrop(d.w, d.h, r.w / r.h, 'cell') };
}

// After the grid or its style changed shape, keep each photo filling its
// cell (same zoom and center, new shape). `from` = cells to start from.
export function refitGridCells(g, dims, from = g.cells) {
  const rs = cellLocalRects(g);
  g.cells = from.map((c, j) => {
    if (!c.imageId || !c.crop || !rs[j]) return { ...c };
    const d = dims(c.imageId);
    return { imageId: c.imageId, crop: refitCrop(c.crop, rs[j].w / rs[j].h, d.w, d.h) };
  });
}

// Switch layout. Photos move into the new cells in order; returns photos
// that did not fit as [{ imageId, crop, frame }] so callers can keep them.
export function setGridLayout(g, layoutId, dims) {
  const L = getLayout(layoutId);
  if (!L) return [];
  const old = g.cells.map((c, j) => ({ ...c, frame: cellFrame(g, j) })).filter((c) => c.imageId);
  g.layoutId = L.id;
  g.style = { ...DEFAULT_STYLE, ...(L.style || {}) };
  g.cells = L.cells.map(() => ({ imageId: null, crop: null }));
  const rs = cellLocalRects(g);
  const extra = [];
  old.forEach((c, k) => {
    if (k < g.cells.length) {
      const d = dims(c.imageId);
      g.cells[k] = { imageId: c.imageId, crop: refitCrop(c.crop, rs[k].w / rs[k].h, d.w, d.h) };
    } else extra.push(c);
  });
  return extra;
}
