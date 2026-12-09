import fs from 'fs';
import os from 'os';
import path from 'path';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { resolveImageUrl } from '../services/imageFetch.js';

const FONT_DIR = path.join(os.tmpdir(), 'fillcraft-featured-fonts-v2');
const loadedFonts = new Set();

const DISPLAY_FONT = 'DynaPuff';
const BODY_FONT = 'Quicksand';

const MAX_TOP_CHARS = 18;
const MAX_BOTTOM_CHARS = 24;

/**
 * Fetches and registers a Google Font into @napi-rs/canvas once per process.
 */
async function ensureGoogleFont(family, weights = '400;500;600;700') {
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
 * Picks up to `max` items at random using Fisher-Yates shuffle.
 */
function pickRandomProducts(products, max = 4) {
  if (products.length <= max) return products;
  const copy = [...products];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, max);
}

/**
 * Computes grid cells (x, y, w, h, slot) for 1..4 products (max 4):
 * - 1: full canvas
 * - 2: left & right
 * - 3: left tall (1) + right top/bottom (2)
 * - 4: 2x2 grid (top-left, top-right, bottom-left, bottom-right)
 */
export function computeLayout(count, width, height) {
  const w2 = width / 2;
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
  return [
    { x: 0, y: 0, w: w2, h: h2, slot: 'topLeft' },
    { x: w2, y: 0, w: w2, h: h2, slot: 'topRight' },
    { x: 0, y: h2, w: w2, h: h2, slot: 'bottomLeft' },
    { x: w2, y: h2, w: w2, h: h2, slot: 'bottomRight' },
  ];
}

/**
 * Fits a string within `maxChars` cleanly at word boundaries.
 */
function fitToMaxChars(text, maxChars) {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  if (clean.length <= maxChars) return clean;
  const words = clean.split(' ');
  let out = '';
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length <= maxChars) out = next;
    else break;
  }
  return out || clean.slice(0, maxChars);
}

/**
 * Converts a string to Title Case for the big centerpiece title.
 */
function toTitleCase(str) {
  return String(str || '')
    .trim()
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

/**
 * Splits a core phrase into 2 balanced lines for the centerpiece.
 */
function splitIntoTwoLines(phrase) {
  const words = String(phrase || '').trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [words[0] || 'Viral', 'Finds'];
  if (words.length === 2) return [words[0], words[1]];
  const mid = Math.ceil(words.length / 2);
  return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
}

/**
 * Arranges a post title across Top Arc, Middle 2-line Title, and Bottom Arc:
 * e.g. "20 bathroom gadget that will change your routine" ->
 *   topText: "20"
 *   line1: "Bathroom", line2: "Gadgets"
 *   bottomText: "CHANGE YOUR ROUTINE" (trimmed to <= MAX_BOTTOM_CHARS)
 */
export function arrangeTitle(title, { topText, titleLine1, titleLine2, bottomText } = {}) {
  const raw = String(title || 'Viral Finds').trim().replace(/\s+/g, ' ');

  let resolvedTop = topText;
  let resolvedBottom = bottomText;
  let core = raw;

  // 1. Extract leading number/qualifier (e.g. "20", "Top 10", "5 Best") for top arc
  const leadMatch = core.match(/^((?:top\s+|best\s+)?\d+(?:\s+best|\s+must-have)?)\s+(.+)$/i);
  if (leadMatch) {
    if (!resolvedTop) resolvedTop = leadMatch[1].trim();
    core = leadMatch[2].trim();
  }

  // 2. Extract trailing hook clause for bottom arc (e.g. "that will change your routine", "you need")
  const hookMatch = core.match(/^(.+?)\s+(that\s+will\s+.+|that\s+you\s+.+|that\s+.+|you\s+need.*|to\s+upgrade.*|worth\s+.+|for\s+.+)$/i);
  if (hookMatch && hookMatch[1].trim().length >= 3) {
    core = hookMatch[1].trim();
    if (!resolvedBottom) {
      let hook = hookMatch[2].trim();
      // Shorten verbose starter like "that will change your routine" -> "change your routine" if too long
      if (hook.length > MAX_BOTTOM_CHARS) {
        hook = hook.replace(/^that\s+(will\s+)?/i, '').trim();
      }
      if (hook.length > MAX_BOTTOM_CHARS) {
        hook = 'THAT YOU NEED';
      }
      resolvedBottom = hook;
    }
  }

  // 3. Fallbacks when title didn't have a leading number or trailing hook
  if (!resolvedTop) resolvedTop = 'TOP PICKS';
  if (!resolvedBottom) resolvedBottom = 'SHOP THE LOOK';

  resolvedTop = fitToMaxChars(resolvedTop, MAX_TOP_CHARS).toUpperCase();
  resolvedBottom = fitToMaxChars(resolvedBottom, MAX_BOTTOM_CHARS).toUpperCase();

  let l1 = titleLine1;
  let l2 = titleLine2;
  if (!l1 && !l2) {
    [l1, l2] = splitIntoTwoLines(toTitleCase(core));
  }

  return {
    topText: resolvedTop,
    line1: l1 || '',
    line2: l2 || '',
    bottomText: resolvedBottom,
  };
}

/**
 * Draws a product image into its stipulated cell area using "contain" normalization
 * on a white (#FFFFFF) background, fitting width or height as close as possible.
 */
function drawContainedCell(ctx, img, cell) {
  const { x, y, w, h } = cell;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y, w, h);

  const scale = Math.min(w / img.width, h / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  const dx = x + (w - dw) / 2;
  const dy = y + (h - dh) / 2;

  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

/**
 * Draws a 10-petal organic starburst like the Canva corner accents.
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
function wrapLabel(text, maxCharsPerLine = 17) {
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
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(cx, cy, x2, y2);
  ctx.stroke();

  const angle = Math.atan2(y2 - cy, x2 - cx);
  const headLen = 13;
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
  const lines = wrapLabel(name, 17);
  if (!lines.length) return;

  const { x, y, w, h, slot } = cell;
  const fontSize = 27;
  const lineHeight = fontSize * 1.18;

  let lx, ly, rotDeg, ax1, ay1, acx, acy, ax2, ay2;

  switch (slot) {
    case 'topLeft':
      lx = x + w * 0.28;
      ly = y + h * 0.56;
      rotDeg = -16;
      ax1 = x + w * 0.26;
      ay1 = y + h * 0.36;
      acx = x + w * 0.30;
      acy = y + h * 0.20;
      ax2 = x + w * 0.44;
      ay2 = y + h * 0.26;
      break;
    case 'topRight':
      lx = x + w * 0.74;
      ly = y + h * 0.44;
      rotDeg = 18;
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
    case 'bottomRight':
      lx = x + w * 0.72;
      ly = y + h * 0.58;
      rotDeg = -14;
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
    default:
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

  drawCurvedArrow(ctx, ax1, ay1, acx, acy, ax2, ay2, accentColor);

  ctx.save();
  ctx.translate(lx, ly);
  ctx.rotate((rotDeg * Math.PI) / 180);
  ctx.font = `500 ${fontSize}px "${fontFamily}", sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 1;

  const startY = -((lines.length - 1) * lineHeight) / 2;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], 0, startY + i * lineHeight);
  }
  ctx.restore();
}

/**
 * Renders the Canva-inspired multi-product featured thumbnail as a PNG buffer.
 */
export async function renderFeaturedCollage({
  products = [],
  title = 'Viral Finds',
  titleLine1,
  titleLine2,
  topText,
  bottomText,
  brandText = 'Viral Shop',
  accentColor = '#FF9457',
  width = 1280,
  height = 720,
  overlayOpacity = 0.54,
  stripSizeSuffix = true,
} = {}) {
  await Promise.all([
    ensureGoogleFont(DISPLAY_FONT, '700'),
    ensureGoogleFont(BODY_FONT, '400;500;600'),
  ]);

  // Max 4 products; if 4+, pick 4 at random
  const activeProducts = pickRandomProducts(products, 4);
  const buffers = await Promise.all(
    activeProducts.map((p) => resolveImageUrl(p.image_url, stripSizeSuffix))
  );
  const images = await Promise.all(buffers.map((buf) => loadImage(buf)));

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // White base
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // 1. Render grid cells with white-background contain-normalized product images
  const cells = computeLayout(images.length, width, height);
  for (let i = 0; i < cells.length; i++) {
    drawContainedCell(ctx, images[i], cells[i]);
  }

  // 2. Canva-style dark shade on top of all images
  ctx.fillStyle = `rgba(0, 0, 0, ${overlayOpacity})`;
  ctx.fillRect(0, 0, width, height);

  // 3. Per-product curved orange arrows & tilted white labels
  for (let i = 0; i < cells.length; i++) {
    if (activeProducts[i]?.name) {
      drawCellCallout(ctx, cells[i], activeProducts[i].name, accentColor, BODY_FONT);
    }
  }

  // 4. Corner decorative orange starbursts
  drawStarburst(ctx, 72, 86, 26, 9, 10, accentColor);
  drawStarburst(ctx, width - 92, height - 84, 30, 10, 10, accentColor);

  // 5. Centerpiece: Top orange arc + 2-line playful white title + Bottom orange arc
  const arranged = arrangeTitle(title, { topText, titleLine1, titleLine2, bottomText });
  const cx = width / 2;

  drawCurvedText(ctx, arranged.topText, cx, 505, 355, 'up', {
    font: `500 38px "${BODY_FONT}", sans-serif`,
    color: accentColor,
    letterSpacing: 4.5,
  });

  ctx.save();
  ctx.font = `700 98px "${DISPLAY_FONT}", sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (arranged.line2) {
    const maxLineW = 560;
    const widest = Math.max(
      ctx.measureText(arranged.line1).width,
      ctx.measureText(arranged.line2).width
    );
    if (widest > maxLineW) {
      const scaled = Math.max(52, Math.floor(98 * (maxLineW / widest)));
      ctx.font = `700 ${scaled}px "${DISPLAY_FONT}", sans-serif`;
    }
    ctx.fillText(arranged.line1, cx, 298);
    ctx.fillText(arranged.line2, cx, 404);
  } else {
    ctx.fillText(arranged.line1, cx, 352);
  }
  ctx.restore();

  drawCurvedText(ctx, arranged.bottomText, cx, 195, 335, 'down', {
    font: `500 28px "${BODY_FONT}", sans-serif`,
    color: accentColor,
    letterSpacing: 3.5,
  });

  // 6. Bottom-center white brand pill with orange border
  if (brandText) {
    ctx.save();
    ctx.font = `500 21px "${BODY_FONT}", sans-serif`;
    const textW = ctx.measureText(brandText).width;
    const pillW = Math.max(176, textW + 48);
    const pillH = 39;
    const px = cx - pillW / 2;
    const py = height - 110;
    const radius = pillH / 2;

    ctx.beginPath();
    ctx.roundRect(px, py, pillW, pillH, radius);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 2;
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
