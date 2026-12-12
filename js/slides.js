// Slide "⋯" menu, add-slide button and the layout picker.
import { el, button, showMenu, openModal, toast } from './util.js';
import { LAYOUTS, TEMPLATES, TEMPLATES_LAND, getLayout } from './layouts.js';
import {
  RATIOS, MAX_SLIDES, newSlide, insertSlide, deleteSlide, moveSlide, duplicateSlide, addGrid, isLandscape,
} from './state.js';

export function layoutThumb(layoutId, ratio, size = 64) {
  const R = RATIOS[ratio];
  let w = size, h = (size * R.h) / R.w;
  if (h > size * 1.5) { h = size * 1.5; w = (h * R.w) / R.h; }
  const L = layoutId ? getLayout(layoutId) : null;
  let body = '';
  if (L && L.kind === 'template') {
    const st = L.style || {};
    const d = L.deco || {};
    if (d.card) {
      const [x, y, cw, ch] = d.card;
      body += `<rect x="${x * w}" y="${y * h}" width="${cw * w}" height="${ch * h}" fill="${st.fill || '#fff'}" stroke="#e3e3e6" stroke-width="0.6"/>`;
      if (d.film && ch * h >= cw * w) {
        for (let yy = y * h + 2; yy < (y + ch) * h - 2; yy += 4.5) {
          body += `<rect x="${(x + 0.03) * w}" y="${yy}" width="2.2" height="1.6" fill="#fff"/><rect x="${(x + cw - 0.03) * w - 2.2}" y="${yy}" width="2.2" height="1.6" fill="#fff"/>`;
        }
      } else if (d.film) {
        for (let xx = x * w + 2; xx < (x + cw) * w - 2; xx += 4.5) {
          body += `<rect x="${xx}" y="${(y + 0.03) * h}" width="1.6" height="2.2" fill="#fff"/><rect x="${xx}" y="${(y + ch - 0.03) * h - 2.2}" width="1.6" height="2.2" fill="#fff"/>`;
        }
      }
    }
    const line = st.borderWidth ? ' stroke="#111" stroke-width="1.2"' : '';
    for (const [x, y, cw, ch] of L.cells) body += `<rect x="${x * w}" y="${y * h}" width="${cw * w}" height="${ch * h}" fill="#c9cbd2"${line}/>`;
    if (d.tape && d.card) body += `<rect x="${(d.card[0] + d.card[2] / 2) * w - w * 0.12}" y="${d.card[1] * h - 3}" width="${w * 0.24}" height="6" fill="#c99854" transform="rotate(-3 ${(d.card[0] + d.card[2] / 2) * w} ${d.card[1] * h})"/>`;
  } else if (L) {
    const g = 0.035;
    for (const [x, y, cw, ch] of L.cells) {
      const l = x < 1e-6 ? g : g / 2, r = x + cw > 1 - 1e-6 ? g : g / 2;
      const t = y < 1e-6 ? g : g / 2, b = y + ch > 1 - 1e-6 ? g : g / 2;
      body += `<rect x="${(x + l) * w}" y="${(y + t) * h}" width="${(cw - l - r) * w}" height="${(ch - t - b) * h}" rx="1.5" fill="#c9cbd2"/>`;
    }
  }
  return el('span', {
    class: 'thumb',
    html: `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" rx="3" fill="#fff"/>${body}</svg>`,
  });
}

export function createSlides(app) {
  // One picker with everything on the same page: Blank, Templates, Grids.
  function pickLayout(title, onPick, current, { blank = true } = {}) {
    const templates = el('div', { class: 'layout-grid' });
    const grids = el('div', { class: 'layout-grid' });
    const m = openModal(
      [
        el('div', { class: 'modal-head' }, el('h2', {}, title), button({ icon: 'close', cls: 'ghost icon-only', title: 'Close', onClick: () => m.close() })),
        el('div', { class: 'picker-scroll' },
          blank ? el('div', { class: 'section-label' }, 'Blank') : null,
          blank ? el('div', { class: 'layout-grid' }, option(null)) : null,
          el('div', { class: 'section-label' }, 'Templates'),
          templates,
          el('div', { class: 'section-label' }, 'Grids'),
          grids,
        ),
      ],
      { cls: 'layout-modal' },
    );
    function option(id) {
      return el(
        'button',
        {
          class: 'layout-opt' + (current !== undefined && current === id ? ' current' : ''),
          title: id ? getLayout(id).name : 'Blank',
          onclick: () => {
            m.close();
            onPick(id);
          },
        },
        layoutThumb(id, app.project.ratio),
      );
    }
    // templates drawn for the slide's orientation
    for (const L of isLandscape(app.project.ratio) ? TEMPLATES_LAND : TEMPLATES) templates.append(option(L.id));
    for (const L of LAYOUTS) grids.append(option(L.id));
  }

  function insertAt(at) {
    if (app.project.slides.length >= MAX_SLIDES) return toast(`A carousel can have up to ${MAX_SLIDES} slides`);
    pickLayout('New Slide', (layoutId) => {
      let g = null;
      app.change((p) => {
        insertSlide(p, at, newSlide());
        if (layoutId) g = addGrid(p, layoutId, at, true);
      });
      app.editor.fit();
      if (g) app.select({ type: 'item', id: g.id });
    });
  }

  function openMenu(si, anchor) {
    const p = app.project;
    const n = p.slides.length;
    const full = n >= MAX_SLIDES;
    showMenu(anchor, [
      { label: 'Add Slide Left', icon: 'slideAdd', disabled: full, action: () => insertAt(si) },
      { label: 'Add Slide Right', icon: 'slideAdd', disabled: full, action: () => insertAt(si + 1) },
      { label: 'Duplicate Slide', icon: 'copy', disabled: full, action: () => { app.change((q) => duplicateSlide(q, si)); app.editor.fit(); } },
      { label: 'Move Left', icon: 'left', disabled: si === 0, action: () => app.change((q) => moveSlide(q, si, -1)) },
      { label: 'Move Right', icon: 'right', disabled: si === n - 1, action: () => app.change((q) => moveSlide(q, si, 1)) },
      '-',
      {
        label: 'Delete Slide', icon: 'trash', danger: true, disabled: n <= 1,
        action: () => { app.change((q) => deleteSlide(q, si)); app.editor.fit(); },
      },
    ]);
  }

  return { openMenu, addAtEnd: () => insertAt(app.project.slides.length), pickLayout };
}
