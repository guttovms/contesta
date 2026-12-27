import { chromium } from 'playwright';
import { byDate } from '../core/evidence.ts';
import type { OrderFile } from '../db/schema.ts';

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const conversationHtml = ({ order, messages }: OrderFile) => `<!doctype html>
<meta charset="utf-8">
<style>body { font: 14px sans-serif } h1, p { overflow-wrap: anywhere } p { white-space: pre-wrap } h2 { font-size: 14px; margin-bottom: 0 }</style>
<h1>Messages about order ${escape(order.id)}</h1>
${byDate(messages, (m) => m.date).map((m) => `<h2>${m.date}, ${m.from}</h2>\n<p>${escape(m.text)}</p>`).join('\n')}`;

export async function conversationPdf(file: OrderFile): Promise<Buffer> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ javaScriptEnabled: false, offline: true });
    await page.setContent(conversationHtml(file));
    return await page.pdf({ format: 'Letter', margin: { top: '1in', bottom: '1in', left: '1in', right: '1in' } });
  } finally {
    await browser.close();
  }
}
