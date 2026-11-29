import { SupplierQuotation, formatSupplierCode } from '../../../core/services/procurement-quotations.service';

export function statusClasses(status: string): string {
  switch ((status || '').toUpperCase()) {
    case 'ACCEPTED':
    case 'APPROVED':
      return 'status-pill pill-green';
    case 'SUBMITTED':
      return 'status-pill pill-blue';
    case 'REJECTED':
      return 'status-pill pill-red';
    default:
      return 'status-pill pill-amber';
  }
}

export function toNum(v: string | number | null | undefined): number {
  const n = typeof v === 'number' ? v : parseFloat(v ?? '');
  return Number.isFinite(n) ? n : 0;
}

export function isExpired(q: SupplierQuotation, now: number): boolean {
  return !!q.validUntil && new Date(q.validUntil).getTime() < now;
}

function esc(s: string | number | null | undefined): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function ymd(iso: string | null | undefined): string {
  return iso ? iso.substring(0, 10) : '-';
}

function openPrintWindow(title: string, body: string): void {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return;
  w.document.write(`<!doctype html><html><head><title>${esc(title)}</title><style>
    body{font-family:Arial,sans-serif;padding:24px;color:#0f172a}
    h1{font-size:20px;margin:0 0 4px} .sub{color:#64748b;font-size:12px;margin-bottom:16px}
    table{width:100%;border-collapse:collapse;font-size:12px;margin-top:12px}
    th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left} th{background:#f1f5f9}
    .r{text-align:right} .grid{display:flex;gap:24px;font-size:12px} .grid div{flex:1}
    .tot{margin-top:12px;width:300px;margin-left:auto;font-size:13px} .tot td{border:none}
  </style></head><body>${body}<script>window.onload=function(){window.print();}</script></body></html>`);
  w.document.close();
  w.focus();
}

export function printQuotation(q: SupplierQuotation, currency = 'SAR'): void {
  const rows = q.items
    .map(
      (it, i) => `<tr><td>${i + 1}</td><td>${esc(it.description)}</td><td class="r">${esc(it.quantity)}</td>
      <td class="r">${toNum(it.unitPrice).toFixed(2)}</td><td class="r">${toNum(it.vatRate)}%</td>
      <td class="r">${toNum(it.totalAmount).toFixed(2)}</td></tr>`,
    )
    .join('');
  openPrintWindow(
    q.quotationNumber,
    `<h1>Supplier Quotation (RFQ) ${esc(q.quotationNumber)}</h1>
     <div class="sub">Status: ${esc(q.status)}</div>
     <div style="display:flex;flex-wrap:wrap;gap:1rem">
       <div><b>Supplier:</b> ${esc(q.supplierName)}<br/><b>Code:</b> ${esc(formatSupplierCode(q.supplierId))}<br/>
       <b>Supplier Ref:</b> ${esc(q.supplierRefNo || '-')}</div>
       <div><b>Issue Date:</b> ${ymd(q.issueDate)}<br/><b>Valid Until:</b> ${ymd(q.validUntil)}<br/><b>Currency:</b> ${currency}</div>
     </div>
     <table><thead><tr><th>#</th><th>Description</th><th class="r">Qty</th><th class="r">Unit Price</th><th class="r">VAT</th><th class="r">Total</th></tr></thead>
     <tbody>${rows || '<tr><td colspan="6">No item breakdown</td></tr>'}</tbody></table>
     <table class="tot">
       <tr><td>Subtotal</td><td class="r">${currency} ${toNum(q.subtotalAmount).toFixed(2)}</td></tr>
       <tr><td>VAT</td><td class="r">${currency} ${toNum(q.totalVatAmount).toFixed(2)}</td></tr>
       <tr><td><b>Total</b></td><td class="r"><b>${currency} ${toNum(q.totalAmount).toFixed(2)}</b></td></tr>
     </table>
     <p style="font-size:12px"><b>Remarks:</b> ${esc(q.remarks || '-')}</p>`,
  );
}

export function printRfqRegister(quotations: SupplierQuotation[], title: string, currency = 'SAR'): void {
  const total = quotations.reduce((a, q) => a + toNum(q.totalAmount), 0);
  const rows = quotations
    .map(
      (q, i) => `<tr><td>${i + 1}</td><td>${esc(q.quotationNumber)}</td><td>${esc(q.supplierName)}</td>
      <td>${esc(q.supplierRefNo || '-')}</td><td>${ymd(q.issueDate)}</td><td>${ymd(q.validUntil)}</td>
      <td class="r">${q.items.length}</td><td class="r">${toNum(q.totalAmount).toFixed(2)}</td><td>${esc(q.status)}</td></tr>`,
    )
    .join('');
  openPrintWindow(
    title,
    `<h1>${esc(title)}</h1><div class="sub">${quotations.length} records</div>
     <table><thead><tr><th>#</th><th>RFQ #</th><th>Supplier</th><th>Ref</th><th>Issue</th><th>Valid Until</th>
     <th class="r">Items</th><th class="r">Total (${currency})</th><th>Status</th></tr></thead><tbody>${rows}</tbody>
     <tfoot><tr><th colspan="7" class="r">Grand Total</th><th class="r">${total.toFixed(2)}</th><th></th></tr></tfoot></table>`,
  );
}
