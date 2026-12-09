import fs from 'fs';
import os from 'os';
import path from 'path';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { resolveImageUrl } from '../services/imageFetch.js';

const FONT_DIR = path.join(os.tmpdir(), 'fillcraft-featured-fonts');
const loadedFonts = new Set();

const DISPLAY_FONT = 'Titan One';
const BODY_FONT = 'Poppins';

/**
 * Fetches and registers a Google Font into @napi-rs/canvas once per process.
 */
async function ensureGoogleFont(family, weights = '400;600;700') {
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
    console.warn(`[featuredCollage] Font load failed for "${family}":`, err.message);
  }
}

/**
 * Computes grid cells (x, y, w, h, slot) for 1..6 products:
 * - 1: full canvas
 * - 2: left & right
 * - 3: left tall (1) + right top/bottom (2)
 * - 4: 2x2 grid (top-left, top-right, bottom-left, bottom-right)
 * - 5: 3 top + 2 bottom (leaves bottom-center clean for the brand pill)
 * - 6+: 3 top + 3 bottom
 */
export function computeLayout(count, width, height) {
  const w2 = width / 2;
  const w3 = width / 3;
  const h2 = height / 2;

  if (count <= 1) {
    return [{ x: 0, y: 0, w: width, h: height, slot: 'full' }];
  }
  if (count === 2) {
    return [
      { x: 0, y: 0, w: w2, h: height, slot: 'leftTall' },
      { x: w2, y: 0, w: w2, h: height, slot: 'rightTall' },
    ];
  }
  if (count === 3) {
    return [
      { x: 0, y: 0, w: w2, h: height, slot: 'leftTall' },
      { x: w2, y: 0, w: w2, h: h2, slot: 'topRight' },
      { x: w2, y: h2, w: w2, h: h2, slot: 'bottomRight' },
    ];
  }
  if (count === 4) {
    return [
      { x: 0, y: 0, w: w2, h: h2, slot: 'topLeft' },
      { x: w2, y: 0, w: w2, h: h2, slot: 'topRight' },
      { x: 0, y: h2, w: w2, h: h2, slot: 'bottomLeft' },
      { x: w2, y: h2, w: w2, h: h2, slot: 'bottomRight' },
    ];
  }
  if (count === 5) {
    return [
      { x: 0, y: 0, w: w3, h: h2, slot: 'topLeft' },
      { x: w3, y: 0, w: w3, h: h2, slot: 'topMid' },
      { x: w3 * 2, y: 0, w: w3, h: h2, slot: 'topRight' },
      { x: 0, y: h2, w: w2, h: h2, slot: 'bottomLeft' },
      { x: w2, y: h2, w: w2, h: h2, slot: 'bottomRight' },
    ];
  }
  return [
    { x: 0, y: 0, w: w3, h: h2, slot: 'topLeft' },
    { x: w3, y: 0, w: w3, h: h2, slot: 'topMid' },
    { x: w3 * 2, y: 0, w: w3, h: h2, slot: 'topRight' },
    { x: 0, y: h2, w: w3, h: h2, slot: 'bottomLeft' },
    { x: w3, y: h2, w: w3, h: h2, slot: 'bottomMid' },
    { x: w3 * 2, y: h2, w: w3, h: h2, slot: 'bottomRight' },
  ];
}

/**
 * Draws a single product image into its cell using "contain" normalization
 * over a blurred ambient backdrop so 100% of the product is always visible.
 */
function drawContainedCell(ctx, img, cell) {
  const { x, y, w, h } = cell;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // 1. Ambient blurred cover backdrop
  ctx.fillStyle = '#141414';
  ctx.fillRect(x, y, w, h);

  const blurW = 36;
  const blurH = Math.max(20, Math.round((h / w) * blurW));
  const small = createCanvas(blurW, blurH);
  const sCtx = small.getContext('2d');
  const coverScale = Math.max(blurW / img.width, blurH / img.height);
  const bdw = img.width * coverScale;
  const bdh = img.height * coverScale;
  sCtx.drawImage(img, (blurW - bdw) / 2, (blurH - bdh) / 2, bdw, bdh);

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(small, x, y, w, h);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(x, y, w, h);

  // 2. Contain-normalized foreground product (all parts visible, zero cropping)
  const padRatio = 0.86;
  const maxW = w * padRatio;
  const maxH = h * padRatio;
  const scale = Math.min(maxW / img.width, maxH / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  const dx = x + (w - dw) / 2;
  const dy = y + (h - dh) / 2;

  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

/**
 * Draws a 10-point organic starburst like the Canva corner accents.
 */
function drawStarburst(ctx, cx, cy, outerR, innerR, points, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draws curved/arced text along a circle, matching the top & bottom orange arcs.
 */
function drawCurvedText(ctx, text, cx, cy, radius, direction, { font, color, letterSpacing = 4 }) {
  if (!text) return;
  const chars = [...text.toUpperCase()];
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const widths = chars.map((ch) => ctx.measureText(ch).width + letterSpacing);
  const totalWidth = widths.reduce((a, b) => a + b, 0) - letterSpacing;
  const totalAngle = totalWidth / radius;

  // direction: 'up' curves above (cx, cy); 'down' curves below (cx, cy)
  let currentAngle = direction === 'up' ? -Math.PI / 2 - totalAngle / 2 : Math.PI / 2 + totalAngle / 2;

  for (let i = 0; i < chars.length; i++) {
    const charW = widths[i];
    const halfStep = (charW - letterSpacing) / 2 / radius;
    const fullStep = charW / radius;

    if (direction === 'up') {
      const angle = currentAngle + halfStep;
      ctx.save();
      ctx.translate(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
      ctx.rotate(angle + Math.PI / 2);
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
      currentAngle += fullStep;
    } else {
      const angle = currentAngle - halfStep;
      ctx.save();
      ctx.translate(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
      ctx.rotate(angle - Math.PI / 2);
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
      currentAngle -= fullStep;
    }
  }
  ctx.restore();
}

/**
 * Wraps a product name into at most 2 short lines so it never overflows its cell.
 */
function wrapLabel(text, maxCharsPerLine = 16) {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  if (!clean) return [];
  const words = clean.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word.length > maxCharsPerLine ? `${word.slice(0, maxCharsPerLine - 1)}…` : word;
      if (lines.length === 2) break;
    }
  }
  if (current && lines.length < 2) lines.push(current);
  if (lines.length === 2 && words.join(' ').length > lines.join(' ').length + 2) {
    if (!lines[1].endsWith('…')) {
      lines[1] = `${lines[1].slice(0, Math.max(1, maxCharsPerLine - 1))}…`;
    }
  }
  return lines;
}

/**
 * Draws a curved orange hand-drawn style arrow from (x1, y1) to (x2, y2).
 */
function drawCurvedArrow(ctx, x1, y1, cx, cy, x2, y2, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(cx, cy, x2, y2);
  ctx.stroke();

  // Arrowhead tangent at (x2, y2)
  const angle = Math.atan2(y2 - cy, x2 - cx);
  const headLen = 14;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
  ctx.stroke();
  ctx.restore();
}

/**
 * Places the tilted white product label + curved orange arrow per cell slot,
 * avoiding the center title and bottom-center brand pill.
 */
function drawCellCallout(ctx, cell, name, accentColor, fontFamily) {
  const lines = wrapLabel(name, cell.w < 460 ? 14 : 17);
  if (!lines.length) return;

  const { x, y, w, h, slot } = cell;
  const fontSize = cell.w < 460 ? 22 : 26;
  const lineHeight = fontSize * 1.18;

  // Determine label center, rotation (deg), and curved arrow start/ctrl/end
  let lx, ly, rotDeg, ax1, ay1, acx, acy, ax2, ay2;

  switch (slot) {
    case 'topLeft':
      lx = x + w * 0.28;
      ly = y + h * 0.56;
      rotDeg = -14;
      ax1 = x + w * 0.26;
      ay1 = y + h * 0.36;
      acx = x + w * 0.30;
      acy = y + h * 0.20;
      ax2 = x + w * 0.44;
      ay2 = y + h * 0.26;
      break;
    case 'topMid':
      lx = x + w * 0.50;
      ly = y + 48;
      rotDeg = -4;
      ax1 = x + w * 0.68;
      ay1 = y + 72;
      acx = x + w * 0.78;
      acy = y + 115;
      ax2 = x + w * 0.64;
      ay2 = y + 145;
      break;
    case 'topRight':
      lx = x + w * 0.74;
      ly = y + h * 0.42;
      rotDeg = 16;
      ax1 = x + w * 0.80;
      ay1 = y + h * 0.62;
      acx = x + w * 0.76;
      acy = y + h * 0.78;
      ax2 = x + w * 0.60;
      ay2 = y + h * 0.70;
      break;
    case 'bottomLeft':
      lx = x + w * 0.28;
      ly = y + h * 0.66;
      rotDeg = -6;
      ax1 = x + w * 0.28;
      ay1 = y + h * 0.46;
      acx = x + w * 0.24;
      acy = y + h * 0.28;
      ax2 = x + w * 0.42;
      ay2 = y + h * 0.28;
      break;
    case 'bottomMid':
      lx = x + w * 0.50;
      ly = y + h - 38;
      rotDeg = 0;
      ax1 = x + w * 0.22;
      ay1 = y + h - 55;
      acx = x + w * 0.14;
      acy = y + h * 0.62;
      ax2 = x + w * 0.28;
      ay2 = y + h * 0.50;
      break;
    case 'bottomRight':
      lx = x + w * 0.72;
      ly = y + h * 0.58;
      rotDeg = -12;
      ax1 = x + w * 0.76;
      ay1 = y + h * 0.36;
      acx = x + w * 0.72;
      acy = y + h * 0.22;
      ax2 = x + w * 0.56;
      ay2 = y + h * 0.26;
      break;
    case 'leftTall':
      lx = x + w * 0.28;
      ly = y + h * 0.74;
      rotDeg = -10;
      ax1 = x + w * 0.28;
      ay1 = y + h * 0.62;
      acx = x + w * 0.22;
      acy = y + h * 0.50;
      ax2 = x + w * 0.38;
      ay2 = y + h * 0.48;
      break;
    case 'rightTall':
      lx = x + w * 0.72;
      ly = y + h * 0.74;
      rotDeg = 10;
      ax1 = x + w * 0.74;
      ay1 = y + h * 0.62;
      acx = x + w * 0.78;
      acy = y + h * 0.50;
      ax2 = x + w * 0.62;
      ay2 = y + h * 0.48;
      break;
    default: // full
      lx = x + w * 0.20;
      ly = y + h * 0.72;
      rotDeg = -8;
      ax1 = x + w * 0.22;
      ay1 = y + h * 0.60;
      acx = x + w * 0.20;
      acy = y + h * 0.48;
      ax2 = x + w * 0.34;
      ay2 = y + h * 0.46;
      break;
  }

  // Draw curved orange arrow
  drawCurvedArrow(ctx, ax1, ay1, acx, acy, ax2, ay2, accentColor);

  // Draw tilted white label
  ctx.save();
  ctx.translate(lx, ly);
  ctx.rotate((rotDeg * Math.PI) / 180);
  ctx.font = `600 ${fontSize}px "${fontFamily}", sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 2;

  const startY = -((lines.length - 1) * lineHeight) / 2;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], 0, startY + i * lineHeight);
  }
  ctx.restore();
}

/**
 * Splits a title into 2 balanced lines if line1/line2 aren't explicitly provided.
 */
function splitTitle(title, line1, line2) {
  if (line1 || line2) return [line1 || '', line2 || ''].filter(Boolean);
  const words = String(title || 'VIRAL FINDS').trim().split(/\s+/);
  if (words.length <= 1) return [words[0] || 'VIRAL', 'FINDS'];
  if (words.length === 2) return [words[0], words[1]];
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
}

/**
 * Renders the Canva-inspired multi-product featured thumbnail as a PNG buffer.
 */
export async function renderFeaturedCollage({
  products = [],
  title = 'Daily Finds',
  titleLine1,
  titleLine2,
  topText = 'MY AESTHETIC',
  bottomText = 'SHOP THE LOOK',
  brandText = 'Viral Shop',
  accentColor = '#FF9457',
  width = 1280,
  height = 720,
  overlayOpacity = 0.42,
  stripSizeSuffix = true,
} = {}) {
  await Promise.all([
    ensureGoogleFont(DISPLAY_FONT, '400'),
    ensureGoogleFont(BODY_FONT, '400;600;700'),
  ]);

  const activeProducts = products.slice(0, 6);
  const buffers = await Promise.all(
    activeProducts.map((p) => resolveImageUrl(p.image_url, stripSizeSuffix))
  );
  const images = await Promise.all(buffers.map((buf) => loadImage(buf)));

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // Solid black base
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  // 1. Render grid cells with contain-normalized product images
  const cells = computeLayout(images.length, width, height);
  for (let i = 0; i < cells.length; i++) {
    drawContainedCell(ctx, images[i], cells[i]);
  }

  // 2. Subtle grid dividers
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
  ctx.lineWidth = 3;
  for (const cell of cells) {
    ctx.strokeRect(cell.x, cell.y, cell.w, cell.h);
  }

  // 3. Unified dark moody overlay so white & orange text pops
  ctx.fillStyle = `rgba(0, 0, 0, ${overlayOpacity})`;
  ctx.fillRect(0, 0, width, height);

  // 4. Per-product curved orange arrows & tilted white labels
  for (let i = 0; i < cells.length; i++) {
    if (activeProducts[i]?.name) {
      drawCellCallout(ctx, cells[i], activeProducts[i].name, accentColor, BODY_FONT);
    }
  }

  // 5. Corner decorative orange starbursts
  drawStarburst(ctx, 72, 86, 28, 10, 10, accentColor);
  drawStarburst(ctx, width - 92, height - 84, 32, 11, 10, accentColor);

  // 6. Centerpiece: Top orange arc + 2-line bold white title + Bottom orange arc
  const cx = width / 2;
  drawCurvedText(ctx, topText, cx, 505, 355, 'up', {
    font: `600 38px "${BODY_FONT}", sans-serif`,
    color: accentColor,
    letterSpacing: 5,
  });

  const [t1, t2] = splitTitle(title, titleLine1, titleLine2);
  ctx.save();
  ctx.font = `400 96px "${DISPLAY_FONT}", sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;

  if (t2) {
    // Auto-scale down slightly if either line is very wide
    const maxLineW = 540;
    const widest = Math.max(ctx.measureText(t1).width, ctx.measureText(t2).width);
    if (widest > maxLineW) {
      const scaled = Math.max(54, Math.floor(96 * (maxLineW / widest)));
      ctx.font = `400 ${scaled}px "${DISPLAY_FONT}", sans-serif`;
    }
    ctx.fillText(t1, cx, 298);
    ctx.fillText(t2, cx, 404);
  } else {
    ctx.fillText(t1, cx, 352);
  }
  ctx.restore();

  drawCurvedText(ctx, bottomText, cx, 195, 335, 'down', {
    font: `600 28px "${BODY_FONT}", sans-serif`,
    color: accentColor,
    letterSpacing: 4,
  });

  // 7. Bottom-center white brand pill with orange border
  if (brandText) {
    ctx.save();
    ctx.font = `600 22px "${BODY_FONT}", sans-serif`;
    const textW = ctx.measureText(brandText).width;
    const pillW = Math.max(176, textW + 48);
    const pillH = 40;
    const px = cx - pillW / 2;
    const py = height - 110;
    const radius = pillH / 2;

    ctx.beginPath();
    ctx.roundRect(px, py, pillW, pillH, radius);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = accentColor;
    ctx.stroke();

    ctx.fillStyle = '#242424';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(brandText, cx, py + pillH / 2 + 1);
    ctx.restore();
  }

  return canvas.encode('png');
}
