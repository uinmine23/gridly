// Position panel (like SCRL's "Position / Size" sheet): arrange, nudge,
// align to the slide, fill the slide, and exact size/position numbers.
import { el, icon, showMenu } from './util.js';
import { SLIDE_W, slideH, findItem, reorderItem } from './state.js';
import { itemCorners, bounds, refitCrop } from './geometry.js';
import { isGrid, refitGridCells } from './grid.js';

// ---------- pure operations (mutate the project) ----------

function slideRectFor(p, it) {
  const n = p.slides.length;
  const si = Math.max(0, Math.min(n - 1, Math.floor(it.cx / SLIDE_W)));
  return { si, x: si * SLIDE_W, y: 0, w: SLIDE_W, h: slideH(p.ratio) };
}

// Align the item's visible bounds (correct even when rotated) to its slide.
export function alignItem(p, id, how) {
  const it = findItem(p, id);
  if (!it) return;
  const b = bounds(itemCorners(it));
  const r = slideRectFor(p, it);
  const mx = (b.minX + b.maxX) / 2, my = (b.minY + b.maxY) / 2;
  if (how === 'left') it.cx += r.x - b.minX;
  else if (how === 'hcenter') it.cx += r.x + r.w / 2 - mx;
  else if (how === 'right') it.cx += r.x + r.w - b.maxX;
  else if (how === 'top') it.cy += r.y - b.minY;
  else if (how === 'vcenter') it.cy += r.y + r.h / 2 - my;
  else if (how === 'bottom') it.cy += r.y + r.h - b.maxY;
}

// Give the frame a new size; photos keep filling it (same zoom & center),
// collages refit their cells.
export function setFrameSize(it, w, h, dims) {
  w = Math.max(20, w);
  h = Math.max(20, h);
  if (isGrid(it)) {
    it.w = w;
    it.h = h;
    refitGridCells(it, dims);
    return;
  }
  const sameShape = Math.abs(w / h - it.w / it.h) < 1e-4;
  if (it.imageId && it.crop && !sameShape) {
    const d = dims(it.imageId);
    it.crop = { ...refitCrop(it.crop, w / h, d.w, d.h), ratio: 'free' };
  }
  it.w = w;
  it.h = h;
}

export function fillItem(p, id, how, dims) {
  const it = findItem(p, id);
  if (!it) return;
  const r = slideRectFor(p, it);
  const W = SLIDE_W, H = r.h;
  if (how === 'height') {
    const s = H / it.h;
    setFrameSize(it, it.w * s, H, dims);
    it.rotation = 0;
    it.cy = H / 2;
  } else if (how === 'width') {
    const s = W / it.w;
    setFrameSize(it, W, it.h * s, dims);
    it.rotation = 0;
    it.cx = r.x + W / 2;
  } else if (how === 'slide') {
    setFrameSize(it, W, H, dims);
    it.rotation = 0;
    it.cx = r.x + W / 2;
    it.cy = H / 2;
  } else if (how === 'two') {
    // span this slide and the next (or the previous one on the last slide)
    const left = r.si < p.slides.length - 1 ? r.x : Math.max(0, r.x - W);
    setFrameSize(it, Math.min(2, p.slides.length) * W, H, dims);
    it.rotation = 0;
    it.cx = left + it.w / 2;
    it.cy = H / 2;
  }
}

export function setGeometry(p, id, v, lockRatio, dims) {
  const it = findItem(p, id);
  if (!it) return;
  if (v.w != null || v.h != null) {
    let w = v.w ?? it.w, h = v.h ?? it.h;
    if (lockRatio) {
      if (v.w != null) h = (w * it.h) / it.w;
      else w = (h * it.w) / it.h;
    }
    const left = it.cx - it.w / 2, top = it.cy - it.h / 2;
    setFrameSize(it, w, h, dims);
    it.cx = left + it.w / 2; // keep the top-left corner where it was
    it.cy = top + it.h / 2;
  }
  if (v.x != null) it.cx = v.x + it.w / 2;
  if (v.y != null) it.cy = v.y + it.h / 2;
  if (v.rot != null) it.rotation = ((((v.rot + 180) % 360) + 360) % 360) - 180;
}

// ---------- panel ----------

export function openPosition(app, anchor) {
  const id = app.selection && app.selection.id;
  const it0 = id && findItem(app.project, id);
  if (!it0) return;
  const cur = () => findItem(app.project, id);
  const locked = () => !!(cur() && cur().locked);
  const act = (fn) => {
    if (locked()) return;
    app.change((p) => fn(p));
    sync();
  };

  const tb = (ic, label, fn, extra = {}) => {
    const b = el('button', { class: 'pos-btn', title: label, onclick: (e) => fn(e) }, icon(ic), el('span', {}, label));
    if (extra.disabled) b.disabled = true;
    return b;
  };
  const group = (title, ...btns) => el('div', { class: 'pos-group' }, el('div', { class: 'pos-title' }, title), el('div', { class: 'pos-row' + (btns.length === 6 ? ' three' : '') }, ...btns));

  const photo = !isGrid(it0);
  const arrange = el('div', { class: 'pos-tab' },
    group('Arrange',
      tb('toFront', 'To Front', () => act((p) => reorderItem(p, id, 'front'))),
      tb('up', 'Forward', () => act((p) => reorderItem(p, id, 'forward'))),
      tb('down', 'Backward', () => act((p) => reorderItem(p, id, 'backward'))),
      tb('toBack', 'To Back', () => act((p) => reorderItem(p, id, 'back')))),
    group('Nudge',
      ...[['left', 'Left', -1, 0], ['right', 'Right', 1, 0], ['up', 'Up', 0, -1], ['down', 'Down', 0, 1]].map(([ic, label, dx, dy]) =>
        tb(ic, label, (e) => act((p) => { const x = findItem(p, id); const st = e.shiftKey ? 50 : 10; x.cx += dx * st; x.cy += dy * st; })))),
    group('Align to slide',
      tb('alignLeft', 'Left', () => act((p) => alignItem(p, id, 'left'))),
      tb('alignHCenter', 'Center', () => act((p) => alignItem(p, id, 'hcenter'))),
      tb('alignRight', 'Right', () => act((p) => alignItem(p, id, 'right'))),
      tb('alignTop', 'Top', () => act((p) => alignItem(p, id, 'top'))),
      tb('alignVCenter', 'Middle', () => act((p) => alignItem(p, id, 'vcenter'))),
      tb('alignBottom', 'Bottom', () => act((p) => alignItem(p, id, 'bottom')))),
    group('Fill',
      tb('fillH', 'Height', () => act((p) => fillItem(p, id, 'height', app.dims))),
      tb('fillW', 'Width', () => act((p) => fillItem(p, id, 'width', app.dims))),
      tb('fit', 'Slide', () => act((p) => fillItem(p, id, 'slide', app.dims))),
      tb('fill2', '2 Slides', () => act((p) => fillItem(p, id, 'two', app.dims)))),
    photo ? group('Flip',
      tb('flipH', 'Horizontal', () => act((p) => { const x = findItem(p, id); x.flipX = !x.flipX; })),
      tb('flipV', 'Vertical', () => act((p) => { const x = findItem(p, id); x.flipY = !x.flipY; }))) : null,
  );

  // size tab: number fields
  let lockRatio = true;
  const field = (label, unit) => {
    const input = el('input', { type: 'number', class: 'num-input pos-num', step: 1 });
    return { input, el: el('label', { class: 'pos-field' }, el('span', {}, label), el('div', { class: 'pos-num-wrap' }, input, el('small', {}, unit))) };
  };
  const fW = field('Width', 'px'), fH = field('Height', 'px'), fX = field('X', 'px'), fY = field('Y', 'px'), fR = field('Rotation', '°');
  const lockBtn = el('button', { class: 'pos-lock on', title: 'Keep proportions' }, icon('lock'));
  lockBtn.addEventListener('click', () => {
    lockRatio = !lockRatio;
    lockBtn.classList.toggle('on', lockRatio);
    lockBtn.innerHTML = '';
    lockBtn.append(icon(lockRatio ? 'lock' : 'unlock'));
  });
  const apply = (key, input) => {
    const v = Number(input.value);
    if (!Number.isFinite(v)) return sync();
    act((p) => setGeometry(p, id, { [key]: v }, lockRatio, app.dims));
  };
  for (const [key, f] of [['w', fW], ['h', fH], ['x', fX], ['y', fY], ['rot', fR]]) {
    f.input.addEventListener('change', () => apply(key, f.input));
    f.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); f.input.blur(); } });
  }
  const size = el('div', { class: 'pos-tab hidden' },
    el('div', { class: 'pos-grid' }, fW.el, fH.el, el('div', { class: 'pos-lock-wrap' }, lockBtn), fX.el, fY.el, fR.el));

  function sync() {
    const it = cur();
    if (!it) return;
    fW.input.value = Math.round(it.w);
    fH.input.value = Math.round(it.h);
    fX.input.value = Math.round(it.cx - it.w / 2);
    fY.input.value = Math.round(it.cy - it.h / 2);
    fR.input.value = Math.round(it.rotation * 10) / 10;
    const dis = locked();
    panel.querySelectorAll('button.pos-btn, input.pos-num').forEach((b) => (b.disabled = dis));
    note.style.display = dis ? 'block' : 'none';
  }

  const tA = el('button', { class: 'seg-btn on', onclick: () => tab('a') }, 'Arrange');
  const tS = el('button', { class: 'seg-btn', onclick: () => tab('s') }, 'Size');
  function tab(k) {
    tA.classList.toggle('on', k === 'a');
    tS.classList.toggle('on', k === 's');
    arrange.classList.toggle('hidden', k !== 'a');
    size.classList.toggle('hidden', k !== 's');
  }
  const note = el('div', { class: 'pos-note' }, 'This layer is locked. Unlock it to change its position.');
  const panel = el('div', { class: 'style-panel pos-panel', onpointerdown: (e) => e.stopPropagation() },
    el('div', { class: 'seg' }, tA, tS), note, arrange, size);
  showMenu(anchor, [{ custom: panel }]);
  sync();
}
