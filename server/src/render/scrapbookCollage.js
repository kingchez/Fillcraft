import fs from 'fs';
import os from 'os';
import path from 'path';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { resolveImageUrl } from '../services/imageFetch.js';

const FONT_DIR = path.join(os.tmpdir(), 'fillcraft-scrapbook-fonts');
const loadedFonts = new Set();

const SCRIPT_FONT = 'Satisfy';
const SUB_FONT = 'Quicksand';

/**
 * Fetches and registers a Google Font into @napi-rs/canvas once per process.
 */
async function ensureGoogleFont(family, weights = '400;600') {
  if (!family || loadedFonts.has(family)) return;
  loadedFonts.add(family);
  try {
    fs.mkdirSync(FONT_DIR, { recursive: true });
    const cssUrl = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}:wght@${weights}&display=swap`;
    const cssRes = await fetch(cssUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Fillcraft/2.0)' },
    });
    if (!cssRes.ok) return;
    const css = await cssRes.text();
    const urls = [...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com[^)]+)\)/g)].map((m) => m[1]);
    for (let i = 0; i < urls.length; i++) {
      const filePath = path.join(FONT_DIR, `${family.replace(/\s+/g, '_')}_${i}.ttf`);
      if (!fs.existsSync(filePath)) {
        const fontRes = await fetch(urls[i]);
        if (!fontRes.ok) continue;
        fs.writeFileSync(filePath, Buffer.from(await fontRes.arrayBuffer()));
      }
      GlobalFonts.registerFromPath(filePath, family);
    }
  } catch (err) {
    console.warn(`[scrapbookCollage] Font load failed for "${family}":`, err.message);
  }
}

/**
 * Picks up to `max` items at random using Fisher-Yates shuffle.
 */
function pickRandomProducts(products, max = 6) {
  if (products.length <= max) return products;
  const copy = [...products];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, max);
}

/**
 * Draws a deckled/torn paper rectangle path for realistic scrapbook paper layers.
 */
function traceTornRect(ctx, x, y, w, h, seed = 1, jag = 4) {
  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  const step = 12;
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (let px = x; px <= x + w; px += step) {
    ctx.lineTo(px, y + (rand() - 0.5) * jag);
  }
  for (let py = y; py <= y + h; py += step) {
    ctx.lineTo(x + w + (rand() - 0.5) * jag, py);
  }
  for (let px = x + w; px >= x; px -= step) {
    ctx.lineTo(px, y + h + (rand() - 0.5) * jag);
  }
  for (let py = y + h; py >= y; py -= step) {
    ctx.lineTo(x + (rand() - 0.5) * jag, py);
  }
  ctx.closePath();
}

/**
 * Draws a subtle masking-tape strip at (cx, cy) rotated by `angleDeg`.
 */
function drawTape(ctx, cx, cy, w, h, angleDeg, color = 'rgba(205, 174, 134, 0.62)') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((angleDeg * Math.PI) / 180);
  ctx.fillStyle = color;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.restore();
}

/**
 * Draws the center lined notebook paper + torn kraft paper banner.
 */
function drawCenterNotebook(ctx, scaleX, scaleY) {
  const sx = (v) => v * scaleX;
  const sy = (v) => v * scaleY;

  // 1. Tilted lined notebook paper in center
  ctx.save();
  const nx = sx(585.78);
  const ny = sy(108);
  const nw = sx(748.44);
  const nh = sy(864);
  ctx.translate(nx + nw / 2, ny + nh / 2);
  ctx.rotate((-2.54 * Math.PI) / 180);
  ctx.translate(-nw / 2, -nh / 2);

  traceTornRect(ctx, 0, 0, nw, nh, 7, 5);
  ctx.fillStyle = 'rgba(250, 249, 247, 0.92)';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.08)';
  ctx.shadowBlur = 16;
  ctx.fill();
  ctx.shadowColor = 'transparent';

  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(130, 155, 185, 0.28)';
  ctx.lineWidth = 1.5;
  const lineGap = sy(34);
  for (let ly = sy(46); ly < nh - sy(20); ly += lineGap) {
    ctx.beginPath();
    ctx.moveTo(0, ly);
    ctx.lineTo(nw, ly);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();

  // 2. Torn kraft/linen paper banner in the middle for the title
  ctx.save();
  const kx = sx(669.34);
  const ky = sy(334.2);
  const kw = sx(560.07);
  const kh = sy(387.15);
  traceTornRect(ctx, kx, ky, kw, kh, 19, 7);
  ctx.fillStyle = '#e3d5c1';
  ctx.shadowColor = 'rgba(47, 37, 29, 0.16)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  ctx.fill();
  ctx.shadowColor = 'transparent';

  // Subtle woven linen texture lines
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(160, 136, 108, 0.12)';
  ctx.lineWidth = 1;
  for (let y = ky; y < ky + kh; y += 5) {
    ctx.beginPath();
    ctx.moveTo(kx, y);
    ctx.lineTo(kx + kw, y);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
}

/**
 * Returns the 1..6 product slots matching DAHdPbPhiHg (1920x1080 coordinate space).
 */
function getScrapbookSlots(count) {
  const TL_LARGE = { x: 44.67, y: 56.06, w: 637.06, h: 647.62, border: 7, backing: { x: 24, y: 24, w: 650, h: 410, rot: -1.8, color: '#dfd3c3' } };
  const BL_1 = { x: 44.67, y: 721.35, w: 306.0, h: 302.59, border: 4, backing: { x: 22, y: 664, w: 380, h: 390, rot: 4.5, color: '#e5d8c8' } };
  const BL_2 = { x: 375.73, y: 721.35, w: 306.0, h: 302.59, border: 4 };
  const TR_1 = { x: 1229.41, y: 56.06, w: 306.0, h: 302.59, border: 4 };
  const TR_2 = { x: 1560.47, y: 56.06, w: 306.0, h: 302.59, border: 4, backing: { x: 1584, y: 28, w: 312, h: 410, rot: 1.5, color: '#e2d5c5' } };
  const BR_LARGE = { x: 1229.41, y: 379.87, w: 637.06, h: 647.62, border: 7, backing: { x: 1205, y: 584, w: 710, h: 465, rot: 0.8, color: '#dfd3c3' } };

  if (count <= 1) {
    return [TL_LARGE];
  }
  if (count === 2) {
    return [TL_LARGE, BR_LARGE];
  }
  if (count === 3) {
    return [TL_LARGE, TR_1, BR_LARGE];
  }
  if (count === 4) {
    return [TL_LARGE, BL_1, TR_2, BR_LARGE];
  }
  if (count === 5) {
    return [TL_LARGE, BL_1, BL_2, TR_1, BR_LARGE];
  }
  return [TL_LARGE, BL_1, BL_2, TR_1, TR_2, BR_LARGE];
}

/**
 * Draws a single scrapbook photo frame with optional torn paper backing and
 * white-background "contain" product normalization (100% of product visible).
 */
function drawScrapbookSlot(ctx, img, slot, scaleX, scaleY, seed) {
  const x = slot.x * scaleX;
  const y = slot.y * scaleY;
  const w = slot.w * scaleX;
  const h = slot.h * scaleY;
  const border = (slot.border || 5) * Math.min(scaleX, scaleY);

  // Optional torn kraft backing behind the frame
  if (slot.backing) {
    const b = slot.backing;
    ctx.save();
    const bx = b.x * scaleX;
    const by = b.y * scaleY;
    const bw = b.w * scaleX;
    const bh = b.h * scaleY;
    ctx.translate(bx + bw / 2, by + bh / 2);
    ctx.rotate((b.rot * Math.PI) / 180);
    ctx.translate(-bw / 2, -bh / 2);
    traceTornRect(ctx, 0, 0, bw, bh, seed + 31, 5);
    ctx.fillStyle = b.color;
    ctx.fill();
    ctx.restore();
  }

  // White frame + shadow
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(47, 37, 29, 0.14)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;
  ctx.fillRect(x, y, w, h);
  ctx.shadowColor = 'transparent';

  // Inner contain area
  const ix = x + border;
  const iy = y + border;
  const iw = w - border * 2;
  const ih = h - border * 2;

  ctx.beginPath();
  ctx.rect(ix, iy, iw, ih);
  ctx.clip();

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(ix, iy, iw, ih);

  const scale = Math.min(iw / img.width, ih / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  const dx = ix + (iw - dw) / 2;
  const dy = iy + (ih - dh) / 2;

  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

/**
 * Wraps the title cleanly into lines that fit inside the center kraft banner.
 */
function wrapCenterTitle(ctx, text, maxWidth, maxLines = 3) {
  const words = String(text || 'Viral Finds').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';

  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

/**
 * Renders the Canva-inspired Beige Brown Refined Scrapbook Collage (DAHdPbPhiHg)
 * as a static PNG image for 1..6 products with center writing space.
 */
export async function renderScrapbookCollage({
  products = [],
  title = 'Day in my life',
  brandText = 'Viral Shop',
  width = 1280,
  height = 720,
  stripSizeSuffix = true,
} = {}) {
  await Promise.all([
    ensureGoogleFont(SCRIPT_FONT, '400'),
    ensureGoogleFont(SUB_FONT, '500;600'),
  ]);

  const activeProducts = pickRandomProducts(products, 6);
  const buffers = await Promise.all(
    activeProducts.map((p) => resolveImageUrl(p.image_url, stripSizeSuffix))
  );
  const images = await Promise.all(buffers.map((buf) => loadImage(buf)));

  const scaleX = width / 1920;
  const scaleY = height / 1080;

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // 1. Warm off-white scrapbook background (#f1efee)
  ctx.fillStyle = '#f1efee';
  ctx.fillRect(0, 0, width, height);

  // 2. Center lined notebook paper + torn kraft banner
  drawCenterNotebook(ctx, scaleX, scaleY);

  // 3. Up to 6 product slots (contain-normalized on #FFFFFF)
  const slots = getScrapbookSlots(images.length);
  for (let i = 0; i < slots.length; i++) {
    drawScrapbookSlot(ctx, images[i], slots[i], scaleX, scaleY, i + 1);
  }

  // 4. Subtle scrapbook tape accents
  drawTape(ctx, 640 * scaleX, 105 * scaleY, 96 * scaleX, 26 * scaleY, -24);
  drawTape(ctx, 1265 * scaleX, 95 * scaleY, 96 * scaleX, 26 * scaleY, 22);
  drawTape(ctx, 700 * scaleX, 955 * scaleY, 96 * scaleX, 26 * scaleY, -35);

  // 5. Center handwritten title (#2f251d) inside the kraft banner
  const centerX = width / 2;
  const centerY = height / 2;
  const maxTextW = 470 * scaleX;
  const maxTextH = 310 * scaleY;

  let fontSize = Math.round(92 * scaleY);
  let lines = [];
  while (fontSize >= Math.round(38 * scaleY)) {
    ctx.font = `400 ${fontSize}px "${SCRIPT_FONT}", cursive`;
    lines = wrapCenterTitle(ctx, title, maxTextW, 3);
    const totalH = lines.length * fontSize * 1.18;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width), 0);
    if (totalH <= maxTextH && widest <= maxTextW) break;
    fontSize -= 4;
  }

  ctx.save();
  ctx.font = `400 ${fontSize}px "${SCRIPT_FONT}", cursive`;
  ctx.fillStyle = '#2f251d';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(47, 37, 29, 0.12)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 2;

  const lineH = fontSize * 1.18;
  const startY = centerY - ((lines.length - 1) * lineH) / 2;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], centerX, startY + i * lineH);
  }
  ctx.restore();

  // 6. Subtle bottom brand tag on the notebook sheet
  if (brandText) {
    ctx.save();
    const bFontSize = Math.round(24 * scaleY);
    ctx.font = `600 ${bFontSize}px "${SUB_FONT}", sans-serif`;
    ctx.fillStyle = '#5c4b3b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(brandText.toUpperCase(), centerX, 875 * scaleY);
    ctx.restore();
  }

  return canvas.encode('png');
}
