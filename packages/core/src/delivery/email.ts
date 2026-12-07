import { marked } from "marked";
import { env } from "../config";

export class EmailNotConfiguredError extends Error {
  override name = "EmailNotConfiguredError";
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(address: string): boolean {
  return EMAIL.test(address);
}

/** Send a Markdown message as an HTML email (with a plain-text part) through Resend's HTTP API. */
export async function sendEmail(to: string, subject: string, markdown: string): Promise<void> {
  const { RESEND_API_KEY, EMAIL_FROM } = env();
  if (!RESEND_API_KEY) throw new EmailNotConfiguredError("Email is not set up (RESEND_API_KEY missing).");

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, text: markdown, html: renderHtml(subject, markdown) }),
  });
  if (!response.ok) throw new Error(`Email failed (${response.status}): ${await response.text()}`);
}

function renderHtml(title: string, markdown: string): string {
  const body = marked.parse(markdown, { async: false });
  return `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#111;max-width:680px">
<h2 style="font-size:16px;margin:0 0 12px">${escapeHtml(title)}</h2>
<style>table{border-collapse:collapse}th,td{border-bottom:1px solid #e5e5e5;padding:4px 10px;text-align:left}th{background:#f5f5f5}</style>
${body}
<p style="color:#888;font-size:12px;margin-top:24px">Sent by BubbleGum Analyst</p></div>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
}
