export interface VoucherPreviewOptions {
  formula: string;
  typeCode: string;
  seqPadding: number;
  sequence: number;
  date?: Date;
}

export class VoucherNumberHelper {
  /**
   * Client-side preview formatter for live feedback during formula editing
   */
  static formatPreview(options: VoucherPreviewOptions): string {
    const dateObj = options.date || new Date();
    const yearFull = dateObj.getFullYear().toString();
    const yearShort = yearFull.substring(2);
    const monthStr = (dateObj.getMonth() + 1).toString().padStart(2, '0');
    const dayStr = dateObj.getDate().toString().padStart(2, '0');
    const seqStr = options.sequence.toString().padStart(options.seqPadding || 6, '0');
    const typeStr = options.typeCode ? options.typeCode.trim() : 'PV';

    return (options.formula || '{TYPE}-{YYYY}-{MM}-{DD}-{SEQ}')
      .replace('{TYPE}', typeStr)
      .replace('{YYYY}', yearFull)
      .replace('{YY}', yearShort)
      .replace('{MM}', monthStr)
      .replace('{DD}', dayStr)
      .replace('{SEQ}', seqStr);
  }
}
