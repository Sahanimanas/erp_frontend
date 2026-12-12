/**
 * printPdf.js — open a clean, print-ready view of a record in a new window and
 * trigger the browser's print dialog (where the user can "Save as PDF").
 *
 *   printRecord({
 *     title: "Student Admission",
 *     subtitle: "Roll No 12",
 *     photo: "https://…",            // optional image URL
 *     sections: [
 *       { heading: "Basic", rows: [["Name", "Asha"], ["Gender", "Female"]] },
 *     ],
 *   })
 *
 * Empty / null values are skipped so the printout stays tidy.
 */
function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

/**
 * The current school's name for the printout header. Read from the persisted
 * auth user (populated on login). Callers may override via the `school` option.
 */
export function getSchoolName() {
  try {
    return JSON.parse(localStorage.getItem("erp_auth"))?.user?.schoolName || "";
  } catch {
    return "";
  }
}

/**
 * Full school identity for printed bills/receipts — name, address, phone, email
 * and logo. Read from the persisted auth user (populated on login). Fields that
 * weren't captured at login simply come back empty and are omitted on the bill.
 */
export function getSchool() {
  try {
    const u = JSON.parse(localStorage.getItem("erp_auth"))?.user || {};
    return {
      name: u.schoolName || "",
      address: u.schoolAddress || "",
      phone: u.schoolPhone || "",
      email: u.schoolEmail || "",
      logo: u.schoolLogo || "",
      // Dedicated bill watermark image; falls back to the main logo.
      watermark: u.schoolWatermark || u.schoolLogo || "",
      // UPI payment QR shown on demand bills ("Pay on this QR").
      upiQr: u.schoolUpiQr || "",
      // Stamp + principal's signature printed on fee receipts and report cards.
      stamp: u.schoolStamp || "",
    };
  } catch {
    return { name: "", address: "", phone: "", email: "", logo: "", watermark: "", upiQr: "", stamp: "" };
  }
}

const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;
const amt = (v) => (typeof v === "number" ? inr(v) : esc(v));

// ── Pieces shared by every bill layout (single, WhatsApp PDF, N-per-sheet) ──

/**
 * Letterhead: logo on the left, school name + address centred, phone
 * number(s) on the right — like a printed school receipt. The logo/phone
 * cells keep a fixed width even when empty so the name stays centred.
 * Several numbers ("7549222280, 9162700991") are stacked one per line.
 */
function billHead(school, cors) {
  const phones = String(school.phone || "").split(/[,/]/).map((p) => p.trim()).filter(Boolean);
  return `<div class="head">
      <div class="hlogo">${school.logo ? `<img src="${esc(school.logo)}" alt=""${cors} />` : ""}</div>
      <div class="htext">
        <h1 class="sname">${esc(school.name || "School")}</h1>
        ${school.address ? `<div class="addr">${esc(school.address)}</div>` : ""}
      </div>
      <div class="phone">${phones.length ? `<span class="tel">&#9742;</span> ${phones.map(esc).join(",<br/>")}` : ""}</div>
    </div>`;
}

/**
 * Fee table. Three row shapes are accepted:
 *   - `[description, amount]`  → plain Description | Amount table (receipts);
 *   - `{ name, fee, discount, due, paid }` → itemised ledger with
 *     Sl. | Fee Name | Fee | Discount | Due | Paid and a column-total row,
 *     followed by the payable amount (`total`, labelled `totalLabel`);
 *   - `{ month, detail?, arrear, paid, balance }` → paid-receipt arrear view,
 *     Sl. | Month | Arrear | Paid | Balance, then the amount paid (`total`)
 *     and the balance still left to pay.
 */
function billTable(rows, total, totalLabel) {
  if (rows.length && !Array.isArray(rows[0]) && "arrear" in rows[0]) {
    const sum = (k) => rows.reduce((t, r) => t + (Number(r[k]) || 0), 0);
    const body = rows.map((r, i) => `<tr>
        <td class="sl">${i + 1}</td><td class="d">${esc(r.month)}${r.detail ? `<div class="sub">${esc(r.detail)}</div>` : ""}</td>
        <td class="n">${inr(r.arrear)}</td><td class="n">${inr(r.paid)}</td><td class="n">${inr(r.balance)}</td></tr>`).join("");
    return `<table class="ledger">
        <thead><tr><th class="sl">Sl.</th><th class="d">Month</th><th class="n">Arrear</th><th class="n">Paid</th><th class="n">Balance</th></tr></thead>
        <tbody>
          ${body}
          <tr class="sum"><td class="d" colspan="2">Total</td><td class="n">${inr(sum("arrear"))}</td><td class="n">${inr(sum("paid"))}</td><td class="n">${inr(sum("balance"))}</td></tr>
          <tr class="total"><td class="d" colspan="3">${esc(totalLabel)}</td><td class="a" colspan="2">${amt(total)}</td></tr>
          <tr class="total"><td class="d" colspan="3">Balance Left</td><td class="a" colspan="2">${inr(sum("balance"))}</td></tr>
        </tbody>
      </table>`;
  }
  if (rows.length && !Array.isArray(rows[0])) {
    const sum = (k) => rows.reduce((t, r) => t + (Number(r[k]) || 0), 0);
    const body = rows.map((r, i) => `<tr>
        <td class="sl">${i + 1}</td><td class="d">${esc(r.name)}</td>
        <td class="n">${inr(r.fee)}</td><td class="n">${inr(r.discount)}</td>
        <td class="n">${inr(r.due)}</td><td class="n">${inr(r.paid)}</td></tr>`).join("");
    return `<table class="ledger">
        <thead><tr><th class="sl">Sl.</th><th class="d">Fee Name</th><th class="n">Fee</th><th class="n">Discount</th><th class="n">Due</th><th class="n">Paid</th></tr></thead>
        <tbody>
          ${body}
          <tr class="sum"><td class="d" colspan="2">Total Amount</td><td class="n">${inr(sum("fee"))}</td><td class="n">${inr(sum("discount"))}</td><td class="n">${inr(sum("due"))}</td><td class="n">${inr(sum("paid"))}</td></tr>
          <tr class="total"><td class="d" colspan="4">${esc(totalLabel)}</td><td class="a" colspan="2">${amt(total)}</td></tr>
        </tbody>
      </table>`;
  }
  const body = rows.map(([d, a]) => `<tr><td class="d">${esc(d)}</td><td class="a">${amt(a)}</td></tr>`).join("");
  return `<table>
      <thead><tr><th class="d">Description</th><th class="a">Amount</th></tr></thead>
      <tbody>
        ${body}
        <tr class="total"><td class="d">${esc(totalLabel)}</td><td class="a">${amt(total)}</td></tr>
      </tbody>
    </table>`;
}

// ── Shared single-bill markup ────────────────────────────────────────────────
// The demand-bill / receipt look lives in ONE place so that the on-screen
// download (printBill → browser print) and the WhatsApp PDF (billToPdfBlob →
// html2canvas) are pixel-identical. Both render the exact same HTML + CSS.
const BILL_CSS = `
  * { box-sizing: border-box; }
  .bill { position: relative; width: 460px; margin: 0 auto; background: #fff; border: 2px solid #111827; padding: 14px 16px 18px; overflow: hidden; font-family: -apple-system, Segoe UI, Roboto, Arial, sans-serif; color: #111827; }
  .bill .wm { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; }
  .bill .wm img { width: 68%; max-width: 320px; opacity: 0.16; filter: grayscale(100%); }
  .bill .content { position: relative; z-index: 1; }
  .bill .head { display: grid; grid-template-columns: 86px 1fr 86px; align-items: center; gap: 6px; }
  .bill .hlogo img { width: 58px; height: 58px; object-fit: contain; }
  .bill .htext { text-align: center; min-width: 0; }
  .bill .phone { text-align: right; font-size: 10.5px; font-weight: 600; line-height: 1.35; align-self: start; white-space: nowrap; }
  .bill .phone .tel { font-size: 12px; }
  .bill .sname { text-align: center; font-size: 22px; font-weight: 800; letter-spacing: .5px; margin: 0; text-transform: uppercase; line-height: 1.15; }
  .bill .addr { text-align: center; font-size: 12px; color: #374151; margin-top: 2px; }
  .bill .btype { text-align: center; font-size: 14px; font-weight: 600; color: #374151; margin: 8px 0 10px; }
  .bill .meta { display: flex; border: 1.5px solid #111827; }
  .bill .meta > div { flex: 1; padding: 8px 10px; }
  .bill .meta > div + div { border-left: 1.5px solid #111827; }
  .bill .mrow { display: flex; gap: 8px; font-size: 12.5px; padding: 1.5px 0; }
  .bill .mk { flex: 0 0 78px; font-weight: 700; }
  .bill .mv { flex: 1; }
  .bill table { width: 100%; border-collapse: collapse; border: 1.5px solid #111827; border-top: 0; }
  .bill th { background: #f3f4f6; font-size: 14px; font-weight: 700; padding: 8px 10px; border-bottom: 1.5px solid #111827; }
  .bill th.d, .bill td.d { text-align: left; border-right: 1.5px solid #111827; }
  .bill th.a, .bill td.a { text-align: right; width: 40%; }
  .bill td { padding: 6px 10px; font-size: 13px; }
  .bill tr.total td { border-top: 1.5px solid #111827; font-size: 16px; font-weight: 800; padding: 10px; }
  .bill tr.total td.d { text-align: center; }
  .bill table.ledger th, .bill table.ledger td { border: 1px solid #111827; padding: 4px 5px; font-size: 11.5px; }
  .bill table.ledger th.n, .bill table.ledger td.n { text-align: right; white-space: nowrap; width: 15%; }
  .bill table.ledger th.sl, .bill table.ledger td.sl { text-align: center; width: 7%; }
  .bill table.ledger tr.sum td { font-weight: 700; }
  .bill table.ledger tr.sum td.d { text-align: left; }
  .bill table.ledger tr.total td { font-size: 14px; padding: 7px 5px; }
  .bill table.ledger .sub { font-size: 9.5px; font-weight: 400; color: #4b5563; }
  .bill .note { font-size: 11.5px; color: #374151; border: 1.5px solid #111827; border-top: 0; padding: 6px 10px; }
  .bill .qr { display: flex; align-items: center; gap: 8px; border: 1.5px solid #111827; border-top: 0; padding: 3px 4px; min-height: 128px; }
  .bill .qr img { width: 122px; height: 122px; object-fit: contain; flex: 0 0 122px; }
  .bill .qr .qrText { display: flex; flex-direction: column; justify-content: center; gap: 6px; min-width: 0; }
  .bill .qr .note { border: 0; padding: 0; font-size: 11.5px; line-height: 1.35; }
  .bill .qr .pay { font-size: 13px; font-weight: 700; }
  .bill .thanks { text-align: right; font-size: 16px; font-weight: 700; margin-top: 8px; }
  .bill .signoff { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; margin-top: 6px; }
  .bill .signoff .thanks { text-align: left; margin-top: 0; }
  .bill .sig { width: 150px; text-align: center; }
  .bill .sig img { display: block; max-width: 140px; max-height: 84px; margin: 0 auto -8px; object-fit: contain; mix-blend-mode: multiply; transform: rotate(-4deg); }
  .bill .sig span { display: block; border-top: 1px solid #111827; padding-top: 3px; font-size: 11.5px; font-weight: 700; }
`;

/**
 * The inner markup of a single bill card (without the outer `.bill` wrapper).
 * `cors` adds crossorigin="anonymous" to the images: only the PDF path needs it
 * (html2canvas must read the pixels). A print window must not ask for CORS, or
 * an image from a host that sends no CORS headers (the R2 uploads) fails to load.
 */
function billInner({
  billType = "Demand Bill", billNo = "", date = "", month = "", year = "",
  party = {}, rows = [], total = 0, totalLabel = "Grand Total",
  note = "Kindly pay fee before 10th of the Month.", footer = "Thanks",
}, school, cors = false) {
  const co = cors ? ' crossorigin="anonymous"' : "";
  // Father's name sits directly under the student's, where parents look for it
  // when several siblings' bills come home together. Dropped from the layout
  // when absent (metaCol filters empties), so nothing shifts for a record
  // that has no father on file.
  const left = [
    ["Bill No", billNo],
    ["Name", party.name],
    ["Father Name", party.fatherName],
    ["Class", party.className],
    ["Batch", party.batch],
  ];
  const right = [["Date", date], ["Month", month], ["Year", year], ["ID No", party.idNo]];
  const metaCol = (pairs) =>
    pairs
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([l, v]) => `<div class="mrow"><span class="mk">${esc(l)}</span><span class="mv">${esc(v)}</span></div>`)
      .join("");
  return `
    ${(school.watermark || school.logo) ? `<div class="wm"><img src="${esc(school.watermark || school.logo)}" alt=""${co} /></div>` : ""}
    <div class="content">
      ${billHead(school, co)}
      <div class="btype">${esc(billType)}</div>
      <div class="meta"><div>${metaCol(left)}</div><div>${metaCol(right)}</div></div>
      ${billTable(rows, total, totalLabel)}
      ${school.upiQr
        ? `<div class="qr"><img src="${esc(school.upiQr)}" alt="UPI QR"${co} /><div class="qrText">${note ? `<div class="note">Note : ${esc(note)}</div>` : ""}<span class="pay">Pay on this QR</span></div></div>`
        : note ? `<div class="note">Note : ${esc(note)}</div>` : ""}
      ${/receipt/i.test(billType) && school.stamp
        // A receipt is signed for the money taken; a demand bill only asks for it.
        ? `<div class="signoff">${footer ? `<div class="thanks">${esc(footer)}</div>` : "<span></span>"}<div class="sig"><img src="${esc(school.stamp)}" alt=""${co} /><span>Authorised Signatory</span></div></div>`
        : footer ? `<div class="thanks">${esc(footer)}</div>` : ""}
    </div>`;
}

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:3000/api/v1";

/**
 * Uploaded images live on R2, which sends no CORS headers, so html2canvas
 * cannot read them and they drop out of the WhatsApp PDF. Route them through
 * the API's image pass-through (GET /public/image), which serves them with
 * CORS. Inline data URLs are left alone.
 */
function viaImageProxy(school) {
  const wrap = (u) => (/^https?:\/\//i.test(u || "") ? `${API_BASE}/public/image?u=${encodeURIComponent(u)}` : u);
  return { ...school, logo: wrap(school.logo), watermark: wrap(school.watermark), upiQr: wrap(school.upiQr), stamp: wrap(school.stamp) };
}

/**
 * Render a demand bill / fee receipt to a PDF Blob — ready to upload to
 * `/whatsapp/media` (see utils/whatsappBill.js). Uses the SAME markup as the
 * on-screen download (printBill), so the WhatsApp copy matches what the office
 * prints. Accepts the exact same options as printBill().
 */
export async function billToPdfBlob(opts = {}) {
  const school = viaImageProxy(opts.school || getSchool());
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import("html2canvas"),
    import("jspdf"),
  ]);

  const holder = document.createElement("div");
  holder.style.cssText = "position:fixed;left:-10000px;top:0;width:492px;background:#fff;padding:16px;z-index:-1;";
  holder.innerHTML = `<style>${BILL_CSS}</style><div class="bill">${billInner(opts, school, true)}</div>`;
  document.body.appendChild(holder);

  try {
    // Let remote images (logo watermark / UPI QR) finish loading first, else
    // html2canvas captures an empty box where they should be.
    const imgs = [...holder.querySelectorAll("img")];
    await Promise.all(imgs.map((img) => (img.complete ? Promise.resolve() : new Promise((res) => { img.onload = res; img.onerror = res; }))));

    // scale 1.5 / JPEG 0.85 keeps text and the UPI QR sharp in print while
    // roughly halving the file versus 2 / 0.95.
    const canvas = await html2canvas(holder.querySelector(".bill"), {
      scale: 1.5, backgroundColor: "#ffffff", useCORS: true, logging: false,
    });
    const imgData = canvas.toDataURL("image/jpeg", 0.85);

    const pdf = new jsPDF({ unit: "pt", format: "a4" });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 36;
    let w = pageW - margin * 2;
    let h = (canvas.height / canvas.width) * w;
    const maxH = pageH - margin * 2;
    if (h > maxH) { h = maxH; w = (canvas.width / canvas.height) * h; }
    pdf.addImage(imgData, "JPEG", (pageW - w) / 2, margin, w, h);

    return pdf.output("blob");
  } finally {
    document.body.removeChild(holder);
  }
}

/**
 * printBill — open a print-ready single-party bill (demand bill / fee receipt)
 * in the compact "Demand Bill" layout and trigger the print dialog. The school
 * logo is rendered as a faint centered watermark behind the content.
 *
 *   printBill({
 *     billType: "Demand Bill",                 // or "Fee Receipt"
 *     billNo: "7767",
 *     date: "2026-05-31", month: "June", year: "2026-27",
 *     party: { name: "Riddhi Arya", className: "10TH", batch: "A", idNo: "CC874" },
 *     rows: [["Tuition Fee", 1200], ["Admission Fee", 0]],   // [description, amount]
 *     // …or itemised: [{ name: "Tuition fee (Jul-2026)", fee: 900, discount: 0, due: 900, paid: 0 }]
 *     total: 1200,                              // grand total (number → ₹, or string)
 *     totalLabel: "Grand Total",
 *     note: "Kindly pay fee before 10th of the Month.",
 *     footer: "Thanks",
 *   })
 */
export function printBill({
  billType = "Demand Bill",
  billNo = "",
  date = "",
  month = "",
  year = "",
  party = {},
  rows = [],
  total = 0,
  totalLabel = "Grand Total",
  note = "Kindly pay fee before 10th of the Month.",
  footer = "Thanks",
  school = getSchool(),
} = {}) {
  const win = window.open("", "_blank", "width=720,height=1000");
  if (!win) {
    alert("Please allow pop-ups for this site to save as PDF.");
    return false;
  }

  const inner = billInner({ billType, billNo, date, month, year, party, rows, total, totalLabel, note, footer }, school);

  win.document.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${esc(billType)}${billNo ? ` #${esc(billNo)}` : ""}</title>
<style>
  ${BILL_CSS}
  body { margin: 0; padding: 24px; background: #f3f4f6; }
  /* On paper the bill sits at the TOP-LEFT of the sheet (the office cuts it out
     and files it), not floated in the middle of an A4 page. The on-screen
     preview keeps its centred card look. */
  @page { size: A4 portrait; margin: 10mm; }
  @media print {
    body { background: #fff; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .bill { border-width: 2px; margin: 0; }
  }
</style>
</head>
<body>
  <div class="bill">${inner}</div>
  <script>
    window.onload = function () { setTimeout(function () { window.focus(); window.print(); }, 300); };
  </script>
</body>
</html>`);
  win.document.close();
  return true;
}

/**
 * printBills — print MANY compact demand bills laid out in a grid, `perPage`
 * to a sheet (default 6, like ID cards), with a page break after each sheet.
 * Each entry is the same shape printBill() takes.
 *
 *   printBills({ bills: [{ billType, billNo, date, month, year, party, rows, total, note }, ...], perPage: 6 })
 */
export function printBills({ bills = [], perPage = 6, school = getSchool() } = {}) {
  if (!bills.length) { alert("No bills to print."); return false; }
  const win = window.open("", "_blank", "width=900,height=1100");
  if (!win) { alert("Please allow pop-ups for this site to save as PDF."); return false; }

  // Each bill carries a UPI QR block when one is configured, which is taller —
  // cap at 4 per sheet so the QR always fits (a QR-less sheet keeps its layout).
  if (school.upiQr && perPage > 4) perPage = 4;

  const metaCol = (pairs) =>
    pairs
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([l, v]) => `<div class="mrow"><span class="mk">${esc(l)}</span><span class="mv">${esc(v)}</span></div>`)
      .join("");

  const billCard = (b) => {
    // Father's name sits right under the student's — same order as the single
    // bill layout — so parents can tell siblings' slips apart. metaCol drops it
    // for a record with no father on file.
    const left = [
      ["Bill No", b.billNo],
      ["Name", b.party?.name],
      ["Father Name", b.party?.fatherName],
      ["Class", b.party?.className],
      ["Batch", b.party?.batch],
    ];
    const right = [["Date", b.date], ["Month", b.month], ["Year", b.year], ["ID No", b.party?.idNo]];
    return `<div class="bill">
      ${(school.watermark || school.logo) ? `<div class="wm"><img src="${esc(school.watermark || school.logo)}" alt="" /></div>` : ""}
      <div class="content">
        ${billHead(school, "")}
        <div class="btype">${esc(b.billType || "Demand Bill")}</div>
        <div class="meta"><div>${metaCol(left)}</div><div>${metaCol(right)}</div></div>
        ${billTable(b.rows || [], b.total, b.totalLabel || "Grand Total")}
        ${school.upiQr
          ? `<div class="qr"><img src="${esc(school.upiQr)}" alt="UPI QR" /><div class="qrText">${b.note ? `<div class="note">Note : ${esc(b.note)}</div>` : ""}<span class="pay">Pay on this QR</span></div></div>`
          : b.note ? `<div class="note">Note : ${esc(b.note)}</div>` : ""}
      </div>
    </div>`;
  };

  // Chunk the bills into sheets of `perPage`; each sheet is a grid that breaks.
  const cols = perPage <= 2 ? 1 : 2;
  const pages = [];
  for (let i = 0; i < bills.length; i += perPage) pages.push(bills.slice(i, i + perPage));
  // A single bill must come out the SAME physical size as one card on a full
  // sheet (the office cuts them all to the same slip) — so it keeps the grid
  // and simply sits in the top-left cell instead of being blown up or floated
  // into the middle of the sheet.
  const pagesHtml = pages
    .map((pg) => `<div class="page${bills.length === 1 ? " sparse" : ""}" style="grid-template-columns: repeat(${cols}, 1fr);">${pg.map(billCard).join("")}</div>`)
    .join("");

  win.document.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Demand Bills (${bills.length})</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Segoe UI, Roboto, Arial, sans-serif; color: #111827; margin: 0; padding: 6mm; background: #f3f4f6; }
  /* Fill the printable A4 height (297mm − 2×10mm top/bottom margin ≈ 277mm) and
     center the rows so the top and bottom whitespace is always equal — for both
     4-per-page and 6-per-page layouts — instead of clustering at the top. */
  .page { display: grid; gap: 6mm; height: 276mm; align-content: center; page-break-after: always; }
  .page:last-child { page-break-after: auto; }
  /* One lone bill: top-left of the sheet, card size unchanged. */
  .page.sparse { align-content: start; }
  .page.sparse .bill { align-self: start; }
  .bill { position: relative; background: #fff; border: 1.5px solid #111827; padding: 10px 14px 12px; overflow: hidden; break-inside: avoid; }
  .wm { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; }
  .wm img { width: 70%; max-width: 200px; opacity: 0.15; filter: grayscale(100%); }
  .content { position: relative; z-index: 1; }
  .head { display: grid; grid-template-columns: 60px 1fr 60px; align-items: center; gap: 4px; }
  .hlogo img { width: 38px; height: 38px; object-fit: contain; }
  .htext { text-align: center; min-width: 0; }
  .phone { text-align: right; font-size: 7.5px; font-weight: 600; line-height: 1.3; align-self: start; white-space: nowrap; }
  .sname { text-align: center; font-size: 14px; font-weight: 800; letter-spacing: .3px; margin: 0; text-transform: uppercase; line-height: 1.15; }
  .addr { text-align: center; font-size: 9px; color: #374151; margin-top: 1px; }
  .btype { text-align: center; font-size: 10px; font-weight: 600; color: #374151; margin: 4px 0 6px; }
  .meta { display: flex; border: 1.2px solid #111827; }
  .meta > div { flex: 1; padding: 4px 6px; }
  .meta > div + div { border-left: 1.2px solid #111827; }
  .mrow { display: flex; gap: 5px; font-size: 9.5px; padding: 1px 0; }
  .mk { flex: 0 0 52px; font-weight: 700; }
  .mv { flex: 1; word-break: break-word; }
  table { width: 100%; border-collapse: collapse; border: 1.2px solid #111827; border-top: 0; }
  th { background: #f3f4f6; font-size: 10px; font-weight: 700; padding: 4px 6px; border-bottom: 1.2px solid #111827; }
  th.d, td.d { text-align: left; border-right: 1.2px solid #111827; }
  th.a, td.a { text-align: right; width: 40%; }
  td { padding: 3px 6px; font-size: 9.5px; }
  tr.total td { border-top: 1.2px solid #111827; font-size: 11.5px; font-weight: 800; padding: 5px 6px; }
  tr.total td.d { text-align: center; }
  table.ledger th, table.ledger td { border: 1px solid #111827; padding: 2px 3px; font-size: 8.5px; }
  table.ledger th.n, table.ledger td.n { text-align: right; white-space: nowrap; width: 15%; }
  table.ledger th.sl, table.ledger td.sl { text-align: center; width: 7%; }
  table.ledger tr.sum td { font-weight: 700; }
  table.ledger tr.sum td.d { text-align: left; }
  table.ledger tr.total td { font-size: 10.5px; padding: 4px 3px; }
  table.ledger .sub { font-size: 7.5px; font-weight: 400; color: #4b5563; }
  .note { font-size: 8.5px; color: #374151; border: 1.2px solid #111827; border-top: 0; padding: 3px 6px; }
  .qr { display: flex; align-items: center; gap: 5px; border: 1.2px solid #111827; border-top: 0; padding: 2px 3px; min-height: 82px; }
  .qr img { width: 78px; height: 78px; object-fit: contain; flex: 0 0 78px; }
  .qr .qrText { display: flex; flex-direction: column; justify-content: center; gap: 4px; min-width: 0; }
  .qr .note { border: 0; padding: 0; font-size: 8.5px; line-height: 1.25; }
  .qr .pay { font-size: 9.5px; font-weight: 700; }
  @page { size: A4 portrait; margin: 10mm 6mm; }
  @media print {
    body { background: #fff; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
</head>
<body>
  ${pagesHtml}
  <script>
    window.onload = function () { setTimeout(function () { window.focus(); window.print(); }, 350); };
  </script>
</body>
</html>`);
  win.document.close();
  return true;
}

/**
 * printCurrentPage — print the page exactly as it looks on screen (the user
 * picks "Save as PDF" in the browser dialog). The region to print must carry
 * the `print-area` class; index.css hides everything else while body has the
 * `printing` class. Long content flows across multiple pages automatically.
 */
export function printCurrentPage() {
  document.body.classList.add("printing");
  const cleanup = () => {
    document.body.classList.remove("printing");
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  // Fallback: some browsers skip afterprint when the dialog is cancelled.
  setTimeout(cleanup, 60000);
  window.print();
}

export function printRecord({ title = "Record", subtitle = "", photo = "", sections = [], school = getSchoolName() }) {
  const win = window.open("", "_blank", "width=900,height=1000");
  if (!win) {
    alert("Please allow pop-ups for this site to save as PDF.");
    return false;
  }

  const sectionsHtml = sections
    .map((s) => {
      const rows = (s.rows || []).filter(([, v]) => v !== null && v !== undefined && v !== "");
      if (!rows.length) return "";
      const cells = rows
        .map(([label, value]) => `<tr><td class="l">${esc(label)}</td><td class="v">${esc(value)}</td></tr>`)
        .join("");
      return `<section><h2>${esc(s.heading)}</h2><table>${cells}</table></section>`;
    })
    .join("");

  win.document.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${esc(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Segoe UI, Roboto, Arial, sans-serif; color: #1e293b; margin: 32px; }
  .school { text-align: center; font-size: 20px; font-weight: 800; color: #0f172a; letter-spacing: .3px; margin-bottom: 12px; }
  header { display: flex; align-items: center; gap: 20px; border-bottom: 3px solid #2563eb; padding-bottom: 16px; margin-bottom: 20px; }
  header img { width: 92px; height: 112px; object-fit: cover; border: 1px solid #e2e8f0; border-radius: 8px; }
  header .t { flex: 1; }
  header h1 { font-size: 22px; margin: 0 0 4px; color: #0f172a; }
  header p { margin: 0; color: #64748b; font-size: 13px; }
  section { margin-bottom: 18px; break-inside: avoid; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .5px; color: #2563eb; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin: 0 0 8px; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 5px 8px; font-size: 12.5px; vertical-align: top; border-bottom: 1px solid #f1f5f9; }
  td.l { width: 34%; color: #64748b; font-weight: 600; }
  td.v { color: #0f172a; }
  @media print { body { margin: 12mm; } header { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style>
</head>
<body>
  ${school ? `<div class="school">${esc(school)}</div>` : ""}
  <header>
    ${photo ? `<img src="${esc(photo)}" alt="photo" />` : ""}
    <div class="t">
      <h1>${esc(title)}</h1>
      ${subtitle ? `<p>${esc(subtitle)}</p>` : ""}
    </div>
  </header>
  ${sectionsHtml}
  <script>
    window.onload = function () {
      setTimeout(function () { window.focus(); window.print(); }, 250);
    };
  </script>
</body>
</html>`);
  win.document.close();
  return true;
}

/**
 * printTable — open a print-ready tabular report and trigger the print dialog.
 *
 *   printTable({
 *     title: "Demo Class Fee Structure",
 *     subtitle: "Session 2026-2027 · REGULAR",
 *     columns: ["Name", "Fee Type", "Payment Name", "Fee Amount", "Total Payment"],
 *     rows: [["TUITION FEE", "Monthly", "Apr-2026", "Rs. 600", "X 1 = Rs.600"], ...],
 *     footer: "Total Fee Amount: Rs. 8750",
 *   })
 */
export function printTable({ title = "Report", subtitle = "", columns = [], rows = [], footer = "", school = getSchoolName() }) {
  const win = window.open("", "_blank", "width=1000,height=1000");
  if (!win) {
    alert("Please allow pop-ups for this site to save as PDF.");
    return false;
  }

  const head = columns.map((c) => `<th>${esc(c)}</th>`).join("");
  const body = rows
    .map((r) => `<tr>${r.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`)
    .join("");

  win.document.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${esc(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Segoe UI, Roboto, Arial, sans-serif; color: #1e293b; margin: 28px; }
  .school { text-align: center; font-size: 19px; font-weight: 800; color: #0f172a; letter-spacing: .3px; margin-bottom: 10px; }
  header { border-bottom: 3px solid #4f46e5; padding-bottom: 12px; margin-bottom: 16px; }
  h1 { font-size: 20px; margin: 0 0 4px; color: #0f172a; }
  header p { margin: 0; color: #64748b; font-size: 12.5px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #f1f5f9; text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: .4px; color: #475569; padding: 8px 10px; border: 1px solid #e2e8f0; }
  td { padding: 7px 10px; font-size: 12px; border: 1px solid #eef2f7; color: #334155; }
  tr:nth-child(even) td { background: #fafbfc; }
  .footer { margin-top: 16px; font-size: 15px; font-weight: 800; color: #0f172a; text-align: right; }
  @media print { body { margin: 12mm; } th { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style>
</head>
<body>
  ${school ? `<div class="school">${esc(school)}</div>` : ""}
  <header>
    <h1>${esc(title)}</h1>
    ${subtitle ? `<p>${esc(subtitle)}</p>` : ""}
  </header>
  <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
  ${footer ? `<div class="footer">${esc(footer)}</div>` : ""}
  <script>
    window.onload = function () { setTimeout(function () { window.focus(); window.print(); }, 250); };
  </script>
</body>
</html>`);
  win.document.close();
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// FEE RECEIPT
// ─────────────────────────────────────────────────────────────────────────────

/** Indian-system words for an amount — receipts are signed, so the figure is
 *  spelled out to make tampering with the digits obvious. */
export function amountInWords(n) {
  const num = Math.floor(Math.abs(Number(n) || 0));
  if (num === 0) return "Zero Rupees Only";

  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
    "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  const two = (x) => (x < 20 ? ones[x] : `${tens[Math.floor(x / 10)]}${x % 10 ? ` ${ones[x % 10]}` : ""}`);
  const three = (x) =>
    `${x >= 100 ? `${ones[Math.floor(x / 100)]} Hundred${x % 100 ? " " : ""}` : ""}${x % 100 ? two(x % 100) : ""}`;

  // Indian grouping: crore, lakh, thousand, then the last three digits.
  const parts = [];
  const crore = Math.floor(num / 10000000);
  const lakh = Math.floor((num % 10000000) / 100000);
  const thousand = Math.floor((num % 100000) / 1000);
  const rest = num % 1000;
  if (crore) parts.push(`${three(crore)} Crore`);
  if (lakh) parts.push(`${three(lakh)} Lakh`);
  if (thousand) parts.push(`${three(thousand)} Thousand`);
  if (rest) parts.push(three(rest));

  return `${parts.join(" ").replace(/\s+/g, " ").trim()} Rupees Only`;
}

const RECEIPT_CSS = `
  * { box-sizing: border-box; }
  body { font-family: "Times New Roman", Georgia, serif; color: #000; margin: 0; padding: 14px 18px; font-size: 12.5px; }
  .head { display: flex; align-items: flex-start; gap: 14px; }
  .head img { width: 62px; height: 62px; object-fit: contain; }
  .head .mid { flex: 1; text-align: center; }
  .sname { font-size: 20px; font-weight: 700; letter-spacing: .3px; }
  .sline { font-size: 11px; line-height: 1.45; }
  .phones { font-size: 11px; text-align: right; white-space: nowrap; }
  .title { text-align: center; font-weight: 700; letter-spacing: 1px; margin: 6px 0 10px; }
  .meta { display: flex; justify-content: space-between; gap: 24px; }
  .meta div { line-height: 1.65; }
  .meta b { font-weight: 700; }
  .rule { border-top: 1px dashed #000; margin: 10px 0; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #000; padding: 3px 6px; font-size: 12px; }
  th { font-weight: 700; text-align: center; }
  td.sl { width: 34px; text-align: center; }
  td.r, th.r { text-align: right; }
  tr.tot td { font-weight: 700; }
  .words td { font-weight: 700; }
  .foot { margin-top: 12px; display: flex; justify-content: space-between; align-items: flex-end; }
  .sign { text-align: center; border-top: 1px solid #000; padding-top: 3px; width: 160px; }
  .stampimg { display: block; max-width: 150px; max-height: 90px; margin: 0 auto -8px; object-fit: contain; mix-blend-mode: multiply; transform: rotate(-4deg); }
  @media print { body { padding: 8px 12px; } .noprint { display: none; } @page { margin: 8mm; } }
`;

/**
 * The school's paper fee receipt, reproduced for print.
 *
 * It is NOT a list of this payment's lines — it is the student's whole
 * installment schedule with "Paid" showing what this receipt put against each
 * row, which is what the paper version shows and what parents check against.
 * Feed it the payload from GET /payments/receipts/:receiptNo so the figures
 * come from the same ledger engine as the screen.
 */
export function printFeeReceipt(data = {}) {
  const win = window.open("", "_blank", "width=820,height=1100");
  if (!win) {
    alert("Please allow pop-ups for this site to print the receipt.");
    return false;
  }
  // The school's stamp + signature: from the receipt payload, else the signed-in school.
  const stamp = (data.school || {}).stampSignature || getSchool().stamp;

  const s = data.school || {};
  const st = data.student || {};
  const t = data.totals || { fee: 0, discount: 0, due: 0, paid: 0 };
  const rs = (v) => `Rs. ${Number(v || 0).toLocaleString("en-IN")}`;
  const d = (v) =>
    v ? new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "";
  const dt = (v) =>
    v ? new Date(v).toLocaleString("en-IN", {
      day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    }) : "";

  const rows = (data.items || [])
    .map(
      (r) => `<tr>
        <td class="sl">${r.sl}</td>
        <td>${esc(r.name)}</td>
        <td class="r">${rs(r.fee)}</td>
        <td class="r">${rs(r.discount)}</td>
        <td class="r">${rs(r.due)}</td>
        <td class="r">${rs(r.paid)}</td>
      </tr>`
    )
    .join("");

  win.document.write(`<!doctype html>
<html><head><meta charset="utf-8" /><title>Fee Receipt ${esc(data.receiptNo || "")}</title>
<style>${RECEIPT_CSS}</style></head>
<body>
  <div class="head">
    ${s.logo ? `<img src="${esc(s.logo)}" alt="" />` : "<span style='width:62px'></span>"}
    <div class="mid">
      <div class="sname">${esc(s.name || "")}</div>
      <div class="sline">${esc(s.address || "")}</div>
      ${s.registrationNumber ? `<div class="sline">Reg.no - ${esc(s.registrationNumber)}</div>` : ""}
      ${s.schoolCode ? `<div class="sline">UDISE- ${esc(s.schoolCode)}</div>` : ""}
      ${st.session ? `<div class="sline">Session ${esc(st.session)}</div>` : ""}
    </div>
    <div class="phones">${esc(s.phone || "")}</div>
  </div>

  <div class="title">FEE RECEIPT</div>

  <div class="meta">
    <div>
      <b>Student Detail</b><br/>
      Name : ${esc(st.name || "")}<br/>
      Father's Name : ${esc(st.fatherName || "-")}<br/>
      Class : ${esc([st.className, st.sectionName].filter(Boolean).join(" "))}<br/>
      Session : ${esc(st.session || "-")}
    </div>
    <div>
      Date : ${d(data.paidDate)}<br/>
      Payment Id : ${esc(data.paymentId || "")}<br/>
      Receipt Id : ${esc(data.receiptNo || "")}<br/>
      Reg No : ${esc(st.registrationNo || st.admissionNumber || "-")}<br/>
      Roll No : ${esc(st.rollNumber || "-")}
    </div>
  </div>

  <div class="rule"></div>

  <table>
    <thead>
      <tr>
        <th class="sl">Sl.</th><th>Fee Name</th><th class="r">Fee</th>
        <th class="r">Discount</th><th class="r">Due</th><th class="r">Paid</th>
      </tr>
    </thead>
    <tbody>
      ${rows || `<tr><td colspan="6" style="text-align:center">No fee lines</td></tr>`}
      <tr class="tot">
        <td colspan="2">Total Amount</td>
        <td class="r">${rs(t.fee)}</td>
        <td class="r">${rs(t.discount)}</td>
        <td class="r">${rs(t.due)}</td>
        <td class="r">${rs(t.paid)}</td>
      </tr>
      <tr class="words">
        <td colspan="4">Paid: (${esc(amountInWords(data.receivedAmount))})</td>
        <td class="r">${esc(data.mode || "CASH")}</td>
        <td class="r">${rs(data.receivedAmount)}</td>
      </tr>
      <tr><td colspan="6">Collected By: ${esc(data.collectedByName || data.collectedBy || "-")}</td></tr>
      <tr><td colspan="6">Collect Time: ${dt(data.paidDate)}</td></tr>
    </tbody>
  </table>

  <div class="foot">
    <div>
      <b>Current Dues: ${rs(data.currentDues)}</b>
      &nbsp;&nbsp;&nbsp;&nbsp;
      <b>Received Amount: ${rs(data.receivedAmount)}</b>
    </div>
    <div>
      ${stamp ? `<img class="stampimg" src="${esc(stamp)}" alt="" />` : ""}
      <div class="sign">Signature</div>
    </div>
  </div>

  <script>window.onload = function () { window.print(); };<\/script>
</body></html>`);
  win.document.close();
  return true;
}
