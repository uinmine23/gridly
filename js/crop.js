// In-place crop mode (like SCRL): the photo is cropped right on the canvas.
// The full picture shows faded around the frame; drag to move the picture,
// drag the frame's corners/edges to resize it, pinch or ⌘-scroll to zoom,
// and use the bottom bar for ratio presets and straightening.
import { findItem } from './state.js';
import { isGrid, cellFrame } from './grid.js';
import { defaultCrop, clampCrop, fitByZoom, frameForCrop, cropFits, isZoomedOut } from './geometry.js';

export const RATIO_OPTS = [
  ['free', 'Free', null], ['1:1', '1:1', 1], ['2:3', '2:3', 2 / 3], ['3:4', '3:4', 3 / 4],
  ['4:3', '4:3', 4 / 3], ['4:5', '4:5', 4 / 5], ['9:16', '9:16', 9 / 16], ['16:9', '16:9', 16 / 9],
];
export const ratioValue = (key) => (RATIO_OPTS.find((r) => r[0] === key) || [])[2] || null;

export function createCropper(app) {
  let st = null; // { target, before }

  // Live view of what is being cropped. frame = where the photo is on the
  // canvas; c = its crop; set() writes both back into the project.
  function ctx() {
    if (!st) return null;
    const p = app.project;
    const t = st.target;
    if (t.type === 'item') {
      const it = findItem(p, t.id);
      const src = it && !isGrid(it) && app.getPreview(it.imageId, it.adjust);
      if (!src) return null;
      return {
        isCell: false, src, iw: src.w, ih: src.h,
        frame: { cx: it.cx, cy: it.cy, w: it.w, h: it.h },
        c: it.crop, rot: it.rotation, sx: it.flipX ? -1 : 1, sy: it.flipY ? -1 : 1,
        lock: ratioValue(it.crop.ratio),
        set(f, c) { Object.assign(it, { cx: f.cx, cy: f.cy, w: f.w, h: f.h, crop: c }); },
      };
    }
    const g = findItem(p, t.id);
    const cell = isGrid(g) ? g.cells[t.cell] : null;
    const src = cell && cell.imageId && app.getPreview(cell.imageId, cell.adjust);
    if (!src) return null;
    const f = cellFrame(g, t.cell);
    return {
      isCell: true, src, iw: src.w, ih: src.h,
      frame: f,
      c: cell.crop, rot: g.rotation, sx: 1, sy: 1, lock: f.w / f.h,
      set(f, c) { cell.crop = c; },
    };
  }

  function start(target) {
    if (st) done();
    st = { target, before: app.snapshot() };
    const x0 = ctx();
    if (!x0) {
      st = null;
      return;
    }
    app.selection = target.type === 'item' ? { type: 'item', id: target.id } : { ...target };
    app.refresh();
  }

  function finish() {
    st = null;
    app.refresh();
  }
  function done() {
    if (!st) return;
    const before = st.before;
    st = null;
    app.commitLive(before);
  }
  function cancel() {
    if (!st) return;
    app.project = JSON.parse(st.before);
    finish();
  }

  function setAngle(v) {
    const x = ctx();
    if (!x) return;
    v = Math.max(-45, Math.min(45, Number(v) || 0));
    x.set(x.frame, fitByZoom({ ...x.c, angle: v }, x.iw, x.ih, isZoomedOut(x.c, x.iw, x.ih)));
    app.editor.draw();
  }

  // Zoom the picture inside a frame that never changes size (f > 1 =
  // smaller, f < 1 = bigger), like pinching on iPad. Zooming out stops when
  // the picture is exactly as big as the frame, so it always fills it.
  function zoomBy(f) {
    const x = ctx();
    if (!x) return;
    const c = x.c;
    f = Math.max(24 / Math.min(c.cw, c.ch), f);
    let c2 = { ...c, cw: c.cw * f, ch: c.ch * f };
    if (!cropFits(c2, x.iw, x.ih)) c2 = clampCrop(c2, x.iw, x.ih);
    x.set(x.frame, c2);
    app.editor.draw();
  }

  function setRatio(key) {
    const x = ctx();
    if (!x || x.isCell) return;
    const a = ratioValue(key);
    if (!a) {
      x.set(x.frame, { ...x.c, ratio: 'free' });
      return app.refresh();
    }
    const k = x.frame.w / x.c.cw;
    const area = x.frame.w * x.frame.h;
    const nw = Math.sqrt(area * a);
    const c2 = clampCrop({ ...x.c, cw: nw / k, ch: nw / a / k, ratio: key }, x.iw, x.ih);
    x.set(frameForCrop(x.frame, x.c, c2, x.rot, x.sx, x.sy), c2);
    app.refresh();
  }

  function reset() {
    const x = ctx();
    if (!x) return;
    if (x.isCell) {
      x.set(x.frame, defaultCrop(x.iw, x.ih, x.lock, 'cell'));
    } else {
      const c2 = defaultCrop(x.iw, x.ih);
      x.set(frameForCrop(x.frame, x.c, c2, x.rot, x.sx, x.sy), c2);
    }
    app.refresh();
  }

  return {
    get active() { return !!st; },
    get target() { return st && st.target; },
    ctx, start, done, cancel, setAngle, setRatio, reset, zoomBy,
  };
}
