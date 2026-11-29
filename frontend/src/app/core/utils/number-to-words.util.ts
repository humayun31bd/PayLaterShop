export class NumberToWordsConverter {
  private static readonly units: string[] = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'
  ];

  private static readonly tens: string[] = [
    '', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'
  ];

  /**
   * Converts a numeric amount to English words with currency and subunit.
   * e.g., 250000.50 -> "Two Hundred Fifty Thousand BDT and Fifty Poisha Only"
   */
  static convert(
    amount: number,
    currency: string = 'BDT',
    subUnit: string = 'Poisha'
  ): string {
    if (amount <= 0) return `Zero ${currency} Only`;

    const totalInt = Math.floor(amount);
    const fraction = Math.round((amount - totalInt) * 100);

    let words = this.convertChunk(totalInt);
    if (!words.trim()) {
      words = 'Zero';
    }

    let result = `${words} ${currency}`;
    if (fraction > 0) {
      const fracWords = this.convertChunk(fraction);
      result += ` and ${fracWords} ${subUnit}`;
    }

    return `${result} Only`;
  }

  /**
   * Specifically formatted for cheques (SAR riyals/halalas or BDT/poisha)
   */
  static amountToWordsCheque(
    amount: number,
    currency: string = 'Saudi Riyals',
    subUnit: string = 'Halalas'
  ): string {
    if (amount <= 0) return `Zero ${currency} Only`;

    const mainUnits = Math.floor(amount);
    const subUnits = Math.round((amount - mainUnits) * 100);

    const mainWords = this.convertChunk(mainUnits) || 'Zero';
    let result = `${mainWords} ${currency}`;

    if (subUnits > 0) {
      const subWords = this.convertChunk(subUnits);
      result += ` and ${subWords} ${subUnit}`;
    }

    return `*** ${result} Only ***`;
  }

  private static convertChunk(num: number): string {
    if (num === 0) return '';
    if (num < 20) return this.units[num];
    if (num < 100) {
      const unit = num % 10;
      return this.tens[Math.floor(num / 10)] + (unit > 0 ? `-${this.units[unit]}` : '');
    }
    if (num < 1000) {
      const rem = num % 100;
      return `${this.units[Math.floor(num / 100)]} Hundred${rem > 0 ? ` ${this.convertChunk(rem)}` : ''}`;
    }
    if (num < 1000000) {
      const rem = num % 1000;
      return `${this.convertChunk(Math.floor(num / 1000))} Thousand${rem > 0 ? ` ${this.convertChunk(rem)}` : ''}`;
    }
    if (num < 1000000000) {
      const rem = num % 1000000;
      return `${this.convertChunk(Math.floor(num / 1000000))} Million${rem > 0 ? ` ${this.convertChunk(rem)}` : ''}`;
    }
    const rem = num % 1000000000;
    return `${this.convertChunk(Math.floor(num / 1000000000))} Billion${rem > 0 ? ` ${this.convertChunk(rem)}` : ''}`;
  }
}
