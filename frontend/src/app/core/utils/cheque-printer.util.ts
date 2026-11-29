import { NumberToWordsConverter } from './number-to-words.util';

export interface PrintableChequeData {
  chequeNumber: string;
  bankAccountName?: string;
  payeeName: string;
  amount: number;
  dateStr?: string;
  isAcPayeeOnly?: boolean;
  currency?: string;
  subUnit?: string;
}

export class ChequePrinter {
  /**
   * Generates a 210mm x 90mm standard cheque print view and invokes window.print()
   */
  static printCheque(data: PrintableChequeData): void {
    const printWindow = window.open('', '_blank', 'width=850,height=450');
    if (!printWindow) {
      alert('Pop-up blocked. Please allow pop-ups for this site to print cheques.');
      return;
    }

    const dateObj = data.dateStr ? new Date(data.dateStr) : new Date();
    const dd = dateObj.getDate().toString().padStart(2, '0');
    const mm = (dateObj.getMonth() + 1).toString().padStart(2, '0');
    const yyyy = dateObj.getFullYear().toString();
    const formattedDate = `${dd}   ${mm}   ${yyyy}`;

    const formattedAmount = data.amount.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });

    const amountWords = NumberToWordsConverter.amountToWordsCheque(
      data.amount,
      data.currency || 'Saudi Riyals',
      data.subUnit || 'Halalas'
    );

    const isAcPayee = data.isAcPayeeOnly !== false;

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Cheque_${data.chequeNumber}</title>
        <style>
          @page {
            size: 210mm 90mm;
            margin: 0;
          }
          body {
            margin: 0;
            padding: 0;
            width: 210mm;
            height: 90mm;
            position: relative;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            color: #000000;
            background: #ffffff;
            box-sizing: border-box;
            overflow: hidden;
          }
          .ac-payee-stamp {
            position: absolute;
            left: 20mm;
            top: 8mm;
            border: 1.5px solid #000;
            padding: 2px 6px;
            font-size: 10px;
            font-weight: 800;
            letter-spacing: 0.5px;
          }
          .date-box {
            position: absolute;
            right: 18mm;
            top: 10mm;
            font-size: 14px;
            font-weight: 800;
            letter-spacing: 3px;
            font-family: monospace;
          }
          .payee-line {
            position: absolute;
            left: 36mm;
            top: 28mm;
            font-size: 15px;
            font-weight: 800;
          }
          .amount-words-line {
            position: absolute;
            left: 36mm;
            top: 42mm;
            width: 110mm;
            font-size: 12px;
            font-weight: 800;
            line-height: 1.4;
          }
          .amount-numbers-box {
            position: absolute;
            right: 18mm;
            top: 42mm;
            font-size: 15px;
            font-weight: 800;
            font-family: monospace;
          }
          .cheque-footer {
            position: absolute;
            left: 36mm;
            bottom: 8mm;
            font-size: 9px;
            color: #4b5563;
          }
        </style>
      </head>
      <body>
        ${isAcPayee ? '<div class="ac-payee-stamp">A/C PAYEE ONLY</div>' : ''}
        <div class="date-box">${formattedDate}</div>
        <div class="payee-line">${data.payeeName || 'Beneficiary'}</div>
        <div class="amount-words-line">${amountWords}</div>
        <div class="amount-numbers-box">** ${formattedAmount} **</div>
        <div class="cheque-footer">
          Cheque #${data.chequeNumber} | ${data.bankAccountName || 'Bank Account'}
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
