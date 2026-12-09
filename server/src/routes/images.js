import { resolveImageUrl } from '../services/imageFetch.js';
import { normalizeProductImage } from '../render/imageUtils.js';
import { renderFeaturedCollage } from '../render/featuredCollage.js';
import { renderScrapbookCollage } from '../render/scrapbookCollage.js';

function parseProducts(body) {
  const rawList = Array.isArray(body.products) ? body.products : Array.isArray(body.images) ? body.images : [];
  return rawList
    .map((item) => {
      if (typeof item === 'string') return { image_url: item, name: '' };
      if (!item || typeof item !== 'object') return null;
      const image_url = item.image_url || item.url || item.thumbnail || item.src;
      if (!image_url) return null;
      return {
        image_url,
        name: item.name || item.title || item.label || '',
      };
    })
    .filter(Boolean);
}

export default async function imagesRoutes(app) {
  // POST /api/images/normalize
  app.post('/normalize', { preHandler: app.requireApiKey }, async (req, reply) => {
    const {
      image_url,
      canvas_size = 1000,
      canvas_width,
      canvas_height,
      background_color = '#FFFFFF',
      max_content_ratio = 0.98,
      strip_size_suffix = true,
      fit = 'contain',
    } = req.body || {};

    if (!image_url) {
      return reply.code(400).send({ error: 'image_url is required' });
    }

    try {
      const sourceBuffer = await resolveImageUrl(image_url, strip_size_suffix);
      const output = await normalizeProductImage(sourceBuffer, {
        canvasSize: canvas_size,
        canvasWidth: canvas_width,
        canvasHeight: canvas_height,
        backgroundColor: background_color,
        maxContentRatio: max_content_ratio,
        fit,
      });
      reply.header('Content-Type', 'image/png');
      return reply.send(output);
    } catch (err) {
      req.log.error(err);
      return reply.code(500).send({ error: 'normalize_failed', message: err.message });
    }
  });

  // POST /api/images/featured
  // Supports template: "vlog" (default, max 4) or "scrapbook" (max 6)
  app.post('/featured', { preHandler: app.requireApiKey }, async (req, reply) => {
    const body = req.body || {};
    const products = parseProducts(body);

    if (!products.length) {
      return reply.code(400).send({ error: 'products array with at least one image_url is required' });
    }

    try {
      const output =
        body.template === 'scrapbook'
          ? await renderScrapbookCollage({
              products,
              title: body.title,
              brandText: body.brand_text,
              width: Number(body.width) || 1280,
              height: Number(body.height) || 720,
              stripSizeSuffix: body.strip_size_suffix !== false,
            })
          : await renderFeaturedCollage({
              products,
              title: body.title,
              titleLine1: body.title_line_1,
              titleLine2: body.title_line_2,
              topText: body.top_text,
              bottomText: body.bottom_text,
              brandText: body.brand_text,
              accentColor: body.accent_color,
              width: Number(body.width) || 1280,
              height: Number(body.height) || 720,
              overlayOpacity: body.overlay_opacity !== undefined ? Number(body.overlay_opacity) : 0.54,
              stripSizeSuffix: body.strip_size_suffix !== false,
            });
      reply.header('Content-Type', 'image/png');
      return reply.send(output);
    } catch (err) {
      req.log.error(err);
      return reply.code(500).send({ error: 'featured_render_failed', message: err.message });
    }
  });

  // POST /api/images/scrapbook
  // Renders the Beige Brown Refined Scrapbook Collage (up to 6 images + center writing)
  app.post('/scrapbook', { preHandler: app.requireApiKey }, async (req, reply) => {
    const body = req.body || {};
    const products = parseProducts(body);

    if (!products.length) {
      return reply.code(400).send({ error: 'products array with at least one image_url is required' });
    }

    try {
      const output = await renderScrapbookCollage({
        products,
        title: body.title,
        brandText: body.brand_text,
        width: Number(body.width) || 1280,
        height: Number(body.height) || 720,
        stripSizeSuffix: body.strip_size_suffix !== false,
      });
      reply.header('Content-Type', 'image/png');
      return reply.send(output);
    } catch (err) {
      req.log.error(err);
      return reply.code(500).send({ error: 'scrapbook_render_failed', message: err.message });
    }
  });
}
