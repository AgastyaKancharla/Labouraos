/**
 * The receipt's words and the PDF's HTML (7 Dec 2026). Only what the payment record says: amount,
 * date, method, reference ending, the payment's code when the server sends it. No company number or
 * address is printed (none is in the app's data).
 */
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below100(n: number): string {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`;
}

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', rest ? below100(rest) : ''].filter(Boolean).join(' ');
}

/** Indian numbering in words: 49900 paise → "Rupees Four Hundred Ninety-Nine only". */
export function rupeesInWords(paise: number): string {
  const total = Math.round(paise);
  let r = Math.floor(total / 100);
  const p = total % 100;
  if (r === 0 && p === 0) return 'Rupees Zero only';
  const parts: string[] = [];
  const crore = Math.floor(r / 10_000_000);
  r %= 10_000_000;
  const lakh = Math.floor(r / 100_000);
  r %= 100_000;
  const thousand = Math.floor(r / 1000);
  r %= 1000;
  if (crore) parts.push(`${below1000(crore)} Crore`);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (r) parts.push(below1000(r));
  const words = parts.join(' ');
  return `Rupees ${words || 'Zero'}${p ? ` and ${below100(p)} Paise` : ''} only`;
}

/** "₹499.00" from paise. */
export function rupeesExact(paise: number): string {
  const r = Math.floor(paise / 100).toLocaleString('en-IN');
  return `₹${r}.${String(Math.round(paise) % 100).padStart(2, '0')}`;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export interface ReceiptRow {
  label: string;
  value: string;
}

/** A plain A4 receipt for expo-print (all values escaped). */
export function receiptHtml(input: { brand?: string; brandLines?: string[]; title: string; received: string; amount: string; words: string; rows: ReceiptRow[]; notes: string[] }): string {
  const rows = input.rows.map((r) => `<tr><td>${escapeHtml(r.label)}</td><td>${escapeHtml(r.value)}</td></tr>`).join('');
  const notes = input.notes.map((n) => `<p class="note">${escapeHtml(n)}</p>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:Helvetica,Arial,sans-serif;color:#0B1B3F;margin:40px}
.brand{font-size:22px;font-weight:800;color:#032B73}
h1{font-size:18px;margin:24px 0 4px;color:#1C9A6C}
.amount{font-size:32px;font-weight:800;color:#032B73;margin:4px 0}
.words{color:#5A6785;margin-bottom:18px}
table{width:100%;border-collapse:collapse}td{padding:10px 0;border-bottom:1px solid #E2E7F3;vertical-align:top}
td:first-child{color:#5A6785;width:40%}.note{color:#5A6785;font-size:12px;margin:6px 0}
</style></head><body><div class="brand">${escapeHtml(input.brand || 'Laboura Private Limited')}</div>${(input.brandLines ?? []).map((l) => `<div class="note">${escapeHtml(l)}</div>`).join('')}<div>${escapeHtml(input.title)}</div>
<h1>${escapeHtml(input.received)}</h1><div class="amount">${escapeHtml(input.amount)}</div><div class="words">${escapeHtml(input.words)}</div>
<table>${rows}</table>${notes}</body></html>`;
}
