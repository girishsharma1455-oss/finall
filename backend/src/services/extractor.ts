import { createRequire } from 'node:module';
import { config } from '../config.js';
import { parseDate } from '../lib/dates.js';
import { parseMoneyToCents } from '../lib/money.js';

export type ExtractedLine = {
  description: string;
  quantity: number;
  unitPriceCents: number;
  amountCents: number;
  taxRate: number | null;
};

export type ExtractedInvoice = {
  invoiceNumber: string | null;
  issueDate: string | null;
  dueDate: string | null;
  currency: string;
  currencyDetected: boolean;
  subtotalCents: number;
  taxCents: number;
  taxRate: number | null;
  totalCents: number;
  poNumber: string | null;
  vendorName: string | null;
  vendorTaxId: string | null;
  vendorEmail: string | null;
  bankName: string | null;
  bankAccount: string | null;
  lines: ExtractedLine[];
  confidence: number;
  warnings: string[];
  extractor: 'heuristic' | 'llm' | 'heuristic+llm';
};

const COMPANY_SUFFIX =
  /\b(LLC|L\.L\.C\.?|Inc\.?|Incorporated|Ltd\.?|Limited|Corp\.?|Corporation|Co\.?|Company|GmbH|Pvt\.?\s*Ltd\.?|LLP|PLC|S\.A\.?|AG|BV|Pty\.?\s*Ltd\.?|Sarl|Srl)\b/i;

const ACRONYMS = new Set(['LLC', 'INC', 'LTD', 'LLP', 'PLC', 'AG', 'BV', 'SA', 'SAS', 'SARL', 'SRL', 'GMBH', 'USA', 'US', 'UK', 'EU', 'PBC', 'PC', 'PA']);

function titleCaseIfShouting(name: string): string {
  if (name !== name.toUpperCase()) return name;
  return name
    .toLowerCase()
    .split(/\s+/)
    .map((w) => (ACRONYMS.has(w.toUpperCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

function cleanValue(v: string): string {
  return v
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s:.\-]+|[\s.;,]+$/g, '')
    .trim();
}

type PreparedLine = { raw: string; trimmed: string; bare: string };

function prepare(text: string): PreparedLine[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((raw) => ({ raw, trimmed: raw.trim(), bare: raw.replace(/\([^)]*\)/g, ' ').trim() }));
}

function findValue(lines: PreparedLine[], patterns: RegExp | RegExp[]): string | null {
  const list = Array.isArray(patterns) ? patterns : [patterns];
  for (const re of list) {
    for (const line of lines) {
      if (!line.trimmed || line.trimmed.length > 140) continue;
      const m = line.trimmed.match(re);
      if (m && m[1] !== undefined) {
        const v = cleanValue(m[1]);
        if (v) return v.slice(0, 80);
      }
    }
  }
  return null;
}

/** Extracts the first money amount following a label on a line. */
function findMoney(lines: PreparedLine[], label: RegExp): number | null {
  for (const line of lines) {
    if (!label.test(line.bare)) continue;
    const rest = line.bare.replace(label, '');
    if (!/\d/.test(rest)) continue;
    const cents = parseMoneyToCents(rest);
    if (cents !== null) return cents;
  }
  return null;
}

function findPercentNear(lines: PreparedLine[], label: RegExp): number | null {
  for (const line of lines) {
    if (!label.test(line.trimmed)) continue;
    const m = line.trimmed.match(/(\d+(?:\.\d+)?)\s*%/);
    if (m) return Number(m[1]);
  }
  return null;
}

const RE = {
  invoiceNumber: [
    /^invoice\s*(?:number|no\.?|num|#)\s*[:#\-]?\s*(.+)$/i,
    /^inv(?:oice)?\s*[:#]\s*([A-Z0-9][A-Z0-9._\-/]*)\s*$/i,
    /^(?:bill|document)\s*(?:number|no\.?|#)\s*[:#\-]?\s*(.+)$/i,
  ],
  issueDate: [
    /^(?:invoice|bill|issue|issued|document)\s*date\s*[:\-]?\s*(.+)$/i,
    /^date\s*[:\-]\s*(.+)$/i,
  ],
  dueDate: [/^(?:due\s*date|payment\s*due(?:\s*date)?|pay\s*by|due)\s*[:\-]?\s*(.+)$/i],
  poNumber: [
    /^(?:p\.?\s*o\.?|purchase\s*order|order)\s*(?:number|no\.?|#|num)?\s*[:\-]?\s*(.+)$/i,
  ],
  vendor: [
    /^(?:vendor|from|seller|supplier|issued\s*by|bill\s*from|remit\s*from)\s*[:\-]\s*(.+)$/i,
  ],
  taxId: [
    /^(?:vendor\s*)?(?:tax\s*id|t\.?i\.?n\.?|ein|vat\s*(?:number|no\.?|id)?|gstin|abn)\s*[:\-]?\s*(.+)$/i,
  ],
  bankName: [/^(?:bank\s*name|remit\s*to\s*bank|bank|beneficiary\s*bank)\s*[:\-]\s*(.+)$/i],
  bankAccount: [
    /^(?:bank\s*account(?:\s*(?:no\.?|number|#))?|account\s*(?:no\.?|number|#)|acct\.?\s*(?:no\.?|#)?|iban|beneficiary\s*account)\s*[:\-]\s*(.+)$/i,
  ],
  subtotal: /^(?:sub[\s\-_]?total|net\s*amount|net\s*total|amount\s*before\s*tax|goods\s*total|taxable\s*amount)\b[^0-9\-]*/i,
  tax: /^(?:tax|vat|gst|hst|sales\s*tax|tax\s*amount)\b[^0-9\-]*/i,
  total: [
    /^(?:total\s*due|amount\s*due|balance\s*due|grand\s*total|invoice\s*total|total\s*amount|amount\s*payable)\b[^0-9\-]*/i,
    /^total\b[^0-9\-]*/i,
  ],
  poLine: [
    /^(?:(?:p\.?o\.?|purchase\s*order|order)(?:\s*(?:number|no\.?|#))?|ref(?:erence)?)\s*[:\-]\s*(.+)$/i,
  ],
};

const STOP_LINE = /^(?:sub[\s\-]?total|total|tax|vat|gst|balance|amount\s*due|total\s*due|payment\s*terms|terms|notes?|remit|bank|please\s+remit|late\s*fee|discount)\b/i;

function detectCurrency(lines: PreparedLine[], text: string): { currency: string; detected: boolean } {
  const explicit = lines
    .map((l) => l.trimmed.match(/^(?:currency|curr)\s*[:\-]?\s*([A-Za-z]{3})\b/i))
    .find(Boolean);
  if (explicit) return { currency: explicit[1].toUpperCase(), detected: true };

  for (const l of lines) {
    if (!RE.total[0].test(l.bare) && !RE.subtotal.test(l.bare) && !RE.tax.test(l.bare)) continue;
    const code = l.bare.match(/\b(USD|EUR|GBP|CAD|AUD|INR|CHF|JPY|SGD|AED)\b/);
    if (code) return { currency: code[1], detected: true };
  }

  if (/[€]/.test(text)) return { currency: 'EUR', detected: true };
  if (/[£]/.test(text)) return { currency: 'GBP', detected: true };
  if (/\$/.test(text)) return { currency: 'USD', detected: true };
  const code = text.match(/\b(USD|EUR|GBP|CAD|AUD|INR|CHF|JPY)\b/);
  if (code) return { currency: code[1], detected: true };
  return { currency: 'USD', detected: false };
}

function findVendorName(lines: PreparedLine[]): string | null {
  const labeled = findValue(lines, RE.vendor);
  if (labeled) return cleanValue(labeled);

  // Header block: lines before the invoice title / "Bill To"
  const header: string[] = [];
  for (const l of lines) {
    if (!l.trimmed) continue;
    if (/^(?:invoice|bill\s*to|ship\s*to|sold\s*to|customer|to)\b/i.test(l.trimmed)) break;
    header.push(l.trimmed);
    if (header.length > 10) break;
  }
  const candidates = header.length ? header : lines.map((l) => l.trimmed).slice(0, 12);
  for (const c of candidates) {
    if (COMPANY_SUFFIX.test(c) && !/^(?:bank|remit|payable|bill\s*to)/i.test(c)) return cleanValue(c);
  }
  // Fall back to the first line that looks like a name (not an address or label)
  const first = candidates.find(
    (c) => c.length >= 3 && c.length <= 80 && !/[@\d]/.test(c) && !/[:#]/.test(c) && !/^(invoice|receipt|tax|page)\b/i.test(c),
  );
  return first ? cleanValue(first) : null;
}

function cleanNumToken(token: string): string | null {
  if (token.endsWith('%')) return null;
  const cleaned = token.replace(/[^0-9.,()\-]/g, '');
  if (!/\d/.test(cleaned)) return null;
  if (!/^\(?-?[\d,]+(?:\.\d+)?\)?$/.test(cleaned)) return null;
  return cleaned;
}

function parseRow(line: string): ExtractedLine | null {
  const tokens = line.trim().split(/\s+/);
  if (tokens.length < 3) return null;
  const nums: string[] = [];
  while (tokens.length > 1 && nums.length < 4) {
    const val = cleanNumToken(tokens[tokens.length - 1]);
    if (val === null) break;
    nums.unshift(val);
    tokens.pop();
  }
  if (nums.length < 2) return null;
  const description = tokens.join(' ').replace(/[.\-\s]+$/, '').trim();
  if (description.length < 2) return null;

  const amountCents = parseMoneyToCents(nums[nums.length - 1]) ?? 0;
  let quantity = 1;
  let unitPriceCents = amountCents;
  if (nums.length === 2) {
    quantity = parseMoneyToCents(nums[0]) !== null ? Number(nums[0].replace(/,/g, '')) : 1;
    unitPriceCents = quantity ? Math.round(amountCents / quantity) : amountCents;
  } else {
    quantity = Number(nums[0].replace(/,/g, '')) || 1;
    unitPriceCents = parseMoneyToCents(nums[1]) ?? Math.round(amountCents / quantity);
  }
  if (!Number.isFinite(quantity) || quantity === 0) quantity = 1;
  if (amountCents === 0 && unitPriceCents === 0) return null;
  return {
    description: description.slice(0, 160),
    quantity,
    unitPriceCents,
    amountCents: amountCents || Math.round(quantity * unitPriceCents),
    taxRate: null,
  };
}

function parseLines(lines: PreparedLine[]): ExtractedLine[] {
  let headerIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trimmed;
    if (t.length > 160) continue;
    const hasDesc = /\bdescription\b/i.test(t) || /\b(service|item|particulars|details)\b/i.test(t);
    const hasQty = /\b(qty|quantity|hours|units)\b/i.test(t);
    const hasPrice = /\b(rate|unit\s*price|price|unit\s*cost|unit)\b/i.test(t);
    const hasAmount = /\b(amount|total|line\s*total)\b/i.test(t);
    if (hasDesc && hasQty && hasPrice && hasAmount) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) return [];

  const out: ExtractedLine[] = [];
  for (let i = headerIdx + 1; i < lines.length && out.length < 100; i++) {
    const t = lines[i].trimmed;
    if (!t) {
      if (out.length > 0) break;
      continue;
    }
    if (STOP_LINE.test(t) || t.length > 200) break;
    // Skip secondary header rows
    if (/^(description|item|qty|quantity|unit\s*price|amount)\b/i.test(t) && !/\d/.test(t)) continue;
    const row = parseRow(t);
    if (row) out.push(row);
  }
  return out;
}

function findEmail(lines: PreparedLine[]): string | null {
  const header = lines.slice(0, 14).map((l) => l.trimmed).join('\n');
  const m = header.match(/[\w.+-]+@[\w-]+\.[\w.-]+/);
  return m ? m[0].toLowerCase() : null;
}

function roundCents(n: number): number {
  return Math.round(n);
}

export function extractInvoiceFromText(rawText: string): ExtractedInvoice {
  const text = rawText.replace(/\u00a0/g, ' ');
  const lines = prepare(text);
  const warnings: string[] = [];

  const invoiceNumber = findValue(lines, RE.invoiceNumber);
  const issueRaw = findValue(lines, RE.issueDate);
  const dueRaw = findValue(lines, RE.dueDate);
  const poRaw = findValue(lines, RE.poNumber) ?? findValue(lines, RE.poLine);
  const poNumber = poRaw ? (poRaw.match(/[A-Za-z0-9][A-Za-z0-9._\-/]*/)?.[0] ?? null) : null;

  const issueDate = parseDate(issueRaw);
  const dueDate = parseDate(dueRaw);
  if (issueRaw && !issueDate) warnings.push(`Could not parse invoice date "${issueRaw}"`);
  if (dueRaw && !dueDate) warnings.push(`Could not parse due date "${dueRaw}"`);

  const { currency, detected: currencyDetected } = detectCurrency(lines, text);

  const parsedLines = parseLines(lines);
  const taxRate = findPercentNear(lines, /^(?:tax|vat|gst|hst|sales\s*tax)\b/i);

  let subtotalCents = findMoney(lines, RE.subtotal);
  let taxCents = findMoney(lines, RE.tax);
  let totalCents = null as number | null;
  for (const label of RE.total) {
    totalCents = findMoney(lines, label);
    if (totalCents !== null) break;
  }

  const lineSum = parsedLines.reduce((a, l) => a + l.amountCents, 0);

  if (subtotalCents === null) {
    if (parsedLines.length) subtotalCents = lineSum;
    else if (totalCents !== null && taxCents !== null) subtotalCents = totalCents - taxCents;
    else subtotalCents = 0;
  }
  if (taxCents === null) {
    if (taxRate !== null && subtotalCents > 0) taxCents = roundCents((subtotalCents * taxRate) / 100);
    else taxCents = 0;
  }
  if (totalCents === null) {
    if (subtotalCents > 0 || taxCents > 0) {
      totalCents = subtotalCents + taxCents;
      warnings.push('Total not stated; computed from subtotal + tax');
    } else {
      totalCents = 0;
    }
  }

  const vendorNameRaw = findVendorName(lines);
  const vendorName = vendorNameRaw ? titleCaseIfShouting(vendorNameRaw) : null;

  const bankAccountRaw = findValue(lines, RE.bankAccount);
  const bankAccount = bankAccountRaw ? bankAccountRaw.replace(/[^A-Za-z0-9\-]/g, '').slice(0, 40) : null;
  const bankName = findValue(lines, RE.bankName);

  if (!invoiceNumber) warnings.push('Invoice number not found');
  if (!issueDate) warnings.push('Invoice date not found');
  if (!vendorName) warnings.push('Vendor name not found');
  if (!totalCents) warnings.push('Invoice total not found');
  if (!parsedLines.length) warnings.push('No line items parsed');

  let confidence = 0.15;
  if (invoiceNumber) confidence += 0.15;
  if (issueDate) confidence += 0.1;
  if (totalCents > 0) confidence += 0.2;
  if (subtotalCents > 0) confidence += 0.1;
  if (parsedLines.length) confidence += 0.1;
  if (vendorName) confidence += 0.1;
  if (taxCents > 0 || taxRate !== null) confidence += 0.05;
  if (poNumber) confidence += 0.05;
  if (dueDate) confidence += 0.05;
  if (currencyDetected) confidence += 0.05;
  confidence = Math.max(0.05, Math.min(0.99, Math.round(confidence * 100) / 100));

  return {
    invoiceNumber: invoiceNumber ? invoiceNumber.replace(/\s+/g, ' ').slice(0, 60) : null,
    issueDate,
    dueDate,
    currency,
    currencyDetected,
    subtotalCents,
    taxCents,
    taxRate,
    totalCents,
    poNumber,
    vendorName,
    vendorTaxId: findValue(lines, RE.taxId),
    vendorEmail: findEmail(lines),
    bankName,
    bankAccount,
    lines: parsedLines,
    confidence,
    warnings,
    extractor: 'heuristic',
  };
}

/** Optional LLM pass. Only called when OPENAI_API_KEY is configured. */
export async function extractInvoiceWithLlm(text: string): Promise<Partial<ExtractedInvoice> | null> {
  if (!config.openaiKey) return null;
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.openaiKey}` },
      body: JSON.stringify({
        model: config.openaiModel,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You extract accounts-payable invoice data. Reply ONLY with JSON: {invoiceNumber, issueDate (YYYY-MM-DD), dueDate, currency, subtotalCents, taxCents, totalCents (integers), poNumber, vendorName, vendorTaxId, bankName, bankAccount, lines:[{description, quantity, unitPriceCents, amountCents}]}. Use null for unknown fields.',
          },
          { role: 'user', content: text.slice(0, 12000) },
        ],
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content;
    if (!content) return null;
    return JSON.parse(content) as Partial<ExtractedInvoice>;
  } catch {
    return null;
  }
}

export async function extractInvoice(text: string): Promise<ExtractedInvoice> {
  const base = extractInvoiceFromText(text);
  const needsHelp = base.confidence < 0.65 || !base.invoiceNumber || !base.totalCents;
  if (!needsHelp || !config.openaiKey) return base;

  const llm = await extractInvoiceWithLlm(text);
  if (!llm) return base;
  return {
    ...base,
    invoiceNumber: base.invoiceNumber ?? (llm.invoiceNumber as string | null) ?? null,
    issueDate: base.issueDate ?? (llm.issueDate as string | null) ?? null,
    dueDate: base.dueDate ?? (llm.dueDate as string | null) ?? null,
    totalCents: base.totalCents || Number(llm.totalCents) || 0,
    subtotalCents: base.subtotalCents || Number(llm.subtotalCents) || 0,
    taxCents: base.taxCents || Number(llm.taxCents) || 0,
    poNumber: base.poNumber ?? (llm.poNumber as string | null) ?? null,
    vendorName: base.vendorName ?? (llm.vendorName as string | null) ?? null,
    lines: base.lines.length ? base.lines : ((llm.lines as ExtractedLine[] | undefined) ?? []),
    confidence: Math.max(base.confidence, 0.72),
    warnings: base.warnings,
    extractor: 'heuristic+llm',
  };
}

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '  ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
}

async function pdfToText(buffer: Buffer): Promise<string> {
  try {
    const require = createRequire(import.meta.url);
    const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (b: Buffer) => Promise<{ text: string }>;
    const out = await pdfParse(buffer);
    return out.text ?? '';
  } catch {
    return '';
  }
}

/** Converts an attachment buffer into plain text for extraction. */
export async function attachmentToText(buffer: Buffer, filename: string, mimeType: string): Promise<string> {
  const lower = (filename || '').toLowerCase();
  const mime = (mimeType || '').toLowerCase();

  if (mime === 'application/pdf' || lower.endsWith('.pdf')) {
    const text = await pdfToText(buffer);
    if (text.trim()) return text;
    return '';
  }

  const asText = buffer.toString('utf8');
  if (mime === 'text/html' || lower.endsWith('.html') || lower.endsWith('.htm')) {
    return htmlToText(asText);
  }
  // Light sanity check: if the payload is mostly binary, don't try to parse it as text
  const sample = asText.slice(0, 4000);
  const printable = sample.replace(/[^\x09\x0a\x0d\x20-\x7e]/g, '').length;
  if (sample.length > 0 && printable / sample.length < 0.75 && !mime.startsWith('text/') && !lower.endsWith('.eml')) {
    return '';
  }
  return asText;
}
