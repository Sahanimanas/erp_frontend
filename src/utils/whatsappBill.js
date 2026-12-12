import apiClient from "../services/axios";
import { billToPdfBlob } from "./printPdf";
import { sendPdfOnWhatsApp } from "./whatsappSend";

/**
 * Render a demand bill / fee receipt (same layout as the printed copy) and send
 * it on WhatsApp as a PDF document. `bulk` queues it on the server's paced bulk
 * lane and returns at once; otherwise it waits for the actual send.
 *
 * @param {object} billOpts  the same options printBill() takes
 * @param {{ to: string, filename?: string, caption?: string, bulk?: boolean }} msg
 */
export async function sendBillOnWhatsApp(billOpts, { to, filename, caption, bulk = false }) {
  if (!to) throw new Error("This student has no phone number");
  const pdf = await billToPdfBlob(billOpts);
  return sendPdfOnWhatsApp(apiClient, { to, pdf, filename, caption, bulk });
}
