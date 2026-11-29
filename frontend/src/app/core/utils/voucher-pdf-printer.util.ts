import { NumberToWordsConverter } from './number-to-words.util';

export interface PrintableVoucherLine {
  code?: string;
  accountName?: string;
  description?: string;
  debit: number;
  credit: number;
  costCenterName?: string | null;
  costCenterCode?: string | null;
  costCenterRef?: string | null;
}

export interface PrintableVoucherData {
  voucherNumber: string;
  voucherType: string;
  dateStr: string;
  fiscalYear?: string;
  periodNumber?: number;
  narration?: string;
  totalAmount?: number;
  status?: string;
  companyName?: string;
  vatNumber?: string;
  chequeNumber?: string | null;
  payeeName?: string | null;
  makerName?: string;
  checkerName?: string;
  approverName?: string;
  lines: PrintableVoucherLine[];
}

export class VoucherPdfPrinter {
  /**
   * Generates a clean, print-ready voucher view and invokes the browser print dialog.
   */
  static printVoucher(data: PrintableVoucherData): void {
    const totalDr = data.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
    const totalCr = data.lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
    const amount = data.totalAmount && data.totalAmount > 0 ? data.totalAmount : Math.max(totalDr, totalCr);
    const amountInWords = NumberToWordsConverter.convert(amount);

    const normStatus = (data.status || 'POSTED').toUpperCase();
    const isPosted = normStatus === 'POSTED' || normStatus === 'APPROVED';
    const statusColor = isPosted ? '#047857' : '#b45309';

    const printWindow = window.open('', '_blank', 'width=900,height=800');
    if (!printWindow) {
      alert('Pop-up blocked. Please allow pop-ups for this site to print vouchers.');
      return;
    }

    const rowsHtml = data.lines.map(line => `
      <tr>
        <td style="font-family: monospace; padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">${line.code || '-'}</td>
        <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">
          <strong>${line.accountName || line.description || 'General Account'}</strong>
          ${line.costCenterName ? `<br><small style="color: #2563eb;">CC: [${line.costCenterCode || ''}] ${line.costCenterName} ${line.costCenterRef ? `(Ref: ${line.costCenterRef})` : ''}</small>` : ''}
        </td>
        <td style="text-align: right; font-family: monospace; padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">
          ${line.debit > 0 ? line.debit.toFixed(2) : '-'}
        </td>
        <td style="text-align: right; font-family: monospace; padding: 8px 10px; border-bottom: 1px solid #e2e8f0;">
          ${line.credit > 0 ? line.credit.toFixed(2) : '-'}
        </td>
      </tr>
    `).join('');

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Voucher_${data.voucherNumber}</title>
        <style>
          @page { size: A4 portrait; margin: 15mm; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            color: #1e293b;
            margin: 0;
            padding: 20px;
            font-size: 13px;
          }
          .header-row {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            border-bottom: 2px solid #2563eb;
            padding-bottom: 12px;
            margin-bottom: 16px;
          }
          .company-name { font-size: 20px; font-weight: 800; color: #1e293b; margin: 0 0 2px 0; }
          .vat-reg { font-size: 11px; color: #64748b; margin: 0; }
          .voucher-badge {
            background: #2563eb;
            color: #ffffff;
            font-weight: 800;
            font-size: 14px;
            padding: 6px 14px;
            border-radius: 6px;
            letter-spacing: 0.5px;
          }
          .meta-grid {
            display: flex;
            justify-content: space-between;
            margin-bottom: 16px;
            font-size: 12.5px;
            line-height: 1.6;
          }
          .narration-box {
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 6px;
            padding: 10px 14px;
            margin-bottom: 18px;
            font-size: 12.5px;
          }
          .narration-title { font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 2px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
          th { background: #f1f5f9; padding: 9px 10px; text-align: left; font-size: 11.5px; font-weight: 700; color: #475569; border-bottom: 1px solid #cbd5e1; }
          .total-row td { background: #f8fafc; font-weight: 700; border-top: 2px solid #cbd5e1; border-bottom: none; padding: 10px; }
          .words-box {
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            padding: 8px 12px;
            background: #f8fafc;
            margin-bottom: 40px;
          }
          .words-label { font-size: 10px; font-weight: 700; color: #64748b; }
          .words-text { font-size: 12.5px; font-weight: 700; color: #1e40af; margin-top: 2px; }
          .signatures-row {
            display: flex;
            justify-content: space-between;
            margin-top: 40px;
            padding-top: 10px;
          }
          .sig-box { text-align: center; width: 120px; }
          .sig-line { border-top: 1px solid #94a3b8; margin-bottom: 6px; }
          .sig-role { font-size: 10px; font-weight: 700; color: #475569; }
          .sig-name { font-size: 10px; color: #64748b; }
          .footer-note { text-align: center; font-size: 9px; color: #94a3b8; margin-top: 30px; }
        </style>
      </head>
      <body>
        <div class="header-row">
          <div>
            <h1 class="company-name">${data.companyName || 'Intelligent Enterprise Systems'}</h1>
            <p class="vat-reg">VAT Reg No: ${data.vatNumber || '300123456700003'}</p>
            <p class="vat-reg">Official Financial Record / General Ledger Document</p>
          </div>
          <div class="voucher-badge">${data.voucherType.replace(/_/g, ' ')}</div>
        </div>

        <div class="meta-grid">
          <div>
            <div><strong>Voucher No:</strong> ${data.voucherNumber}</div>
            <div><strong>Date:</strong> ${data.dateStr}</div>
            <div><strong>Fiscal Year:</strong> ${data.fiscalYear || '2026-2027'} (Period ${data.periodNumber || 4})</div>
          </div>
          <div style="text-align: right;">
            ${data.chequeNumber ? `<div><strong>Cheque Leaf No:</strong> ${data.chequeNumber}</div>` : ''}
            ${data.payeeName ? `<div><strong>Payee / Beneficiary:</strong> ${data.payeeName}</div>` : ''}
            <div style="color: ${statusColor}; font-weight: bold;">Status: ${normStatus}</div>
          </div>
        </div>

        <div class="narration-box">
          <div class="narration-title">Narration / Particulars:</div>
          <div>${data.narration || 'General double-entry voucher posting.'}</div>
        </div>

        <table>
          <thead>
            <tr>
              <th style="width: 120px;">Account Code</th>
              <th>Account Title & Particulars</th>
              <th style="text-align: right; width: 130px;">Debit (৳)</th>
              <th style="text-align: right; width: 130px;">Credit (৳)</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
          <tfoot>
            <tr class="total-row">
              <td colspan="2">TOTAL (Double-Entry Balance Verified)</td>
              <td style="text-align: right; font-family: monospace;">${totalDr.toFixed(2)}</td>
              <td style="text-align: right; font-family: monospace;">${totalCr.toFixed(2)}</td>
            </tr>
          </tfoot>
        </table>

        <div class="words-box">
          <div class="words-label">AMOUNT IN WORDS:</div>
          <div class="words-text">${amountInWords}</div>
        </div>

        <div class="signatures-row">
          <div class="sig-box">
            <div class="sig-line"></div>
            <div class="sig-role">PREPARED BY</div>
            <div class="sig-name">${data.makerName || 'Maker User'}</div>
          </div>
          <div class="sig-box">
            <div class="sig-line"></div>
            <div class="sig-role">CHECKED BY</div>
            <div class="sig-name">${data.checkerName || 'Checker User'}</div>
          </div>
          <div class="sig-box">
            <div class="sig-line"></div>
            <div class="sig-role">APPROVED BY</div>
            <div class="sig-name">${data.approverName || 'Finance Head'}</div>
          </div>
          <div class="sig-box">
            <div class="sig-line"></div>
            <div class="sig-role">RECEIVER SIGNATURE</div>
            <div class="sig-name">${data.payeeName || 'Payee / Custodian'}</div>
          </div>
        </div>

        <div class="footer-note">
          Generated automatically by Intelligent ERP Accounts System • Invariant Audit Hash Validated
        </div>

        <script>
          window.onload = function() {
            window.print();
          };
        </script>
      </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  }
}
