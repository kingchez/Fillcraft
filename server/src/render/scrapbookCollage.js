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
 * Draws a deckled/torn paper rectangle path with unique per-seed rough edges.
 */
function traceTornRect(ctx, x, y, w, h, seed = 1, jag = 6) {
  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  const step = 10;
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
 * Draws a torn brown kraft paper scrap with a subtle burnt/aged edge rim.
 */
function drawKraftScrap(ctx, x, y, w, h, rotDeg, color, seed) {
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate((rotDeg * Math.PI) / 180);
  ctx.translate(-w / 2, -h / 2);

  traceTornRect(ctx, 0, 0, w, h, seed, 7);
  ctx.fillStyle = color;
  ctx.shadowColor = 'rgba(47, 37, 29, 0.14)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  ctx.fill();
  ctx.shadowColor = 'transparent';

  // Subtle burnt/aged rough paper rim
  ctx.strokeStyle = 'rgba(118, 88, 60, 0.36)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Inner soft kraft fiber grain
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(135, 105, 75, 0.08)';
  ctx.lineWidth = 1;
  for (let ly = 0; ly < h; ly += 6) {
    ctx.beginPath();
    ctx.moveTo(0, ly);
    ctx.lineTo(w, ly);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
}

/**
 * Draws a translucent masking-tape / plaster strip with slightly rough cut ends.
 */
function drawPlasterTape(ctx, cx, cy, w, h, angleDeg, color = 'rgba(212, 182, 142, 0.68)') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((angleDeg * Math.PI) / 180);
  ctx.beginPath();
  ctx.moveTo(-w / 2 + 3, -h / 2);
  ctx.lineTo(w / 2 - 2, -h / 2);
  ctx.lineTo(w / 2, -h / 4);
  ctx.lineTo(w / 2 - 3, 0);
  ctx.lineTo(w / 2, h / 4);
  ctx.lineTo(w / 2 - 2, h / 2);
  ctx.lineTo(-w / 2 + 2, h / 2);
  ctx.lineTo(-w / 2, h / 4);
  ctx.lineTo(-w / 2 + 3, 0);
  ctx.lineTo(-w / 2, -h / 4);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.shadowColor = 'rgba(47, 37, 29, 0.1)';
  ctx.shadowBlur = 4;
  ctx.fill();
  ctx.restore();
}

/**
 * Draws the center lined notebook paper (wider than the brown banner so continuous
 * stripes remain visible on both left and right edges of the kraft strip).
 */
function drawCenterNotebook(ctx, scaleX, scaleY) {
  const sx = (v) => v * scaleX;
  const sy = (v) => v * scaleY;

  // 1. Wide tilted lined notebook sheet in center (x: 575..1345)
  ctx.save();
  const nx = sx(575);
  const ny = sy(98);
  const nw = sx(770);
  const nh = sy(884);
  ctx.translate(nx + nw / 2, ny + nh / 2);
  ctx.rotate((-2.2 * Math.PI) / 180);
  ctx.translate(-nw / 2, -nh / 2);

  traceTornRect(ctx, 0, 0, nw, nh, 7, 6);
  ctx.fillStyle = 'rgba(250, 249, 247, 0.96)';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.08)';
  ctx.shadowBlur = 16;
  ctx.fill();
  ctx.shadowColor = 'transparent';

  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(128, 154, 186, 0.34)';
  ctx.lineWidth = 1.5;
  const lineGap = sy(34);
  for (let ly = sy(44); ly < nh - sy(16); ly += lineGap) {
    ctx.beginPath();
    ctx.moveTo(0, ly);
    ctx.lineTo(nw, ly);
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();

  // 2. Narrower torn kraft/brown strip placed on top (x: 710..1210)
  // Leaving ~80-110px of continuous notebook stripes visible on left & right!
  const kx = sx(710);
  const ky = sy(340);
  const kw = sx(500);
  const kh = sy(380);
  drawKraftScrap(ctx, kx, ky, kw, kh, 0.4, '#e2d3be', 19);
}

/**
 * Returns 1..6 product slots in 1920x1080 space.
 * Side columns sit outside x=[645..1275] so the center notebook stripes peek out
 * cleanly on both sides of the brown kraft banner.
 * Each slot specifies 1-2 partial rough kraft scraps (never all 4 sides) + optional plaster tape.
 */
function getScrapbookSlots(count) {
  // 6-product default (1 large + 2 small on left, 2 small + 1 large on right)
  const TL_LARGE = {
    x: 42, y: 54, w: 585, h: 642, border: 7,
    scraps: [
      { dx: -18, dy: -22, dw: 540, dh: 120, rot: -1.6, color: '#dfd1be' }, // top & left edge peek
      { dx: -16, dy: 40, dw: 90, dh: 340, rot: 1.2, color: '#d7c6b0' },
    ],
    tape: { rx: 0.94, ry: 0.04, angle: -32 },
  };
  const BL_1 = {
    x: 42, y: 722, w: 280, h: 300, border: 4,
    scraps: [
      { dx: -14, dy: -16, dw: 240, dh: 110, rot: 2.8, color: '#e4d6c4' }, // top-left peek
    ],
    tape: { rx: 0.12, ry: 0.95, angle: -36 },
  };
  const BL_2 = {
    x: 347, y: 722, w: 280, h: 300, border: 4,
    scraps: [
      { dx: 40, dy: 210, dw: 255, dh: 105, rot: -2.2, color: '#dbccb8' }, // bottom-right peek
    ],
    tape: { rx: 0.92, ry: 0.92, angle: -42 },
  };
  const TR_1 = {
    x: 1293, y: 54, w: 280, h: 300, border: 4,
    scraps: [
      { dx: -18, dy: -18, dw: 230, dh: 125, rot: -2.5, color: '#e3d5c3' }, // top-left peek
    ],
    tape: { rx: 0.08, ry: 0.08, angle: 28 },
  };
  const TR_2 = {
    x: 1598, y: 54, w: 280, h: 300, border: 4,
    scraps: [
      { dx: 35, dy: -16, dw: 262, dh: 290, rot: 1.8, color: '#d9cab6' }, // top & right peek
    ],
    tape: { rx: 0.88, ry: 0.95, angle: 34 },
  };
  const BR_LARGE = {
    x: 1293, y: 380, w: 585, h: 642, border: 7,
    scraps: [
      { dx: -20, dy: 240, dw: 140, dh: 420, rot: -1.4, color: '#ded0bd' }, // left & bottom peek
      { dx: 220, dy: 530, dw: 382, dh: 132, rot: 1.1, color: '#d5c4ae' },
    ],
    tape: { rx: 0.06, ry: 0.93, angle: 38 },
  };

  // Stacked full-height halves for 2, 3, 4, 5 layouts
  const LEFT_FULL = {
    x: 42, y: 84, w: 585, h: 912, border: 7,
    scraps: [
      { dx: -18, dy: -20, dw: 500, dh: 140, rot: -1.5, color: '#dfd1be' },
      { dx: -16, dy: 620, dw: 120, dh: 310, rot: 1.8, color: '#d8c7b1' },
    ],
    tape: { rx: 0.93, ry: 0.04, angle: -30 },
  };
  const RIGHT_FULL = {
    x: 1293, y: 84, w: 585, h: 912, border: 7,
    scraps: [
      { dx: 110, dy: -18, dw: 495, dh: 130, rot: 1.4, color: '#e2d4c2' },
      { dx: 480, dy: 610, dw: 122, dh: 320, rot: -1.6, color: '#d6c5af' },
    ],
    tape: { rx: 0.07, ry: 0.94, angle: 34 },
  };

  const LEFT_TOP = {
    x: 42, y: 54, w: 585, h: 468, border: 6,
    scraps: [{ dx: -18, dy: -18, dw: 460, dh: 120, rot: -1.6, color: '#dfd1be' }],
    tape: { rx: 0.93, ry: 0.06, angle: -28 },
  };
  const LEFT_BOT = {
    x: 42, y: 554, w: 585, h: 468, border: 6,
    scraps: [{ dx: -16, dy: 340, dw: 420, dh: 145, rot: 1.4, color: '#d8c7b1' }],
    tape: { rx: 0.08, ry: 0.92, angle: 32 },
  };
  const RIGHT_TOP = {
    x: 1293, y: 54, w: 585, h: 468, border: 6,
    scraps: [{ dx: 140, dy: -18, dw: 462, dh: 120, rot: 1.5, color: '#e2d4c2' }],
    tape: { rx: 0.07, ry: 0.06, angle: 28 },
  };
  const RIGHT_BOT = {
    x: 1293, y: 554, w: 585, h: 468, border: 6,
    scraps: [{ dx: 180, dy: 345, dw: 422, dh: 140, rot: -1.4, color: '#d6c5af' }],
    tape: { rx: 0.92, ry: 0.92, angle: -34 },
  };

  if (count <= 1) return [LEFT_FULL];
  if (count === 2) return [LEFT_FULL, RIGHT_FULL];
  if (count === 3) return [LEFT_FULL, RIGHT_TOP, RIGHT_BOT];
  if (count === 4) return [LEFT_TOP, LEFT_BOT, RIGHT_TOP, RIGHT_BOT];
  if (count === 5) return [TL_LARGE, BL_1, BL_2, RIGHT_TOP, RIGHT_BOT];
  return [TL_LARGE, BL_1, BL_2, TR_1, TR_2, BR_LARGE];
}

/**
 * Draws a single scrapbook photo frame with partial burnt-edge kraft scraps,
 * white-background "contain" product normalization, and a plaster/tape accent.
 */
function drawScrapbookSlot(ctx, img, slot, scaleX, scaleY, seed) {
  const x = slot.x * scaleX;
  const y = slot.y * scaleY;
  const w = slot.w * scaleX;
  const h = slot.h * scaleY;
  const border = (slot.border || 5) * Math.min(scaleX, scaleY);

  // 1. Partial rough burnt-edge brown paper scraps (only on 1-2 edges)
  if (Array.isArray(slot.scraps)) {
    slot.scraps.forEach((sc, idx) => {
      drawKraftScrap(
        ctx,
        x + sc.dx * scaleX,
        y + sc.dy * scaleY,
        sc.dw * scaleX,
        sc.dh * scaleY,
        sc.rot,
        sc.color,
        seed * 13 + idx * 7
      );
    });
  }

  // 2. White photo frame + subtle shadow
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(47, 37, 29, 0.14)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;
  ctx.fillRect(x, y, w, h);
  ctx.shadowColor = 'transparent';

  // 3. Contain-normalized product on #FFFFFF inside the frame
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

  // 4. Plaster / masking tape strip at the corner/edge
  if (slot.tape) {
    drawPlasterTape(
      ctx,
      x + slot.tape.rx * w,
      y + slot.tape.ry * h,
      86 * scaleX,
      24 * scaleY,
      slot.tape.angle
    );
  }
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
 * as a static PNG image for 1..6+ products (defaulting to 6 when >6).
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

  // 2. Center lined notebook paper + narrower brown kraft banner (stripes visible on both sides)
  drawCenterNotebook(ctx, scaleX, scaleY);

  // 3. Product slots (2..6+ layouts)
  const slots = getScrapbookSlots(images.length);
  for (let i = 0; i < slots.length; i++) {
    drawScrapbookSlot(ctx, images[i], slots[i], scaleX, scaleY, i + 1);
  }

  // 4. Center handwritten title (#2f251d) inside the kraft banner
  const centerX = width / 2;
  const centerY = height / 2;
  const maxTextW = 430 * scaleX;
  const maxTextH = 300 * scaleY;

  let fontSize = Math.round(88 * scaleY);
  let lines = [];
  while (fontSize >= Math.round(36 * scaleY)) {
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

  // 5. Subtle bottom brand tag on the notebook sheet
  if (brandText) {
    ctx.save();
    const bFontSize = Math.round(24 * scaleY);
    ctx.font = `600 ${bFontSize}px "${SUB_FONT}", sans-serif`;
    ctx.fillStyle = '#5c4b3b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(brandText.toUpperCase(), centerX, 880 * scaleY);
    ctx.restore();
  }

  return canvas.encode('png');
}
