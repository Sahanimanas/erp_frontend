/**
 * Cleans a photo of the school stamp + principal's signature before upload:
 * the paper turns transparent and the empty margin around the ink is cropped,
 * so only the ink prints on receipts and report cards, whatever colour the
 * paper or the light was when the photo was taken.
 *
 * It runs in the browser on a canvas; nothing leaves the device until the
 * cleaned PNG is uploaded. A PNG that already has a transparent background is
 * returned as it is, so a stamp cleaned elsewhere is never touched.
 */

// Colour distance from the paper below which a pixel is paper, above which it is ink.
const PAPER = 38;
const INK = 85;
const MAX_SIDE = 900; // plenty for a stamp printed a few centimetres wide

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read that image"));
    img.src = src;
  });

/** Every pixel on the image's edge, as [r, g, b, a] tuples. */
function borderPixels(px, w, h) {
  const out = [];
  const at = (x, y) => { const i = (y * w + x) * 4; out.push([px[i], px[i + 1], px[i + 2], px[i + 3]]); };
  for (let x = 0; x < w; x++) { at(x, 0); at(x, h - 1); }
  for (let y = 1; y < h - 1; y++) { at(0, y); at(w - 1, y); }
  return out;
}

const median = (values) => { const s = [...values].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

export async function cleanStampImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const frame = ctx.getImageData(0, 0, w, h);
    const px = frame.data;

    const edge = borderPixels(px, w, h);
    // Already has a see-through background: leave it alone.
    if (edge.filter((p) => p[3] < 200).length > edge.length * 0.2) return file;

    // The paper's colour is what most of the edge is.
    const paper = [0, 1, 2].map((c) => median(edge.map((p) => p[c])));
    const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
    const paperLum = lum(paper[0], paper[1], paper[2]);

    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const r = px[i], g = px[i + 1], b = px[i + 2];
        const d = Math.hypot(r - paper[0], g - paper[1], b - paper[2]);
        // Ink is darker than the paper or coloured; a grey at least as light as
        // the paper is paper under brighter light, not ink.
        const greyish = Math.max(r, g, b) - Math.min(r, g, b) < 28;
        const a = (greyish && lum(r, g, b) >= paperLum - 6) || d <= PAPER
          ? 0
          : d >= INK ? 255 : Math.round((255 * (d - PAPER)) / (INK - PAPER));
        px[i + 3] = Math.min(px[i + 3], a);
        if (a > 64) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    // Nothing that looks like ink: upload the photo unchanged rather than an empty image.
    if (maxX < 0) return file;
    ctx.putImageData(frame, 0, 0);

    // Crop to the ink, keeping a small margin.
    const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.03);
    const cx = Math.max(0, minX - pad), cy = Math.max(0, minY - pad);
    const cw = Math.min(w, maxX + pad + 1) - cx, ch = Math.min(h, maxY + pad + 1) - cy;
    const out = document.createElement("canvas");
    out.width = cw;
    out.height = ch;
    out.getContext("2d").drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);

    const blob = await new Promise((resolve) => out.toBlob(resolve, "image/png"));
    if (!blob) return file;
    return new File([blob], "stamp-signature.png", { type: "image/png" });
  } finally {
    URL.revokeObjectURL(url);
  }
}
