// Full-screen photo editor: Styles (film looks) and Edit (sliders).
// Works on one frame (a photo or a collage cell). Nothing is changed in the
// project until Done; Cancel throws the edits away.
import { el, icon } from './util.js';
import { findItem } from './state.js';
import { isGrid, cellFrame } from './grid.js';
import { drawCropped } from './render.js';
import { TOOLS, STYLES, processShared, processImage, cleanAdjust } from './adjust.js';

export function openPhotoEditor(app, sel) {
  const p = app.project;
  const it = findItem(p, sel.id);
  if (!it) return;
  let imageId, crop, fw, fh, flipX = false, flipY = false, ref;
  if (sel.type === 'cell') {
    if (!isGrid(it)) return;
    const cell = it.cells[sel.cell];
    if (!cell || !cell.imageId || !cell.crop) return;
    const f = cellFrame(it, sel.cell);
    imageId = cell.imageId; crop = cell.crop; fw = f.w; fh = f.h;
    ref = { kind: 'cell', id: it.id, ci: sel.cell };
  } else {
    if (isGrid(it) || !it.imageId || !it.crop) return;
    imageId = it.imageId; crop = it.crop; fw = it.w; fh = it.h; flipX = it.flipX; flipY = it.flipY;
    ref = { kind: 'item', id: it.id };
  }
  const im = app.images.get(imageId);
  if (!im) return;
  const start = sel.type === 'cell' ? it.cells[sel.cell].adjust : it.adjust;
  let adj = { ...(start || {}) };
  const past = [], future = [];
  let comparing = false;

  // ---------- layout ----------
  const view = el('canvas', { class: 'pe-canvas' });
  const stage = el('div', { class: 'pe-stage' }, view);
  const btn = (ic, title, fn, cls = '') => {
    const b = el('button', { class: 'pe-btn ' + cls, title, 'aria-label': title }, icon(ic));
    b.addEventListener('click', fn);
    return b;
  };
  const undoB = btn('undo', 'Undo', () => undo());
  const redoB = btn('redo', 'Redo', () => redo());
  const compareB = el('button', { class: 'pe-btn', title: 'Hold to see the original', 'aria-label': 'Compare with original' }, icon('compare'));
  const hold = (on) => (e) => { e.preventDefault(); comparing = on; compareB.classList.toggle('on', on); draw(); };
  compareB.addEventListener('pointerdown', hold(true));
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) compareB.addEventListener(ev, hold(false));
  const resetB = el('button', { class: 'pe-text', onclick: () => { if (!isEmpty(adj)) { push(); adj = {}; refresh(); } } }, 'Reset');
  const top = el('div', { class: 'pe-top' },
    btn('close', 'Cancel', () => close(false), 'glassy'),
    el('div', { class: 'pe-group glassy' }, undoB, redoB, compareB),
    el('div', { class: 'pe-right' }, resetB, btn('check', 'Done', () => close(true), 'done')),
  );

  const tabStyles = el('button', { class: 'pe-tab', onclick: () => setTab('styles') }, 'Styles');
  const tabEdit = el('button', { class: 'pe-tab', onclick: () => setTab('edit') }, 'Edit');
  const tabs = el('div', { class: 'pe-tabs' }, tabStyles, tabEdit);
  const panel = el('div', { class: 'pe-panel' });
  const bottom = el('div', { class: 'pe-bottom' }, panel, tabs);
  const root = el('div', { class: 'photo-edit' }, top, stage, bottom);
  document.body.append(root);
  app.photoEditing = true;

  // ---------- drawing ----------
  let raf = 0;
  function draw() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      paint();
    });
  }
  function paint() {
    const R = stage.getBoundingClientRect();
    if (!R.width || !R.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const s = Math.min(R.width / fw, R.height / fh);
    const w = Math.max(1, Math.round(fw * s)), h = Math.max(1, Math.round(fh * s));
    if (view.width !== Math.round(w * dpr) || view.height !== Math.round(h * dpr)) {
      view.width = Math.round(w * dpr);
      view.height = Math.round(h * dpr);
      view.style.width = w + 'px';
      view.style.height = h + 'px';
    }
    const ctx = view.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, view.width, view.height);
    const k = view.width / fw;
    ctx.scale(k, k);
    let bitmap = im.preview;
    if (!comparing && !isEmpty(adj)) bitmap = processShared(im.preview, im.preview.width, im.preview.height, adj) || im.preview;
    ctx.imageSmoothingQuality = 'high';
    drawCropped(ctx, { bitmap, w: im.w, h: im.h }, crop, fw / 2, fh / 2, fw, fh, 0, flipX, flipY);
  }
  const ro = new ResizeObserver(draw);
  ro.observe(stage);

  // ---------- history ----------
  const snap = () => JSON.stringify(adj);
  function push() {
    past.push(snap());
    if (past.length > 100) past.shift();
    future.length = 0;
  }
  function undo() {
    if (!past.length) return;
    future.push(snap());
    adj = JSON.parse(past.pop());
    refresh();
  }
  function redo() {
    if (!future.length) return;
    past.push(snap());
    adj = JSON.parse(future.pop());
    refresh();
  }
  function isEmpty(a) {
    return !cleanAdjust(a);
  }

  // ---------- Styles ----------
  let thumbs = null;
  function styleThumbs() {
    if (thumbs) return thumbs;
    // a small square of the photo, then one processed copy per style
    const S = 132;
    const base = document.createElement('canvas');
    base.width = base.height = S;
    const g = base.getContext('2d');
    const pw = im.preview.width, ph = im.preview.height, m = Math.min(pw, ph);
    g.imageSmoothingQuality = 'high';
    g.drawImage(im.preview, (pw - m) / 2, (ph - m) / 2, m, m, 0, 0, S, S);
    thumbs = new Map(STYLES.map((st) => [st.id, st.id === 'none' ? base : processImage(base, S, S, { style: st.id, styleAmount: 100 }) || base]));
    return thumbs;
  }
  function renderStyles() {
    const t = styleThumbs();
    const cur = adj.style || 'none';
    const row = el('div', { class: 'pe-styles' }, ...STYLES.map((st) => {
      const c = t.get(st.id);
      const img = el('canvas', { class: 'pe-thumb', width: c.width, height: c.height });
      img.getContext('2d').drawImage(c, 0, 0);
      const b = el('button', { class: 'pe-style' + (cur === st.id ? ' on' : '') }, img, el('span', {}, st.name));
      b.addEventListener('click', () => {
        if ((adj.style || 'none') === st.id) return;
        push();
        if (st.id === 'none') { delete adj.style; delete adj.styleAmount; } else { adj.style = st.id; adj.styleAmount = adj.styleAmount ?? 100; }
        refresh();
      });
      return b;
    }));
    panel.append(row);
    requestAnimationFrame(() => row.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' }));
    if (cur !== 'none') panel.prepend(sliderRow('Strength', adj.styleAmount ?? 100, 0, 100, (v) => { adj.styleAmount = v; }));
  }

  // ---------- Edit ----------
  let tool = null;
  function renderEdit() {
    if (tool) {
      const t = TOOLS.find((x) => x.key === tool);
      const head = el('div', { class: 'pe-head' },
        el('span', { class: 'pe-title' }, t.label),
        el('button', { class: 'pe-x', title: 'Back to tools', 'aria-label': 'Back to tools', onclick: () => { tool = null; refresh(); } }, icon('close')));
      panel.append(head);
      if (t.extra) panel.append(sliderRow(t.extra.label, adj[t.extra.key] || 0, t.extra.min, t.extra.max, (v) => { adj[t.extra.key] = v; }));
      panel.append(sliderRow(t.extra ? t.label : '', adj[t.key] || 0, t.min, t.max, (v) => { adj[t.key] = v; }));
      return;
    }
    const row = el('div', { class: 'pe-tools' }, ...TOOLS.map((t) => {
      const b = el('button', { class: 'pe-tool' + (adj[t.key] ? ' set' : '') }, el('span', { class: 'pe-ic' }, icon(t.icon)), el('span', {}, t.label));
      b.addEventListener('click', () => { tool = t.key; refresh(); });
      return b;
    }));
    panel.append(row);
  }

  // label (optional) · slider · number box; double-tap the slider to reset
  function sliderRow(label, value, min, max, set) {
    const range = el('input', { type: 'range', min, max, step: 1, value, class: 'pe-range' });
    const num = el('input', { type: 'number', min, max, step: 1, value, class: 'pe-num', inputmode: 'numeric' });
    const zero = min < 0 ? 0 : min;
    const pct = () => ((Number(range.value) - min) / (max - min)) * 100;
    const fillBar = () => {
      const a = ((zero - min) / (max - min)) * 100, b = pct();
      range.style.setProperty('--a', Math.min(a, b) + '%');
      range.style.setProperty('--b', Math.max(a, b) + '%');
    };
    let started = false;
    const apply = (v) => {
      v = Math.max(min, Math.min(max, Math.round(Number(v) || 0)));
      if (!started) { push(); started = true; }
      set(v);
      range.value = v;
      num.value = v;
      fillBar();
      updateMarks();
      draw();
    };
    range.addEventListener('input', () => apply(range.value));
    range.addEventListener('change', () => { started = false; });
    num.addEventListener('change', () => { apply(num.value); started = false; });
    let lastTap = 0;
    range.addEventListener('pointerdown', () => {
      const now = Date.now();
      if (now - lastTap < 300) { apply(zero); started = false; }
      lastTap = now;
    });
    fillBar();
    return el('div', { class: 'pe-slider' }, label ? el('span', { class: 'pe-lbl' }, label) : null, range, num);
  }

  // ---------- state ----------
  let tab = adj.style && !Object.keys(adj).some((k) => k !== 'style' && k !== 'styleAmount') ? 'styles' : 'edit';
  function setTab(t) {
    tab = t;
    tool = null;
    refresh();
  }
  function updateMarks() {
    undoB.disabled = !past.length;
    redoB.disabled = !future.length;
    resetB.disabled = isEmpty(adj);
    tabStyles.classList.toggle('dot', !!adj.style);
    tabEdit.classList.toggle('dot', TOOLS.some((t) => adj[t.key]));
  }
  function refresh() {
    panel.innerHTML = '';
    tabStyles.classList.toggle('on', tab === 'styles');
    tabEdit.classList.toggle('on', tab === 'edit');
    if (tab === 'styles') renderStyles();
    else renderEdit();
    updateMarks();
    draw();
  }

  function onKey(e) {
    e.stopImmediatePropagation();
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (tool) { tool = null; refresh(); } else close(false); }
    else if (e.key === 'Enter' && e.target.tagName !== 'INPUT') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); e.shiftKey ? redo() : undo(); }
  }
  window.addEventListener('keydown', onKey, true);

  function close(save) {
    window.removeEventListener('keydown', onKey, true);
    ro.disconnect();
    if (raf) cancelAnimationFrame(raf);
    root.remove();
    app.photoEditing = false;
    if (save) {
      const next = cleanAdjust(adj);
      const prev = cleanAdjust(start || {});
      if (JSON.stringify(next) !== JSON.stringify(prev)) {
        app.change((p2) => {
          const t = findItem(p2, ref.id);
          if (!t) return;
          const o = ref.kind === 'cell' ? t.cells[ref.ci] : t;
          if (!o) return;
          if (next) o.adjust = next;
          else delete o.adjust;
        });
      }
    }
    app.editor?.draw?.();
  }

  refresh();
}
