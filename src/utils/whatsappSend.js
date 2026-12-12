/**
 * Send a PDF on WhatsApp by reference instead of inline.
 *
 * 1. POST /whatsapp/media      → the server saves the file to disk, returns a mediaId
 * 2. POST /whatsapp/send-media → { to, mediaId } — the send queue holds only the path
 *
 * The old way (base64 `data` in the send request) made the server decode every
 * PDF into a Buffer and keep it in RAM until the bulk queue reached it, about
 * 30 s per message, so a whole school's "Send All" could pin hundreds of MB.
 *
 * Kept free of imports on purpose: the HTTP client is passed in, so this runs
 * under `node --test` without Vite (see whatsappSend.test.js).
 */

/** Characters that would be stripped or rejected in an uploaded file name. */
const UNSAFE_NAME = /[\\/:*?"<>|]+/g;

/** "DB/2026/042" → "DB-2026-042.pdf"; always ends in .pdf (the server checks the extension). */
export function pdfFileName(name) {
  const base = String(name || "").replace(UNSAFE_NAME, "-").trim() || "document";
  return /\.pdf$/i.test(base) ? base : `${base}.pdf`;
}

/**
 * @param {{ post: Function }} client  axios-like client (apiClient in the app)
 * @param {{ to: string, pdf: Blob, filename?: string, caption?: string, bulk?: boolean }} msg
 */
export async function sendPdfOnWhatsApp(client, { to, pdf, filename, caption, bulk = false }) {
  if (!to) throw new Error("This student has no phone number");
  if (!(pdf instanceof Blob)) throw new Error("PDF was not generated");

  const form = new FormData();
  form.append("file", pdf, pdfFileName(filename));
  const { data } = await client.post("/whatsapp/media", form, {
    // Let the browser set multipart/form-data with its own boundary.
    headers: { "Content-Type": undefined },
    timeout: 120_000,
  });

  const mediaId = data?.data?.mediaId;
  if (!mediaId) throw new Error("PDF upload failed — no mediaId returned");

  const body = { to, mediaId, bulk: Boolean(bulk) };
  if (caption) body.caption = caption;
  return client.post("/whatsapp/send-media", body);
}
