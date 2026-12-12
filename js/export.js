// Export dialog: swipe-style preview, Instagram-style post preview, and
// saving every slide as a 2160px-wide JPG/PNG.
import { el, button, icon, openModal, toast, sleep } from './util.js';
import { SLIDE_W, slideH, imagesForSlide } from './state.js';
import { renderSlide } from './render.js';
import { adjustKey, processImage, releaseSource } from './adjust.js';
import { isMacApp, native, blobToBase64 } from './platform.js';

const PREVIEW_W = 720;

function toBlob(canvas, type, q) {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode image'))), type, q));
}

function stamp() {
  const d = new Date();
  const z = (n) => String(n).padStart(2, '0');
  return `${String(d.getFullYear()).slice(2)}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`;
}

export function openExport(app) {
  const p = app.project;
  const n = p.slides.length;
  const W = SLIDE_W, H = slideH(p.ratio);
  let idx = 0;
  let mode = 'slides';
  let format = p.format === 'png' ? 'png' : 'jpg';

  const previews = p.slides.map((_, i) => renderSlide(p, i, app.getPreview, PREVIEW_W / W));
  previews.forEach((c) => c.classList.add('pv-canvas'));

  const media = el('div', { class: 'pv-media', style: { aspectRatio: `${W} / ${H}` } });
  const dots = el('div', { class: 'pv-dots' });
  const prev = button({ icon: 'left', cls: 'pv-nav left icon-only', title: 'Previous', onClick: () => go(idx - 1) });
  const next = button({ icon: 'right', cls: 'pv-nav right icon-only', title: 'Next', onClick: () => go(idx + 1) });
  const counter = el('div', { class: 'pv-counter' });
  const mediaWrap = el('div', { class: 'pv-media-wrap' }, media, prev, next, counter);

  const postHead = el('div', { class: 'post-head' }, el('span', { class: 'avatar' }), el('b', {}, 'your.account'), el('span', { class: 'spacer' }), icon('more'));
  const postActions = el('div', { class: 'post-actions' }, icon('heart'), icon('comment'), icon('send'), el('span', { class: 'spacer' }), icon('bookmark'));
  const postCaption = el('div', { class: 'post-caption' }, el('i'), el('i', { class: 'short' }));
  const frame = el('div', { class: 'pv-frame' }, postHead, mediaWrap, postActions, dots, postCaption);
  // keep tall slides (9:16) from overflowing the dialog
  frame.style.width = `min(440px, 100%, calc(56vh * ${(W / H).toFixed(4)}))`;

  const tabSlides = el('button', { class: 'seg-btn', onclick: () => setMode('slides') }, 'Slides');
  const tabPost = el('button', { class: 'seg-btn', onclick: () => setMode('post') }, 'Post preview');
  const fmtJpg = el('button', { class: 'seg-btn', onclick: () => setFormat('jpg') }, 'JPG');
  const fmtPng = el('button', { class: 'seg-btn', onclick: () => setFormat('png') }, 'PNG');
  const status = el('div', { class: 'export-status' });
  // iPhone/iPad: build the images first, then a second tap opens the share
  // sheet ("Save N Images" puts them in Photos). iOS only allows the share
  // sheet right after a tap, so it can't wait for the rendering.
  const shareMode = !isMacApp && canShareFiles() && navigator.maxTouchPoints > 0;
  let prepared = null; // File[] ready to share
  const idleLabel = isMacApp ? 'Save to Folder…' : shareMode ? 'Prepare Images' : `Download ${n} file${n > 1 ? 's' : ''}`;
  const saveBtn = button({ icon: 'share', label: idleLabel, cls: 'primary', onClick: () => (prepared ? shareNow() : save()) });
  const setLabel = (t) => { const l = saveBtn.querySelector('.lbl'); if (l) l.textContent = t; };

  const m = openModal(
    [
      el('div', { class: 'modal-head' }, el('h2', {}, 'Export'), el('div', { class: 'seg' }, tabSlides, tabPost), el('div', { class: 'spacer' }),
        button({ icon: 'close', cls: 'ghost icon-only', title: 'Close', onClick: () => m.close() })),
      el('div', { class: 'pv-stage' }, frame),
      el('div', { class: 'export-foot' },
        el('div', { class: 'seg' }, fmtJpg, fmtPng),
        el('div', { class: 'export-info' }, `${n} slide${n > 1 ? 's' : ''} · ${W} × ${H} px each`),
        el('div', { class: 'spacer' }), status, saveBtn),
    ],
    { cls: 'export-modal' },
  );
  m.onKey = (e) => {
    if (e.key === 'ArrowLeft') go(idx - 1);
    else if (e.key === 'ArrowRight') go(idx + 1);
    else return false;
    return true;
  };

  // swipe with mouse/trackpad drag
  let sx = null;
  media.addEventListener('pointerdown', (e) => (sx = e.clientX));
  media.addEventListener('pointerup', (e) => {
    if (sx == null) return;
    const dx = e.clientX - sx;
    sx = null;
    if (dx < -40) go(idx + 1);
    else if (dx > 40) go(idx - 1);
  });

  function go(i) {
    idx = Math.max(0, Math.min(n - 1, i));
    media.innerHTML = '';
    media.append(previews[idx]);
    dots.innerHTML = '';
    for (let k = 0; k < n; k++) dots.append(el('span', { class: k === idx ? 'on' : '' }));
    prev.style.visibility = idx > 0 ? 'visible' : 'hidden';
    next.style.visibility = idx < n - 1 ? 'visible' : 'hidden';
    counter.textContent = `${idx + 1}/${n}`;
  }
  function setMode(v) {
    mode = v;
    frame.classList.toggle('post', mode === 'post');
    tabSlides.classList.toggle('on', mode === 'slides');
    tabPost.classList.toggle('on', mode === 'post');
  }
  function setFormat(v) {
    format = v;
    if (prepared) { prepared = null; setLabel(idleLabel); status.textContent = ''; }
    fmtJpg.classList.toggle('on', v === 'jpg');
    fmtPng.classList.toggle('on', v === 'png');
    if (app.project.format !== v) {
      app.project.format = v;
      app.save();
    }
  }

  async function save() {
    const type = format === 'png' ? 'image/png' : 'image/jpeg';
    // file names from the project name, e.g. "Trip to Chiang Mai-01.jpg"
    const base = (app.projectName ? app.projectName() : '').replace(/[\/\\:*?"<>|]+/g, '-').trim() || `gridly-${stamp()}`;
    let dir = null;
    if (isMacApp) {
      dir = await native('chooseFolder');
      if (!dir) return;
    }
    saveBtn.disabled = true;
    const cache = new Map();
    const files = [];
    try {
      for (let i = 0; i < n; i++) {
        status.textContent = `Rendering ${i + 1} of ${n}…`;
        const need = imagesForSlide(p, i);
        for (const [id, s] of cache) if (!need.has(id)) { releaseSource(s.bitmap); s.release(); cache.delete(id); }
        for (const id of need) if (!cache.has(id) && app.images.has(id)) cache.set(id, await app.loadFull(id));
        const edited = [];
        const canvas = renderSlide(p, i, (id, a) => {
          const full = cache.get(id);
          if (!full || !adjustKey(a)) return full || null;
          const c = processImage(full.bitmap, full.w, full.h, a);
          if (!c) return full;
          edited.push(c);
          return { bitmap: c, w: full.w, h: full.h };
        }, 1);
        for (const c of edited) c.width = c.height = 0;
        const blob = await toBlob(canvas, type, 0.92);
        canvas.width = canvas.height = 0;
        const name = `${base}-${String(i + 1).padStart(2, '0')}.${format}`;
        if (isMacApp) {
          await native('writeFile', { dir, name, base64: await blobToBase64(blob) });
        } else if (shareMode) {
          files.push(new File([blob], name, { type }));
        } else {
          const url = URL.createObjectURL(blob);
          el('a', { href: url, download: name }).click();
          setTimeout(() => URL.revokeObjectURL(url), 10000);
          await sleep(350);
        }
      }
      status.textContent = '';
      if (shareMode) {
        prepared = files;
        setLabel(`Save ${n} to Photos`);
        status.textContent = 'Tap again, then choose “Save Images”';
        return;
      }
      if (isMacApp) native('reveal', { dir });
      toast(`Saved ${n} slide${n > 1 ? 's' : ''}`);
    } catch (err) {
      console.error(err);
      status.textContent = 'Export failed: ' + (err && err.message ? err.message : err);
    } finally {
      for (const s of cache.values()) { releaseSource(s.bitmap); s.release(); }
      saveBtn.disabled = false;
    }
  }

  async function shareNow() {
    try {
      await navigator.share({ files: prepared, title: app.projectName ? app.projectName() : 'Gridly' });
      toast(`Shared ${prepared.length} slide${prepared.length > 1 ? 's' : ''}`);
    } catch (err) {
      if (err && err.name === 'AbortError') return; // closed the share sheet
      console.error(err);
      status.textContent = 'Could not open the share sheet: ' + (err && err.message ? err.message : err);
    }
  }

  setMode('slides');
  setFormat(format);
  go(0);
}

function canShareFiles() {
  try {
    const f = new File([new Blob(['x'], { type: 'image/jpeg' })], 'x.jpg', { type: 'image/jpeg' });
    return !!(navigator.canShare && navigator.share && navigator.canShare({ files: [f] }));
  } catch {
    return false;
  }
}
