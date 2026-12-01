// Drawing shared by the editor, the export preview and the final export.
// Everything is drawn in strip coordinates (2160 units per slide).
import { SLIDE_W, slideH } from './state.js';
import { DEG } from './geometry.js';
import { isGrid, gridStyle, cellLocalRects } from './grid.js';
import { getLayout } from './layouts.js';

// src = { bitmap, w, h } where w/h are the ORIGINAL image size (the bitmap
// may be a smaller preview; it is stretched to w × h).
export function drawCropped(ctx, src, crop, cx, cy, w, h, rotationDeg, flipX, flipY) {
  ctx.save();
  ctx.translate(cx, cy);
  if (rotationDeg) ctx.rotate(rotationDeg * DEG);
  ctx.beginPath();
  ctx.rect(-w / 2, -h / 2, w, h);
  ctx.clip();
  if (flipX || flipY) ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  const k = w / crop.cw;
  ctx.scale(k, k);
  ctx.translate(-crop.cx, -crop.cy);
  if (crop.angle) ctx.rotate(crop.angle * DEG);
  ctx.drawImage(src.bitmap, -src.w / 2, -src.h / 2, src.w, src.h);
  ctx.restore();
}

export function drawPlaceholder(ctx, r) {
  ctx.save();
  ctx.fillStyle = '#d6d7dc';
  ctx.fillRect(r.x, r.y, r.w, r.h);
  // thin outline so neighbouring empty cells stay visible without gaps
  // (editor only: placeholders are never exported)
  const lw = Math.max(2, Math.min(r.w, r.h) * 0.006);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = lw;
  ctx.strokeRect(r.x + lw / 2, r.y + lw / 2, r.w - lw, r.h - lw);
  const s = Math.min(r.w, r.h) * 0.08;
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.arc(cx, cy, s * 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#7b7e88';
  ctx.lineWidth = s * 0.26;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.7, cy);
  ctx.lineTo(cx + s * 0.7, cy);
  ctx.moveTo(cx, cy - s * 0.7);
  ctx.lineTo(cx, cy + s * 0.7);
  ctx.stroke();
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (r > 0) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

// Draw a grid (collage). Empty cells show a gray "+" only in the editor.
export function drawGrid(ctx, g, getSrc, { placeholders = false } = {}) {
  const s = gridStyle(g);
  ctx.save();
  ctx.translate(g.cx, g.cy);
  if (g.rotation) ctx.rotate(g.rotation * DEG);
  if (s.opacity < 1) ctx.globalAlpha *= Math.max(0, s.opacity);
  const deco = (getLayout(g.layoutId) || {}).deco;
  let card = null;
  if (deco && deco.card) {
    const [x, y, w, h] = deco.card;
    card = { x: -g.w / 2 + x * g.w, y: -g.h / 2 + y * g.h, w: w * g.w, h: h * g.h };
    ctx.save();
    if (deco.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.22)';
      ctx.shadowBlur = Math.min(card.w, card.h) * 0.05;
      ctx.shadowOffsetY = Math.min(card.w, card.h) * 0.015;
    }
    ctx.fillStyle = s.fill || '#ffffff';
    roundRect(ctx, card.x, card.y, card.w, card.h, Math.min(card.w, card.h) * 0.01);
    ctx.fill();
    ctx.restore();
    if (deco.film) {
      // sprocket holes along both long sides of the film
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      if (card.h >= card.w) {
        const hw = card.w * 0.045, hh = hw * 0.7, step = hh * 2.2;
        for (let yy = card.y + step / 2; yy < card.y + card.h - hh; yy += step) {
          roundRect(ctx, card.x + card.w * 0.03, yy, hw, hh, hh * 0.25);
          ctx.fill();
          roundRect(ctx, card.x + card.w - card.w * 0.03 - hw, yy, hw, hh, hh * 0.25);
          ctx.fill();
        }
      } else {
        const hh = card.h * 0.045, hw = hh * 0.7, step = hw * 2.2;
        for (let xx = card.x + step / 2; xx < card.x + card.w - hw; xx += step) {
          roundRect(ctx, xx, card.y + card.h * 0.03, hw, hh, hw * 0.25);
          ctx.fill();
          roundRect(ctx, xx, card.y + card.h - card.h * 0.03 - hh, hw, hh, hw * 0.25);
          ctx.fill();
        }
      }
    }
  }
  cellLocalRects(g).forEach((r, j) => {
    const cell = g.cells[j];
    const src = cell && cell.imageId ? getSrc(cell.imageId) : null;
    const rad = Math.max(0, Math.min(s.radius, r.w / 2, r.h / 2));
    const has = src && cell.crop;
    if (!has && !placeholders && !(s.borderWidth > 0)) return;
    ctx.save();
    // cells that touch get a 1-pixel overlap on their inner sides so no
    // hairline of background shows through the anti-aliased seam
    let q = r;
    if (!(s.gap > 0) && rad === 0) {
      const t = ctx.getTransform();
      const b = 1 / Math.max(1e-6, Math.hypot(t.a, t.b));
      const e = 1e-3, L = -g.w / 2, T = -g.h / 2;
      const ins = Math.max(0, Math.min(s.inset, g.w / 2 - 2, g.h / 2 - 2));
      const l = r.x > L + ins + e ? b : 0, tp = r.y > T + ins + e ? b : 0;
      const rr = r.x + r.w < -L - ins - e ? b : 0, bt = r.y + r.h < -T - ins - e ? b : 0;
      q = { x: r.x - l, y: r.y - tp, w: r.w + l + rr, h: r.h + tp + bt };
    }
    roundRect(ctx, q.x, q.y, q.w, q.h, rad);
    ctx.clip();
    if (has) drawCropped(ctx, src, cell.crop, q.x + q.w / 2, q.y + q.h / 2, q.w, q.h, 0, false, false);
    else if (placeholders) drawPlaceholder(ctx, r);
    ctx.restore();
    if (s.borderWidth > 0) {
      const bw = Math.min(s.borderWidth, r.w / 2, r.h / 2);
      ctx.save();
      roundRect(ctx, r.x + bw / 2, r.y + bw / 2, r.w - bw, r.h - bw, Math.max(0, rad - bw / 2));
      ctx.lineWidth = bw;
      ctx.strokeStyle = s.borderColor;
      ctx.stroke();
      ctx.restore();
    }
  });
  if (card && deco.tape) {
    // a strip of washi tape across the top of the card
    ctx.save();
    ctx.translate(card.x + card.w / 2, card.y);
    ctx.rotate(-3 * DEG);
    ctx.fillStyle = 'rgba(201, 152, 84, 0.88)';
    const tw = card.w * 0.3, th = card.h * 0.07;
    ctx.fillRect(-tw / 2, -th / 2, tw, th);
    ctx.restore();
  }
  ctx.restore();
}

export function drawItems(ctx, p, getSrc, { placeholders = false } = {}) {
  for (const it of p.items) {
    if (isGrid(it)) {
      drawGrid(ctx, it, getSrc, { placeholders });
      continue;
    }
    const src = it.imageId ? getSrc(it.imageId) : null;
    if (!src || !it.crop) {
      // empty photo frame: shown as a gray "+" box in the editor only
      if (!it.imageId && placeholders) {
        ctx.save();
        ctx.translate(it.cx, it.cy);
        if (it.rotation) ctx.rotate(it.rotation * DEG);
        drawPlaceholder(ctx, { x: -it.w / 2, y: -it.h / 2, w: it.w, h: it.h });
        ctx.restore();
      }
      continue;
    }
    drawCropped(ctx, src, it.crop, it.cx, it.cy, it.w, it.h, it.rotation, it.flipX, it.flipY);
  }
}

// Render one slide to a new canvas. scale 1 = full 2160px export size.
export function renderSlide(p, si, getSrc, scale = 1) {
  const W = SLIDE_W;
  const H = slideH(p.ratio);
  const c = document.createElement('canvas');
  c.width = Math.round(W * scale);
  c.height = Math.round(H * scale);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(c.width / W, c.height / H);
  ctx.translate(-si * W, 0);
  ctx.fillStyle = p.background;
  ctx.fillRect(si * W, 0, W, H);
  drawItems(ctx, p, getSrc);
  return c;
}
