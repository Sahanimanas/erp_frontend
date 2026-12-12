// Run with: npm test   (Node's built-in runner, no extra dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import { sendPdfOnWhatsApp, pdfFileName } from "./whatsappSend.js";

/** axios-like fake that records every call and replies per URL. */
function fakeClient(replies = {}) {
  const calls = [];
  return {
    calls,
    async post(url, body, config) {
      calls.push({ url, body, config });
      const reply = replies[url];
      if (reply instanceof Error) throw reply;
      return { data: reply ?? { data: {} } };
    },
  };
}

const pdf = () => new Blob(["%PDF-1.3 test"], { type: "application/pdf" });
const ok = () => fakeClient({ "/whatsapp/media": { data: { mediaId: "abc-123.pdf" } } });

test("uploads the PDF first, then sends it by mediaId", async () => {
  const client = ok();
  await sendPdfOnWhatsApp(client, {
    to: "919876543210", pdf: pdf(), filename: "DB-1042.pdf", caption: "Demand bill", bulk: true,
  });

  assert.deepEqual(client.calls.map((c) => c.url), ["/whatsapp/media", "/whatsapp/send-media"]);

  const upload = client.calls[0];
  assert.ok(upload.body instanceof FormData);
  const file = upload.body.get("file");
  assert.equal(file.name, "DB-1042.pdf");
  assert.equal(file.type, "application/pdf");
  assert.equal(await file.text(), "%PDF-1.3 test");
  // Content-Type must be left to the browser so the multipart boundary is set.
  assert.ok("Content-Type" in upload.config.headers);
  assert.equal(upload.config.headers["Content-Type"], undefined);

  assert.deepEqual(client.calls[1].body, {
    to: "919876543210", mediaId: "abc-123.pdf", bulk: true, caption: "Demand bill",
  });
});

test("never inlines the PDF as base64 in the send request", async () => {
  const client = ok();
  await sendPdfOnWhatsApp(client, { to: "919876543210", pdf: pdf(), filename: "r.pdf" });
  const send = client.calls[1].body;
  assert.equal(send.data, undefined);
  assert.equal(send.mediaType, undefined); // the server infers it from the upload
  assert.equal(send.bulk, false);
  assert.equal("caption" in send, false);
});

test("does not send when the upload fails", async () => {
  const client = fakeClient({ "/whatsapp/media": new Error("File too large") });
  await assert.rejects(
    sendPdfOnWhatsApp(client, { to: "919876543210", pdf: pdf(), filename: "r.pdf" }),
    /File too large/
  );
  assert.equal(client.calls.length, 1);
});

test("does not send when the upload returns no mediaId", async () => {
  const client = fakeClient({ "/whatsapp/media": { data: {} } });
  await assert.rejects(
    sendPdfOnWhatsApp(client, { to: "919876543210", pdf: pdf(), filename: "r.pdf" }),
    /no mediaId/
  );
  assert.equal(client.calls.length, 1);
});

test("rejects a missing phone number or PDF before any request", async () => {
  const client = ok();
  await assert.rejects(sendPdfOnWhatsApp(client, { to: "", pdf: pdf() }), /no phone number/);
  await assert.rejects(sendPdfOnWhatsApp(client, { to: "919876543210", pdf: "base64..." }), /not generated/);
  assert.equal(client.calls.length, 0);
});

test("file names are safe and always end in .pdf (the server checks the extension)", () => {
  assert.equal(pdfFileName("DB-1042.pdf"), "DB-1042.pdf");
  assert.equal(pdfFileName("RCPT/2026/042"), "RCPT-2026-042.pdf");
  assert.equal(pdfFileName('a:b*c?"d<e>f|g\\h'), "a-b-c-d-e-f-g-h.pdf");
  assert.equal(pdfFileName("Receipt.PDF"), "Receipt.PDF");
  assert.equal(pdfFileName(""), "document.pdf");
  assert.equal(pdfFileName(undefined), "document.pdf");
});
