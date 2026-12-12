// Small DOM + misc helpers shared by every module.

export const uid = () =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function debounce(fn, ms) {
  let t = 0;
  const d = (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
  d.flush = () => {
    clearTimeout(t);
    fn();
  };
  return d;
}

export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') n.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    n.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return n;
}

const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 9"/>',
  slideAdd: '<rect x="3" y="5" width="12" height="14" rx="2"/><path d="M19 9v6M16 12h6"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
  crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  flipH: '<path d="M12 3v18"/><path d="M9 7L4 17h5z"/><path d="M15 7l5 10h-5z"/>',
  flipV: '<path d="M3 12h18"/><path d="M7 9l10-5v5z"/><path d="M7 15l10 5v-5z"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  replace: '<path d="M20 11a8 8 0 0 0-14.6-4.4L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0 0 14.6 4.4L20 16"/><path d="M20 21v-5h-5"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  newDoc: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M12 12v6M9 15h6"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  comment: '<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.2A8 8 0 1 1 20 12z"/>',
  send: '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  toFront: '<rect x="8" y="8" width="12" height="12" rx="2" fill="currentColor" fill-opacity=".25"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',
  toBack: '<rect x="4" y="4" width="12" height="12" rx="2"/><path d="M20 8v10a2 2 0 0 1-2 2H8" opacity=".6"/>',
  alignLeft: '<path d="M4 3v18"/><rect x="7" y="6" width="12" height="4" rx="1"/><rect x="7" y="14" width="8" height="4" rx="1"/>',
  alignHCenter: '<path d="M12 3v18"/><rect x="5" y="6" width="14" height="4" rx="1"/><rect x="7" y="14" width="10" height="4" rx="1"/>',
  alignRight: '<path d="M20 3v18"/><rect x="5" y="6" width="12" height="4" rx="1"/><rect x="9" y="14" width="8" height="4" rx="1"/>',
  alignTop: '<path d="M3 4h18"/><rect x="6" y="7" width="4" height="12" rx="1"/><rect x="14" y="7" width="4" height="8" rx="1"/>',
  alignVCenter: '<path d="M3 12h18"/><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="7" width="4" height="10" rx="1"/>',
  alignBottom: '<path d="M3 20h18"/><rect x="6" y="5" width="4" height="12" rx="1"/><rect x="14" y="9" width="4" height="8" rx="1"/>',
  fillH: '<path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4"/>',
  fillW: '<path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/>',
  fill2: '<rect x="2" y="6" width="9" height="12" rx="1"/><rect x="13" y="6" width="9" height="12" rx="1"/><path d="M5 12h14"/>',
  position: '<path d="M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3"/>',
  projects: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  grip: '<circle cx="9" cy="6" r="1.3" fill="currentColor"/><circle cx="15" cy="6" r="1.3" fill="currentColor"/><circle cx="9" cy="12" r="1.3" fill="currentColor"/><circle cx="15" cy="12" r="1.3" fill="currentColor"/><circle cx="9" cy="18" r="1.3" fill="currentColor"/><circle cx="15" cy="18" r="1.3" fill="currentColor"/>',
  rotateFrame: '<rect x="3" y="7" width="11" height="14" rx="1.5"/><path d="M14 3h3a4 4 0 0 1 4 4v3"/><path d="M18 7l3 3 3-3" transform="translate(-3 0)"/>',
  emptyFrame: '<rect x="3" y="4" width="18" height="16" rx="2" stroke-dasharray="3 2.5"/><path d="M9 12h6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
  style: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
  adjust: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  compare: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/><path d="M12 4h7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-7z" fill="currentColor" fill-opacity=".35"/>',
  exposure: '<circle cx="12" cy="12" r="9"/><path d="M9 9h6M12 6v6M9 16h6"/>',
  brightness: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
  highlights: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18M12 7h7M12 11h8.9M12 15h8M12 19h4.5"/>',
  shadows: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18M12 7H5M12 11H3.1M12 15H4M12 19H7.5"/>',
  warmth: '<path d="M10 13.5V5a2 2 0 0 1 4 0v8.5a4 4 0 1 1-4 0z"/><path d="M12 9v6"/>',
  tint: '<path d="M12 3l6 7a7 7 0 1 1-12 0z"/><path d="M12 10v8"/>',
  vibrance: '<path d="M4 6h16l-8 14z"/><path d="M8 6l6 10M12 6l4 7M16 6l2 3"/>',
  saturation: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><path d="M12 12l5-4M7 16h0M17 16h0M7 8h0"/>',
  sharpness: '<path d="M12 3l9 17H3z"/>',
  blur: '<path d="M12 3c3.5 4.5 6 8 6 11a6 6 0 0 1-12 0c0-3 2.5-6.5 6-11z"/>',
  grain: '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="9" r=".9" fill="currentColor"/><circle cx="15" cy="9" r=".9" fill="currentColor"/><circle cx="12" cy="12" r=".9" fill="currentColor"/><circle cx="9" cy="15" r=".9" fill="currentColor"/><circle cx="15" cy="15" r=".9" fill="currentColor"/>',
  vignette: '<rect x="3" y="4" width="18" height="16" rx="2"/><ellipse cx="12" cy="12" rx="6" ry="5"/>',
  zoomIn: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5M8 11h6M11 8v6"/>',
  zoomOut: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5M8 11h6"/>',
  grid: '<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1"/><rect x="3" y="13" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/>',
};

export function icon(name) {
  const s = document.createElement('span');
  s.className = 'icon';
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
  return s;
}

export function button({ icon: ic, label, onClick, cls = '', title, disabled }) {
  return el(
    'button',
    { class: 'btn ' + cls, title: title || label, disabled: !!disabled, onclick: onClick },
    ic ? icon(ic) : null,
    label ? el('span', { class: 'lbl' }, label) : null,
  );
}

// ---------- modals ----------
const modalStack = [];

export function openModal(content, { onClose, cls = '' } = {}) {
  const back = el('div', { class: 'modal-backdrop' });
  const box = el('div', { class: 'modal ' + cls }, content);
  back.append(box);
  back.addEventListener('pointerdown', (e) => {
    if (e.target === back && entry.dismissable !== false) entry.close();
  });
  document.body.append(back);
  const entry = {
    box,
    close() {
      if (!back.isConnected) return;
      back.remove();
      const i = modalStack.indexOf(entry);
      if (i >= 0) modalStack.splice(i, 1);
      onClose?.();
    },
    onEscape: null,
    onEnter: null,
    onKey: null,
    dismissable: true,
  };
  modalStack.push(entry);
  return entry;
}

export const topModal = () => modalStack[modalStack.length - 1] || null;

// ---------- popover menu ----------
let menuEl = null;
function outside(e) {
  if (menuEl && !menuEl.contains(e.target)) closeMenu();
}
export function closeMenu() {
  if (menuEl) menuEl.remove();
  menuEl = null;
  document.removeEventListener('pointerdown', outside, true);
}
export const menuOpen = () => !!menuEl;

export function showMenu(anchor, items) {
  closeMenu();
  const m = el('div', { class: 'menu' });
  for (const it of items) {
    if (!it) continue;
    if (it === '-') {
      m.append(el('div', { class: 'menu-sep' }));
      continue;
    }
    if (it.custom) {
      m.append(it.custom);
      continue;
    }
    m.append(
      el(
        'button',
        {
          class: 'menu-item' + (it.danger ? ' danger' : ''),
          disabled: !!it.disabled,
          onclick: () => {
            closeMenu();
            it.action();
          },
        },
        it.icon ? icon(it.icon) : el('span', { class: 'icon' }),
        el('span', {}, it.label),
      ),
    );
  }
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  const mr = m.getBoundingClientRect();
  let left = clamp(r.left + r.width / 2 - mr.width / 2, 8, innerWidth - mr.width - 8);
  let top = r.bottom + 6;
  if (top + mr.height > innerHeight - 8) top = Math.max(8, r.top - mr.height - 6);
  m.style.left = left + 'px';
  m.style.top = top + 'px';
  menuEl = m;
  setTimeout(() => document.addEventListener('pointerdown', outside, true));
}

// ---------- toast ----------
export function toast(msg, ms = 2200) {
  let host = document.querySelector('.toasts');
  if (!host) document.body.append((host = el('div', { class: 'toasts' })));
  const t = el('div', { class: 'toast' }, msg);
  host.append(t);
  const close = () => t.remove();
  if (ms > 0) setTimeout(close, ms);
  return { close, set: (m) => (t.textContent = m) };
}
