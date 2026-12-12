// Entry point: app state, toolbars, photo import, keyboard shortcuts.
import { el, button, icon, uid, debounce, toast, openModal, topModal, closeMenu, menuOpen, showMenu } from './util.js';
import { History } from './history.js';
import { createStorage } from './storage.js';
import {
  RATIOS, SLIDE_W, newProject, isValidProject, referencedImages, findItem, addItems, fillCells,
  duplicateItem, deleteItem, reorderItem, replaceImage, clearCell, setRatio, migrate, addGrid,
  changeGridLayout, gridCell, putImage,
} from './state.js';
import { isGrid, gridStyle, refitGridCells } from './grid.js';
import { getLayout } from './layouts.js';
import { createEditor } from './editor.js';
import { createSlides, layoutThumb } from './slides.js';
import { createLayers } from './layers.js';
import { createCropper, RATIO_OPTS } from './crop.js';
import { openPosition, fillItem } from './position.js';
import { openProjects, askText } from './projects.js';
import { renderSlide } from './render.js';
import { openExport } from './export.js';
import { isMacApp } from './platform.js';
import { adjustKey, processImage } from './adjust.js';
import { openPhotoEditor } from './photoedit.js';

// iPhone/iPad have less memory: keep the editor's preview copies smaller
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 && !window.webkit?.messageHandlers?.native);
const PREVIEW_MAX = IS_IOS ? 1200 : 1600;
// stop Safari's page-level pinch zoom (pinches go to the editor instead)
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault());

const app = {
  project: null,
  selection: null,
  images: new Map(), // id -> { w, h, preview: canvas, blob }
  history: new History(),
  storage: createStorage(),
};
window.app = app;

// ---------- images ----------
async function decodeToImage(blob) {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
  return { img, url };
}

async function makePreview(blob) {
  const { img, url } = await decodeToImage(blob);
  const w = img.naturalWidth, h = img.naturalHeight;
  const s = Math.min(1, PREVIEW_MAX / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  return { w, h, preview: c };
}

app.dims = (id) => {
  const im = app.images.get(id);
  return im ? { w: im.w, h: im.h } : { w: 1000, h: 1000 };
};
// Edited previews are made once per (photo, look) and kept for a while.
const editedCache = new Map();
const EDITED_MAX = 60;
app.getPreview = (id, adjust) => {
  const im = app.images.get(id);
  if (!im) return null;
  const key = adjust && adjustKey(adjust);
  if (!key) return { bitmap: im.preview, w: im.w, h: im.h };
  const ck = id + '|' + key;
  let c = editedCache.get(ck);
  if (c) {
    editedCache.delete(ck);
    editedCache.set(ck, c);
  } else {
    c = processImage(im.preview, im.preview.width, im.preview.height, adjust) || im.preview;
    editedCache.set(ck, c);
    while (editedCache.size > EDITED_MAX) {
      const [k0, c0] = editedCache.entries().next().value;
      editedCache.delete(k0);
      if (c0 !== im.preview && c0.width) c0.width = c0.height = 0;
    }
  }
  return { bitmap: c, w: im.w, h: im.h };
};
app.loadFull = async (id) => {
  const im = app.images.get(id);
  const { img, url } = await decodeToImage(im.blob);
  return { bitmap: img, w: im.w, h: im.h, release: () => URL.revokeObjectURL(url) };
};

const isImageFile = (f) => (f.type && f.type.startsWith('image/')) || /\.(heic|heif|jpe?g|png|webp|gif|tiff?|bmp|avif)$/i.test(f.name || '');

async function importFiles(files) {
  const list = [...files].filter(isImageFile);
  if (!list.length) return [];
  const t = toast(`Importing ${list.length} photo${list.length > 1 ? 's' : ''}…`, 0);
  const ids = [];
  let failed = 0;
  for (const f of list) {
    try {
      const meta = await makePreview(f);
      const id = uid();
      app.images.set(id, { ...meta, blob: f });
      ids.push(id);
      app.storage.saveImage(id, f).catch((e) => console.error('saveImage failed', e));
    } catch (e) {
      console.warn('Could not open', f.name, e);
      failed++;
    }
  }
  t.close();
  if (failed) toast(`${failed} file${failed > 1 ? 's' : ''} could not be opened`);
  return ids;
}
app.importFiles = importFiles;

function pickFiles(multiple = true) {
  return new Promise((res) => {
    const inp = el('input', { type: 'file', accept: 'image/*,.heic,.heif', multiple });
    inp.style.display = 'none';
    inp.addEventListener('change', () => {
      res([...inp.files]);
      inp.remove();
    });
    inp.addEventListener('cancel', () => {
      res([]);
      inp.remove();
    });
    document.body.append(inp);
    inp.click();
  });
}

// ---------- state changes ----------
app.snapshot = () => JSON.stringify(app.project);
// ---------- projects ----------
app.index = { lastOpenId: null, projects: [] };
app.projectId = null;
const meta = (id) => app.index.projects.find((x) => x.id === id);
app.projectName = () => (meta(app.projectId) || {}).name || 'Untitled';
const saveIndex = () => app.storage.saveIndex(app.index).catch((e) => console.error('saveIndex failed', e));

function thumbOf(p) {
  try {
    return renderSlide(p, 0, app.getPreview, 240 / SLIDE_W).toDataURL('image/jpeg', 0.7);
  } catch {
    return null;
  }
}

// Autosave the open project and refresh its card on the Projects screen.
app.save = debounce(() => {
  const id = app.projectId;
  if (!id) return;
  app.storage.saveProject(id, app.snapshot()).catch((e) => console.error('saveProject failed', e));
  const m = meta(id);
  if (m) {
    Object.assign(m, { updatedAt: Date.now(), ratio: app.project.ratio, slides: app.project.slides.length, thumb: thumbOf(app.project) });
    saveIndex();
  }
}, 400);

function nextName() {
  const used = new Set(app.index.projects.map((x) => x.name));
  for (let i = 1; ; i++) if (!used.has(`Untitled ${i}`)) return `Untitled ${i}`;
}

async function loadImagesFor(p) {
  const ids = [...referencedImages(p)].filter((id) => !app.images.has(id));
  await Promise.all(ids.map(async (id) => {
    try {
      const blob = await app.storage.loadImage(id);
      if (blob) app.images.set(id, { ...(await makePreview(blob)), blob });
      app.editor.draw();
    } catch (e) {
      console.warn('missing image', id, e);
    }
  }));
}

function showProject(id, p) {
  app.projectId = id;
  app.project = p;
  app.selection = null;
  app.history = new History();
  app.index.lastOpenId = id;
  saveIndex();
  app.storage.setTitle(app.projectName());
  refresh();
  requestAnimationFrame(() => app.editor.fit());
}

app.openProject = async (id) => {
  if (app.cropper && app.cropper.active) app.cropper.done();
  app.save.flush();
  let p = null;
  try {
    p = await app.storage.loadProject(id);
  } catch (e) {
    console.error(e);
  }
  if (!isValidProject(p)) return toast('This project could not be opened');
  if (!(p.version >= 2)) p = migrate(p);
  const t = toast('Opening…', 0);
  showProject(id, p);
  await loadImagesFor(p);
  t.close();
  refresh();
};

// Create a project (saved right away) and open it.
async function createProject(p, name) {
  if (app.cropper && app.cropper.active) app.cropper.done();
  app.save.flush();
  const id = uid();
  app.index.projects.push({ id, name: name || nextName(), updatedAt: Date.now(), ratio: p.ratio, slides: p.slides.length, thumb: null });
  await app.storage.saveProject(id, JSON.stringify(p));
  showProject(id, p);
  await loadImagesFor(p);
  app.save();
  return id;
}

app.renameProject = async (id, name) => {
  const m = meta(id);
  if (!m) return;
  m.name = name;
  await saveIndex();
  if (id === app.projectId) app.storage.setTitle(name);
  refreshTopBar();
};

app.duplicateProject = async (id) => {
  app.save.flush();
  const p = id === app.projectId ? JSON.parse(app.snapshot()) : await app.storage.loadProject(id);
  const src = meta(id);
  if (!p || !src) return;
  const nid = uid();
  app.index.projects.push({ ...src, id: nid, name: `${src.name} copy`, updatedAt: Date.now() });
  await app.storage.saveProject(nid, JSON.stringify(p));
  await saveIndex();
};

app.deleteProject = async (id) => {
  // remember deleted projects (their file is kept in the trash, and their
  // photos are not cleaned up) so a mistaken delete can be recovered
  const gone = meta(id);
  if (gone) app.index.trash = [...(app.index.trash || []), { id, name: gone.name, deletedAt: Date.now() }];
  app.index.projects = app.index.projects.filter((x) => x.id !== id);
  await app.storage.deleteProject(id).catch(() => {});
  await saveIndex();
  if (id === app.projectId) {
    app.projectId = null; // don't autosave the deleted one
    const next = [...app.index.projects].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
    if (next) await app.openProject(next.id);
    else await createProject(newProject('4:5'));
  }
};
app.commitLive = (before) => {
  if (app.history.record(before, app.snapshot())) app.save();
  validateSelection();
  refresh();
};
app.change = (fn) => {
  if (app.cropper && app.cropper.active) app.cropper.done();
  const before = app.snapshot();
  fn(app.project);
  app.commitLive(before);
};
app.select = (sel) => {
  app.selection = sel;
  refresh();
};
app.slideIndex = (id) => app.project.slides.findIndex((s) => s.id === id);

function restore(json) {
  const prev = app.project;
  app.project = JSON.parse(json);
  validateSelection();
  app.save();
  refresh();
  if (prev.ratio !== app.project.ratio || prev.slides.length !== app.project.slides.length) app.editor.fit();
}
app.undo = () => {
  const prev = app.history.undo(app.snapshot());
  if (prev != null) restore(prev);
};
app.redo = () => {
  const next = app.history.redo(app.snapshot());
  if (next != null) restore(next);
};
// Called by the Mac menu (Edit > Undo/Redo): text fields keep native undo.
app.menuUndo = () => (isTyping() ? document.execCommand('undo') : app.cropper.active ? app.cropper.cancel() : app.undo());
app.menuRedo = () => (isTyping() ? document.execCommand('redo') : app.redo());

function validateSelection() {
  const s = app.selection;
  if (!s) return;
  if (s.type === 'item' && !findItem(app.project, s.id)) app.selection = null;
  if (s.type === 'cell') {
    const cell = gridCell(app.project, s.id, s.cell);
    if (!cell || !cell.imageId) app.selection = isGrid(findItem(app.project, s.id)) ? { type: 'item', id: s.id } : null;
  }
}

function refresh() {
  app.editor.draw();
  renderBottomBar();
  app.layers.update();
  refreshTopBar();
}
app.refresh = refresh;

// ---------- actions ----------

app.actions = {
  async addPhotos(files) {
    files = files || (await pickFiles(true));
    const ids = await importFiles(files);
    if (!ids.length) return;
    let added = [];
    app.change((p) => (added = addItems(p, ids, app.dims, app.editor.centerSlide())));
    if (added.length) app.select({ type: 'item', id: added[added.length - 1].id });
  },
  async fillFromCell(gridId, cellIdx, files) {
    files = files || (await pickFiles(true));
    const ids = await importFiles(files);
    if (!ids.length) return;
    if (!findItem(app.project, gridId)) return;
    app.change((p) => fillCells(p, gridId, cellIdx, ids, app.dims));
  },
  // Put picked photos into a frame (free photo frame or collage cell). Extra
  // photos fill following empty cells / become free photos.
  async fillFrame(ref, files) {
    if (ref.kind === 'cell') return app.actions.fillFromCell(ref.id, ref.ci, files);
    files = files || (await pickFiles(true));
    const ids = await importFiles(files);
    if (!ids.length || !findItem(app.project, ref.id)) return;
    const it = findItem(app.project, ref.id);
    app.change((p) => {
      putImage(p, ref, ids[0], app.dims);
      if (ids.length > 1) addItems(p, ids.slice(1), app.dims, Math.max(0, Math.min(p.slides.length - 1, Math.floor(it.cx / SLIDE_W))));
    });
    app.select({ type: 'item', id: ref.id });
  },
  // Take the picture out but keep the frame, so another photo can go in later.
  emptyFrame() {
    const s = app.selection;
    if (!s) return;
    if (s.type === 'cell') return app.actions.remove();
    app.change((p) => putImage(p, { kind: 'item', id: s.id }, null, app.dims));
  },
  addGrid() {
    app.slides.pickLayout('Add to This Slide', (layoutId) => {
      let g = null;
      // templates are designed for a whole slide; grids start at 70%
      const full = (getLayout(layoutId) || {}).kind === 'template';
      app.change((p) => (g = addGrid(p, layoutId, app.editor.centerSlide(), full)));
      if (g) app.select({ type: 'item', id: g.id });
    }, undefined, { blank: false });
  },
  changeLayout() {
    const s = app.selection;
    const g = s && findItem(app.project, s.id);
    if (!isGrid(g)) return;
    app.slides.pickLayout('Layout', (layoutId) => app.change((p) => changeGridLayout(p, g.id, layoutId, app.dims)), g.layoutId, { blank: false });
  },
  gridStyle(anchor) {
    const s = app.selection;
    const g = s && findItem(app.project, s.id);
    if (isGrid(g)) openGridStyle(g.id, anchor);
  },
  async replace() {
    const sel = app.selection;
    if (!sel) return;
    const ids = await importFiles(await pickFiles(false));
    if (!ids[0]) return;
    app.change((p) => replaceImage(p, sel, ids[0], app.dims));
  },
  crop(target = app.selection) {
    if (target) app.cropper.start(target);
  },
  editPhoto(target = app.selection) {
    if (target) openPhotoEditor(app, target);
  },
  duplicate() {
    const s = app.selection;
    if (!s || s.type !== 'item') return;
    let copy = null;
    app.change((p) => (copy = duplicateItem(p, s.id)));
    if (copy) app.select({ type: 'item', id: copy.id });
  },
  remove(force = false) {
    const s = app.selection;
    if (!s) return;
    // the Delete key leaves locked layers alone; the bin button still works
    if (!force && s.type === 'item' && findItem(app.project, s.id)?.locked) return toast('This layer is locked');
    if (s.type === 'item') {
      app.change((p) => deleteItem(p, s.id));
      app.select(null);
    } else {
      app.change((p) => clearCell(p, s.id, s.cell));
      app.select({ type: 'item', id: s.id });
    }
  },
  // make the selected photo/collage fill the slide, its width or its height
  fill(how) {
    const s = app.selection;
    if (!s || s.type !== 'item' || findItem(app.project, s.id)?.locked) return;
    app.change((p) => fillItem(p, s.id, how, app.dims));
  },
  toggleLock() {
    const s = app.selection;
    if (!s || s.type !== 'item') return;
    app.change((p) => {
      const it = findItem(p, s.id);
      if (it) it.locked = !it.locked;
    });
  },
  flip(axis) {
    const s = app.selection;
    if (!s || s.type !== 'item' || isGrid(findItem(app.project, s.id))) return;
    app.change((p) => {
      const it = findItem(p, s.id);
      if (axis === 'x') it.flipX = !it.flipX;
      else it.flipY = !it.flipY;
    });
  },
  order(where) {
    const s = app.selection;
    if (s && s.type === 'item') app.change((p) => reorderItem(p, s.id, where));
  },
  nudge(dx, dy) {
    const s = app.selection;
    if (!s || s.type !== 'item' || findItem(app.project, s.id)?.locked) return;
    app.change((p) => {
      const it = findItem(p, s.id);
      it.cx += dx;
      it.cy += dy;
    });
  },
};

// ---------- top bar ----------
const topbar = document.getElementById('topbar');
const undoBtn = button({ icon: 'undo', cls: 'ghost icon-only', title: 'Undo (⌘Z)', onClick: () => app.undo() });
const redoBtn = button({ icon: 'redo', cls: 'ghost icon-only', title: 'Redo (⇧⌘Z)', onClick: () => app.redo() });
const ratioGroup = (label, keys) => el('optgroup', { label }, ...keys.map((k) => el('option', { value: k }, `${k}  ${RATIOS[k].label}`)));
const ratioSel = el('select', { class: 'select', title: 'Slide size' },
  ratioGroup('Portrait', ['4:5', '3:4', '2:3', '9:16']),
  ratioGroup('Square', ['1:1']),
  ratioGroup('Landscape', ['5:4', '4:3', '3:2', '16:9', '1.91:1']));
const setSlideRatio = (r) => {
  app.change((p) => setRatio(p, r, app.dims));
  app.editor.fit();
};
ratioSel.addEventListener('change', () => setSlideRatio(ratioSel.value));
// turn the slides between portrait and landscape (4:5 <-> 5:4, 9:16 <-> 16:9, …)
const turnBtn = button({ icon: 'rotateFrame', cls: 'ghost icon-only', title: 'Switch portrait / landscape', onClick: () => {
  const f = RATIOS[app.project.ratio].flip;
  if (f && f !== app.project.ratio) setSlideRatio(f);
} });
const bgInput = el('input', { type: 'color', class: 'color', title: 'Background color' });
let bgBefore = null;
bgInput.addEventListener('input', () => {
  if (bgBefore == null) bgBefore = app.snapshot();
  app.project.background = bgInput.value;
  app.editor.draw();
});
bgInput.addEventListener('change', () => {
  if (bgBefore != null) app.commitLive(bgBefore);
  bgBefore = null;
});
const layersBtn = button({ icon: 'layers', label: 'Layers', cls: 'ghost', title: 'Layers (⌘L)', onClick: () => app.layers.toggle() });

const nameBtn = el('button', { class: 'proj-title', title: 'Rename project' });
nameBtn.addEventListener('click', async () => {
  const n = await askText('Rename Project', app.projectName(), 'Rename');
  if (n) app.renameProject(app.projectId, n);
});
topbar.append(
  el('div', { class: 'brand' }, el('img', { class: 'logo-img', src: 'icon.png', alt: '' }), el('span', { class: 'brand-name' }, 'Gridly', el('small', {}, 'by ever.story'))),
  button({ icon: 'projects', label: 'Projects', cls: 'ghost', title: 'All projects (⇧⌘P)', onClick: () => app.openProjects() }),
  button({ icon: 'newDoc', cls: 'ghost icon-only', title: 'New project (⌘N)', onClick: () => openNewProject(true) }),
  nameBtn,
  undoBtn,
  redoBtn,
  el('div', { class: 'spacer' }),
  el('label', { class: 'field' }, el('span', {}, 'Size'), ratioSel),
  turnBtn,
  el('label', { class: 'field' }, el('span', {}, 'Background'), bgInput),
  button({ icon: 'fit', cls: 'ghost icon-only', title: 'Zoom to fit (⌘0)', onClick: () => app.editor.fit() }),
  el('div', { class: 'spacer' }),
  el('div', { class: 'pin-right' },
    layersBtn,
    button({ icon: 'share', label: 'Export', cls: 'primary', title: 'Preview & export (⌘E)', onClick: () => openExport(app) }),
  ),
);

// ---------- iPhone / iPad: floating glass controls ----------
// Like the Photos app: the canvas fills the screen and the controls float
// over it in rounded pills. Less-used settings move into a ••• menu.
const touchUI = !isMacApp && matchMedia('(pointer: coarse)').matches;
let undoPill = null;
if (touchUI) {
  document.body.classList.add('touch-ui');
  const exportBtn = topbar.querySelector('.btn.primary');
  const circle = (ic, title, onClick) => {
    const b = button({ icon: ic, cls: 'ghost icon-only glass circle', title, onClick });
    return b;
  };
  layersBtn.classList.add('glass', 'circle');
  const moreBtn = circle('more', 'More', () => showMenu(moreBtn, [
    { icon: 'newDoc', label: 'New Project', action: () => openNewProject(true) },
    '-',
    { custom: el('label', { class: 'menu-custom' }, el('span', {}, 'Size'), ratioSel) },
    { icon: 'rotateFrame', label: 'Switch Portrait / Landscape', disabled: app.project.ratio === '1:1', action: () => turnBtn.click() },
    { custom: el('label', { class: 'menu-custom' }, el('span', {}, 'Background'), bgInput) },
    '-',
    { icon: 'fit', label: 'Zoom to Fit', action: () => app.editor.fit() },
  ]));
  topbar.replaceChildren(
    circle('projects', 'All projects', () => app.openProjects()),
    el('div', { class: 'glass title-pill' }, nameBtn),
    el('div', { class: 'spacer' }),
    layersBtn,
    moreBtn,
    exportBtn,
  );
  undoPill = el('div', { class: 'glass undo-pill' }, undoBtn, redoBtn);
  document.body.append(undoPill);
}
// Room the floating controls cover at the top and bottom of the canvas, so
// "fit" centers the slides in the clear space between them.
app.fitInsets = () => {
  if (!touchUI) return { top: 0, bottom: 0 };
  const hr = document.getElementById('canvas-host').getBoundingClientRect();
  const lows = [bottombar, undoPill, document.querySelector('.zoom-bar')]
    .filter(Boolean).map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => r.top);
  return {
    top: Math.max(0, topbar.getBoundingClientRect().bottom - hr.top),
    bottom: Math.max(0, hr.bottom - Math.min(hr.bottom, ...lows)),
  };
};

function refreshTopBar() {
  nameBtn.textContent = app.projectName();
  undoBtn.disabled = !app.history.canUndo;
  redoBtn.disabled = !app.history.canRedo;
  ratioSel.value = app.project.ratio;
  turnBtn.disabled = app.project.ratio === '1:1';
  if (bgBefore == null) bgInput.value = app.project.background;
  layersBtn.classList.toggle('on', app.layers.open);
}
app.refreshTopBar = () => app.project && refreshTopBar();

// ---------- bottom bar ----------
const bottombar = document.getElementById('bottombar');
function renderCropBar() {
  const cc = app.cropper.ctx();
  if (!cc) return;
  const angle = el('input', { type: 'range', min: -45, max: 45, step: 0.1, value: cc.c.angle, class: 'angle-range' });
  const num = el('input', { type: 'number', min: -45, max: 45, step: 0.1, value: Math.round(cc.c.angle * 10) / 10, class: 'num-input' });
  angle.addEventListener('input', () => {
    app.cropper.setAngle(angle.value);
    num.value = Math.round(Number(angle.value) * 10) / 10;
  });
  num.addEventListener('change', () => {
    app.cropper.setAngle(num.value);
    angle.value = num.value;
  });
  const chips = cc.isCell
    ? null
    : el('div', { class: 'chips' }, ...RATIO_OPTS.map(([key, label]) =>
        el('button', { class: 'chip' + ((cc.c.ratio || 'free') === key ? ' on' : ''), onclick: () => app.cropper.setRatio(key) }, label)));
  bottombar.append(
    el('div', { class: 'crop-bar' },
      chips,
      el('div', { class: 'straighten' }, el('span', { class: 'row-label' }, 'Size'),
        button({ icon: 'zoomOut', cls: 'ghost icon-only', title: 'Make the picture smaller (scroll down / pinch in)', onClick: () => app.cropper.zoomBy(1.1) }),
        button({ icon: 'zoomIn', cls: 'ghost icon-only', title: 'Make the picture bigger (scroll up / pinch out)', onClick: () => app.cropper.zoomBy(1 / 1.1) })),
      el('div', { class: 'straighten' }, el('span', { class: 'row-label' }, 'Straighten'), angle, num),
      button({ icon: 'reset', label: 'Reset', cls: 'ghost', onClick: () => app.cropper.reset() }),
      button({ label: 'Cancel', cls: 'ghost', onClick: () => app.cropper.cancel() }),
      button({ label: 'Done', cls: 'primary', onClick: () => app.cropper.done() }),
    ),
  );
}

function renderBottomBar() {
  bottombar.innerHTML = '';
  bottombar.classList.toggle('cropping', app.cropper.active);
  if (app.cropper.active) return renderCropBar();
  const s = app.selection;
  const A = app.actions;
  let tools;
  const selItem = s && s.type === 'item' ? findItem(app.project, s.id) : null;
  if (isGrid(selItem)) {
    const styleBtn = button({ icon: 'style', label: 'Style', onClick: () => A.gridStyle(styleBtn) });
    const posBtn = button({ icon: 'position', label: 'Position', onClick: () => openPosition(app, posBtn) });
    tools = [
      button({ icon: 'grid', label: 'Layout', onClick: () => A.changeLayout() }),
      styleBtn,
      posBtn,
      button({ icon: 'copy', label: 'Duplicate', title: 'Duplicate (⌘D)', onClick: () => A.duplicate() }),
      button({ icon: 'trash', label: 'Delete', cls: 'danger', onClick: () => A.remove(true) }),
    ];
  } else if (selItem && !selItem.imageId) {
    const posBtn = button({ icon: 'position', label: 'Position', onClick: () => openPosition(app, posBtn) });
    tools = [
      button({ icon: 'image', label: 'Add Photo', onClick: () => A.fillFrame({ kind: 'item', id: selItem.id }) }),
      posBtn,
      button({ icon: 'copy', label: 'Duplicate', title: 'Duplicate (⌘D)', onClick: () => A.duplicate() }),
      button({ icon: 'trash', label: 'Delete', cls: 'danger', onClick: () => A.remove(true) }),
    ];
  } else if (s && s.type === 'item') {
    const posBtn = button({ icon: 'position', label: 'Position', onClick: () => openPosition(app, posBtn) });
    tools = [
      button({ icon: 'replace', label: 'Replace', onClick: () => A.replace() }),
      button({ icon: 'emptyFrame', label: 'Empty Frame', title: 'Take the photo out but keep the frame', onClick: () => A.emptyFrame() }),
      button({ icon: 'adjust', label: 'Edit', title: 'Colour, light and film styles', onClick: () => A.editPhoto() }),
      button({ icon: 'crop', label: 'Crop', onClick: () => A.crop() }),
      posBtn,
      button({ icon: 'copy', label: 'Duplicate', title: 'Duplicate (⌘D)', onClick: () => A.duplicate() }),
      button({ icon: 'trash', label: 'Delete', cls: 'danger', onClick: () => A.remove(true) }),
    ];
  } else if (s && s.type === 'cell') {
    tools = [
      button({ icon: 'adjust', label: 'Edit', title: 'Colour, light and film styles', onClick: () => A.editPhoto() }),
      button({ icon: 'crop', label: 'Crop', onClick: () => A.crop() }),
      button({ icon: 'replace', label: 'Replace', onClick: () => A.replace() }),
      button({ icon: 'trash', label: 'Remove', cls: 'danger', onClick: () => A.remove() }),
    ];
  } else {
    tools = [
      button({ icon: 'image', label: 'Add Photos', onClick: () => A.addPhotos() }),
      button({ icon: 'grid', label: 'Add Collage', onClick: () => A.addGrid() }),
      button({ icon: 'slideAdd', label: 'Add Slide', onClick: () => app.slides.addAtEnd() }),
    ];
  }
  const hint = isGrid(selItem)
    ? 'Click a cell to select it · press and hold a photo, then drag it onto another frame to swap'
    : s
      ? 'Press and hold, then drag onto another frame to swap · double-click to crop · ⌥ disables snapping'
      : 'Click a gray cell to fill it · drag photos across the gaps between slides';
  bottombar.append(
    el('div', { class: 'tools' }, ...tools),
    el('div', { class: 'hint' }, hint),
  );
}

// ---------- collage style panel ----------
const SWATCHES = ['#000000', '#ffffff', '#f2efe9', '#d9d9d9', '#8a8a8a', '#e8b4b8', '#f5d76e', '#7fb3d5', '#82c09a', '#e0763c'];

function openGridStyle(id, anchor) {
  let before = null;
  const g0 = findItem(app.project, id);
  const live = (fn) => {
    const g = findItem(app.project, id);
    if (!g) return;
    if (before == null) before = app.snapshot();
    g.style = { ...gridStyle(g) };
    fn(g.style, g);
    app.editor.draw();
  };
  const commit = () => {
    if (before != null) app.commitLive(before);
    before = null;
  };
  // slider + number box; changing spacing/inset also refits the photos
  const row = (label, key, min, max, step, unit, toUi = (v) => v, fromUi = (v) => v, refit = false) => {
    const v0 = toUi(gridStyle(g0)[key]);
    const range = el('input', { type: 'range', min, max, step, value: v0 });
    const num = el('input', { type: 'number', min, max, step, value: v0, class: 'num-input' });
    const set = (v) => live((st, g) => {
      st[key] = fromUi(Math.max(min, Math.min(max, Number(v) || 0)));
      if (refit) refitGridCells(g, app.dims);
    });
    range.addEventListener('input', () => { num.value = range.value; set(range.value); });
    range.addEventListener('change', commit);
    num.addEventListener('change', () => { range.value = num.value; set(num.value); commit(); });
    return el('div', { class: 'style-row' }, el('div', { class: 'style-label' }, label, unit ? el('span', {}, unit) : null), el('div', { class: 'style-ctl' }, range, num));
  };
  const colorIn = el('input', { type: 'color', class: 'color', value: gridStyle(g0).borderColor });
  colorIn.addEventListener('input', () => live((st) => (st.borderColor = colorIn.value)));
  colorIn.addEventListener('change', commit);
  const sw = el('div', { class: 'swatches' }, ...SWATCHES.map((c) =>
    el('button', { class: 'swatch', style: { background: c }, title: c, onclick: () => { colorIn.value = c; live((st) => (st.borderColor = c)); commit(); } })));
  const panel = el('div', { class: 'style-panel', onpointerdown: (e) => e.stopPropagation() },
    el('div', { class: 'style-title' }, 'Collage Style'),
    row('Spacing', 'gap', 0, 300, 1, 'px', undefined, undefined, true),
    row('Inset', 'inset', 0, 300, 1, 'px', undefined, undefined, true),
    row('Opacity', 'opacity', 0, 100, 1, '%', (v) => Math.round(v * 100), (v) => v / 100),
    row('Corner radius', 'radius', 0, 400, 1, 'px'),
    row('Border width', 'borderWidth', 0, 200, 1, 'px'),
    el('div', { class: 'style-row' }, el('div', { class: 'style-label' }, 'Border color'), el('div', { class: 'style-ctl' }, sw, colorIn)),
  );
  showMenu(anchor, [{ custom: panel }]);
}

// ---------- new project ----------
// firstRun: the empty first project already exists; just pick its size.
const SIZE_SETS = {
  portrait: ['4:5', '3:4', '2:3', '9:16', '1:1'],
  landscape: ['5:4', '4:3', '3:2', '16:9', '1.91:1', '1:1'],
};
function openNewProject(cancellable, firstRun = false) {
  const grid = el('div', { class: 'ratio-grid' });
  const pick = (k) => {
    m.close();
    if (firstRun) {
      app.project.ratio = k;
      app.save();
      refresh();
      app.editor.fit();
    } else createProject(newProject(k));
  };
  const show = (orient) => {
    tP.classList.toggle('on', orient === 'portrait');
    tL.classList.toggle('on', orient === 'landscape');
    grid.innerHTML = '';
    for (const k of SIZE_SETS[orient])
      grid.append(el('button', { class: 'ratio-card', onclick: () => pick(k) }, layoutThumb(null, k, 70), el('b', {}, k), el('small', {}, RATIOS[k].label)));
  };
  const tP = el('button', { class: 'seg-btn', onclick: () => show('portrait') }, 'Portrait');
  const tL = el('button', { class: 'seg-btn', onclick: () => show('landscape') }, 'Landscape');
  const m = openModal(
    [
      el('div', { class: 'modal-head' }, el('h2', {}, 'New Project'), el('div', { class: 'seg' }, tP, tL), el('div', { class: 'spacer' }),
        cancellable ? button({ icon: 'close', cls: 'ghost icon-only', title: 'Close', onClick: () => m.close() }) : null),
      el('p', { class: 'muted' }, 'Choose the size of each slide. Every slide exports at 2160 px wide.'),
      grid,
      firstRun ? null : el('p', { class: 'muted small' }, 'Your current project is kept. Find all projects with the Projects button.'),
    ],
    { cls: 'new-modal' },
  );
  m.dismissable = !!cancellable;
  if (!cancellable) m.onEscape = () => {};
  show('portrait');
}

// ---------- keyboard ----------
function isTyping() {
  const a = document.activeElement;
  return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable);
}

window.addEventListener('keydown', (e) => {
  if (app.photoEditing) return;
  const mod = e.metaKey || e.ctrlKey;
  const m = topModal();
  if (m) {
    if (e.key === 'Escape') {
      e.preventDefault();
      (m.onEscape || m.close)();
    } else if (e.key === 'Enter' && m.onEnter && !(e.target && e.target.tagName === 'BUTTON')) {
      e.preventDefault();
      m.onEnter();
    } else if (m.onKey && !isTyping() && m.onKey(e)) e.preventDefault();
    return;
  }
  if (menuOpen() && e.key === 'Escape') return closeMenu();
  if (app.cropper.active) {
    if (e.key === 'Escape') {
      e.preventDefault();
      app.cropper.cancel();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (isTyping()) document.activeElement.blur();
      app.cropper.done();
    } else if (mod && e.key.toLowerCase() === 'z' && !isTyping()) {
      e.preventDefault();
      app.cropper.cancel();
    }
    return;
  }
  if (isTyping()) return;
  const k = e.key.toLowerCase();
  if (mod && k === 'z') {
    e.preventDefault();
    e.shiftKey ? app.redo() : app.undo();
  } else if (mod && k === 'y') {
    e.preventDefault();
    app.redo();
  } else if (mod && k === 'd') {
    e.preventDefault();
    app.actions.duplicate();
  } else if (mod && k === 'e') {
    e.preventDefault();
    openExport(app);
  } else if (mod && k === 'n') {
    e.preventDefault();
    openNewProject(true);
  } else if (mod && e.shiftKey && k === 'p') {
    e.preventDefault();
    app.openProjects();
  } else if (mod && k === 'o') {
    e.preventDefault();
    app.actions.addPhotos();
  } else if (mod && k === 'l') {
    e.preventDefault();
    app.layers.toggle();
  } else if (mod && k === '0') {
    e.preventDefault();
    app.editor.fit();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    app.actions.remove();
  } else if (e.key === 'Escape') {
    app.select(null);
  } else if (e.key === '[') app.actions.order(mod ? 'back' : 'backward');
  else if (e.key === ']') app.actions.order(mod ? 'front' : 'forward');
  else if (e.key.startsWith('Arrow') && app.selection && app.selection.type === 'item') {
    e.preventDefault();
    const st = e.shiftKey ? 50 : 10;
    const d = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
    app.actions.nudge(d[0], d[1]);
  }
});

// Menu commands from the Mac app.
app.newProject = () => openNewProject(true);
app.openProjects = () => !topModal() && openProjects(app);
app.addPhotos = () => app.actions.addPhotos();
app.openExport = () => !topModal() && openExport(app);
app.toggleLayers = () => app.layers.toggle();
app.fit = () => app.editor.fit();

// ---------- drag & drop files ----------
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) {
    e.preventDefault();
    document.body.classList.add('dropping');
  }
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('dropping');
});
window.addEventListener('drop', (e) => {
  document.body.classList.remove('dropping');
  const files = e.dataTransfer ? [...e.dataTransfer.files] : [];
  if (!files.length) return;
  e.preventDefault();
  if (topModal()) return;
  const f = app.editor.frameAtClient(e.clientX, e.clientY);
  const it = f && findItem(app.project, f.id);
  if (f && f.kind === 'cell') app.actions.fillFromCell(f.id, f.ci, files);
  else if (f && it && !it.imageId) app.actions.fillFrame(f, files);
  else app.actions.addPhotos(files);
});

// ---------- boot ----------
async function boot() {
  const host = document.getElementById('canvas-host');
  app.project = newProject('4:5');
  app.editor = createEditor(app, host);
  app.slides = createSlides(app);
  app.cropper = createCropper(app);
  app.layers = createLayers(app, document.getElementById('stage'));

  let idx = null;
  try {
    idx = await app.storage.loadIndex();
  } catch (e) {
    // could not read saved projects: never fall through to "first launch",
    // which would replace the list of projects
    console.error('loadIndex failed', e);
    toast('Could not read your saved projects. Please quit and reopen Gridly.', 0);
    return;
  }
  if (!idx || !Array.isArray(idx.projects)) {
    // first launch with projects: turn the old single autosave into project 1
    idx = { lastOpenId: null, projects: [] };
    app.index = idx;
    let legacy = null;
    try {
      legacy = await app.storage.loadLegacy();
    } catch {}
    if (isValidProject(legacy)) {
      const p = legacy.version >= 2 ? legacy : migrate(legacy);
      await createProject(p, 'My Project');
      app.save.flush();
      await saveIndex();
      app.storage.deleteLegacy().catch(() => {});
      toast('Your project was moved into Projects');
    }
  }
  app.index = idx;
  const last = meta(idx.lastOpenId) || [...idx.projects].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
  if (last) {
    // start on the Projects screen; the last project loads behind it, so
    // closing the screen (X / Esc) returns straight to it
    const opening = last.id !== app.projectId ? app.openProject(last.id) : null;
    openProjects(app);
    await opening;
  }
  if (!app.projectId) {
    await createProject(newProject('4:5'));
    openNewProject(false, true);
  }
  window.addEventListener('beforeunload', () => app.save.flush());
  // iPhone/iPad Safari may skip beforeunload: save when the app is hidden
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && app.save.flush());
  setupWebApp();
  cleanupImages();
}

// Installed web app (iPhone / iPad / browsers): work offline and ask the
// browser to keep our saved projects (not needed inside the Mac app).
function setupWebApp() {
  if (window.webkit?.messageHandlers?.native) return;
  const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  if (secure && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('service worker', e));
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

// Delete stored photos that no project uses any more. Very cautious: if any
// project cannot be read, nothing is deleted.
async function cleanupImages() {
  try {
    const keep = new Set();
    for (const m of app.index.projects) {
      const p = m.id === app.projectId ? app.project : await app.storage.loadProject(m.id);
      if (!p) return; // unreadable project: keep every photo
      for (const id of referencedImages(p.version >= 2 ? p : migrate(p))) keep.add(id);
    }
    for (const t of app.index.trash || []) {
      const p = await app.storage.loadTrashed(t.id).catch(() => null);
      if (p) for (const id of referencedImages(p.version >= 2 ? p : migrate(p))) keep.add(id);
    }
    if (!keep.size) return; // never wipe all photos at once
    // photos imported during this session may not be saved in a project yet
    for (const id of app.images.keys()) keep.add(id);
    for (const id of (await app.storage.listImages()) || []) if (!keep.has(id)) app.storage.deleteImage(id);
  } catch (e) {
    console.warn('cleanup failed', e);
  }
}

boot();
