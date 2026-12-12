// Layers panel: free photos from top to bottom, drag to reorder.
import { el, button } from './util.js';
import { SLIDE_W, moveItemTo, deleteItem } from './state.js';
import { drawCropped, drawGrid } from './render.js';
import { isGrid } from './grid.js';

export function createLayers(app, host) {
  let open = false;
  const list = el('div', { class: 'layer-list' });
  const panel = el(
    'aside',
    { class: 'layers hidden' },
    el('div', { class: 'layers-head' }, el('h3', {}, 'Layers'), button({ icon: 'close', cls: 'ghost icon-only', title: 'Close', onClick: () => toggle(false) })),
    list,
  );
  host.append(panel);

  function thumb(it) {
    const c = el('canvas', { width: 88, height: 88, class: 'layer-thumb' });
    if (isGrid(it)) {
      const ctx = c.getContext('2d');
      const s = Math.min(80 / it.w, 80 / it.h);
      ctx.translate(44, 44);
      ctx.scale(s, s);
      drawGrid(ctx, { ...it, cx: 0, cy: 0, rotation: 0 }, app.getPreview, { placeholders: true });
      return c;
    }
    const src = app.getPreview(it.imageId, it.adjust);
    if (src) {
      const ctx = c.getContext('2d');
      const s = Math.min(80 / it.w, 80 / it.h);
      drawCropped(ctx, src, it.crop, 44, 44, it.w * s, it.h * s, 0, it.flipX, it.flipY);
    }
    return c;
  }

  let dragFrom = -1;
  function update() {
    if (!open || !app.project) return;
    list.innerHTML = '';
    const items = app.project.items;
    if (!items.length) {
      list.append(el('p', { class: 'empty' }, 'Nothing on the canvas yet.'));
      return;
    }
    for (let idx = items.length - 1; idx >= 0; idx--) {
      const it = items[idx];
      const sel = app.selection && app.selection.type === 'item' && app.selection.id === it.id;
      const row = el(
        'div',
        { class: 'layer-row' + (sel ? ' selected' : ''), draggable: 'true' },
        thumb(it),
        el('div', { class: 'layer-meta' }, el('div', {}, isGrid(it) ? `Collage ${idx + 1}` : `Photo ${idx + 1}`), el('small', {}, `Slide ${Math.floor(it.cx / SLIDE_W) + 1}`)),
        button({ icon: it.locked ? 'lock' : 'unlock', cls: 'ghost icon-only' + (it.locked ? ' on' : ''), title: it.locked ? 'Unlock layer' : 'Lock layer', onClick: (e) => { e.stopPropagation(); app.change((p) => { const x = p.items.find((q) => q.id === it.id); if (x) x.locked = !x.locked; }); } }),
        button({ icon: 'trash', cls: 'ghost icon-only', title: 'Delete', onClick: (e) => { e.stopPropagation(); app.change((p) => deleteItem(p, it.id)); } }),
      );
      row.addEventListener('click', () => app.select({ type: 'item', id: it.id }));
      row.addEventListener('dragstart', (e) => {
        dragFrom = idx;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(idx));
        row.classList.add('dragging');
      });
      row.addEventListener('dragend', () => row.classList.remove('dragging'));
      row.addEventListener('dragover', (e) => {
        if (dragFrom < 0) return;
        e.preventDefault();
        row.classList.add('drop');
      });
      row.addEventListener('dragleave', () => row.classList.remove('drop'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const from = dragFrom;
        dragFrom = -1;
        if (from >= 0 && from !== idx) app.change((p) => moveItemTo(p, from, idx));
      });
      list.append(row);
    }
  }

  function toggle(v = !open) {
    open = v;
    panel.classList.toggle('hidden', !open);
    update();
    app.refreshTopBar?.();
  }

  return { toggle, update, get open() { return open; } };
}
