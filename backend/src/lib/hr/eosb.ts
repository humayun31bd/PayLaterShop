/**
 * End of Service Benefit (EOSB / gratuity / compensation) per operating country.
 * The tenant's Operating Country (Settings > Tenant Location & Tax Compliance Standard)
 * selects the rule set. All amounts are estimates for final settlement.
 *
 *  BD  Bangladesh Labour Act 2006 (amended 2013/2018): Sec 2(10) gratuity, 19 death, 20 retrenchment,
 *      22 ill-health discharge, 23 dismissal, 26 termination by employer, 27 resignation, 28 retirement.
 *  SA  Saudi Labor Law Art. 84 (award), 85 (resignation), 87 (full award cases), 80 (forfeiture).
 *  AE  UAE Federal Decree-Law 33/2021 Art. 51 (21/30 days basic per year, cap 2 years' wage).
 *  OM  Oman Labour Law RD 53/2023 (non-Omanis: one month basic per year; Omanis: social insurance).
 *  BH  Bahrain Labour Law 36/2012 Art. 116 (non-Bahrainis: half month first 3 years, one month after).
 *  QA  Qatar Labour Law 14/2004 Art. 54 (minimum 3 weeks basic per year after 1 year).
 *  KW  Kuwait Private Sector Labour Law 6/2010 Art. 51/53 (15/30 days, cap 18 months, resignation scale).
 */
export type CountryCode = 'SA' | 'BD' | 'AE' | 'OM' | 'BH' | 'QA' | 'KW';
export type WageBasis = 'BASIC' | 'FULL_WAGE';

export interface ReasonOption { code: string; label: string }
export interface CountryRules {
  country: CountryCode;
  countryName: string;
  law: string;
  defaultWageBasis: WageBasis;
  /** Nationals are covered by social insurance instead of EOSB (asks "employee is a national"). */
  nationalsExcluded: boolean;
  reasons: ReasonOption[];
  summary: string;
}

const R = (code: string, label: string): ReasonOption => ({ code, label });

export const EOSB_COUNTRIES: Record<CountryCode, CountryRules> = {
  BD: {
    country: 'BD', countryName: 'Bangladesh', law: 'Bangladesh Labour Act 2006 (amended 2013, 2018)',
    defaultWageBasis: 'BASIC', nationalsExcluded: false,
    summary: 'Compensation by separation type (14 / 15 / 30 days\' wages per completed year) or gratuity (30 days per year, 45 days after 10 years), whichever is higher where the Act allows. A part year over 6 months counts as a full year. Day wage = monthly wage / 30.',
    reasons: [
      R('RESIGNATION', 'Resignation (Sec. 27)'),
      R('RETIREMENT', 'Retirement (Sec. 28)'),
      R('TERMINATION', 'Termination by employer, not misconduct (Sec. 26)'),
      R('RETRENCHMENT', 'Retrenchment (Sec. 20)'),
      R('DISCHARGE_ILL_HEALTH', 'Discharge for ill-health (Sec. 22)'),
      R('DEATH', 'Death in service (Sec. 19)'),
      R('DEATH_ON_DUTY', 'Death on duty / work accident (Sec. 19)'),
      R('DISMISSAL_MISCONDUCT', 'Dismissal for misconduct (Sec. 23)'),
      R('DISMISSAL_THEFT_FRAUD', 'Dismissal for theft, fraud or dishonesty (Sec. 23(4)(b))'),
    ],
  },
  SA: {
    country: 'SA', countryName: 'Saudi Arabia', law: 'Saudi Labor Law Art. 84, 85, 87, 80',
    defaultWageBasis: 'FULL_WAGE', nationalsExcluded: false,
    summary: 'Half a month\'s wage per year for the first 5 years and one month per year after (Art. 84), reduced on resignation (Art. 85).',
    reasons: [
      R('TERMINATION', 'Termination by employer (not Art. 80)'),
      R('CONTRACT_END', 'End of fixed-term contract'),
      R('RESIGNATION', 'Resignation by employee (Art. 85)'),
      R('ARTICLE_87', 'Force majeure / marriage / childbirth (Art. 87)'),
      R('ARTICLE_80', 'Dismissal for cause (Art. 80)'),
    ],
  },
  AE: {
    country: 'AE', countryName: 'United Arab Emirates', law: 'UAE Federal Decree-Law 33/2021 Art. 51',
    defaultWageBasis: 'BASIC', nationalsExcluded: true,
    summary: '21 days\' basic wage per year for the first 5 years and 30 days per year after, after at least 1 year of service; total capped at 2 years\' wage. Day wage = basic / 30.',
    reasons: [
      R('TERMINATION', 'Termination by employer'),
      R('CONTRACT_END', 'End of contract'),
      R('RESIGNATION', 'Resignation'),
      R('DISMISSAL', 'Dismissal (Art. 44)'),
    ],
  },
  OM: {
    country: 'OM', countryName: 'Oman', law: 'Oman Labour Law (RD 53/2023)',
    defaultWageBasis: 'BASIC', nationalsExcluded: true,
    summary: 'Non-Omani employees: one month\'s basic wage per year of service after at least 1 year. Omani employees are covered by the Social Protection Fund instead.',
    reasons: [
      R('TERMINATION', 'Termination by employer'),
      R('CONTRACT_END', 'End of contract'),
      R('RESIGNATION', 'Resignation'),
      R('DISMISSAL', 'Dismissal for cause'),
    ],
  },
  BH: {
    country: 'BH', countryName: 'Bahrain', law: 'Bahrain Labour Law 36/2012 Art. 116',
    defaultWageBasis: 'BASIC', nationalsExcluded: true,
    summary: 'Non-Bahraini employees: half a month\'s wage per year for the first 3 years and one month per year after, after at least 1 year. Bahrainis are covered by SIO.',
    reasons: [
      R('TERMINATION', 'Termination by employer'),
      R('CONTRACT_END', 'End of contract'),
      R('RESIGNATION', 'Resignation'),
      R('DISMISSAL', 'Dismissal (Art. 107)'),
    ],
  },
  QA: {
    country: 'QA', countryName: 'Qatar', law: 'Qatar Labour Law 14/2004 Art. 54',
    defaultWageBasis: 'BASIC', nationalsExcluded: false,
    summary: 'At least 3 weeks\' basic wage per year of service after at least 1 year, pro-rated for part years. Day wage = basic / 30.',
    reasons: [
      R('TERMINATION', 'Termination by employer'),
      R('CONTRACT_END', 'End of contract'),
      R('RESIGNATION', 'Resignation'),
      R('DISMISSAL', 'Dismissal (Art. 61)'),
    ],
  },
  KW: {
    country: 'KW', countryName: 'Kuwait', law: 'Kuwait Private Sector Labour Law 6/2010 Art. 51, 53',
    defaultWageBasis: 'FULL_WAGE', nationalsExcluded: true,
    summary: '15 days\' wage per year for the first 5 years and one month per year after, capped at 18 months\' wage; reduced on resignation (Art. 53). Day wage = monthly / 26.',
    reasons: [
      R('TERMINATION', 'Termination by employer'),
      R('CONTRACT_END', 'End of contract'),
      R('RESIGNATION', 'Resignation (Art. 53)'),
      R('DISMISSAL', 'Dismissal for gross misconduct (Art. 41)'),
    ],
  },
};

export const SUPPORTED_COUNTRIES = Object.keys(EOSB_COUNTRIES) as CountryCode[];

/**
 * Approved unpaid leave days between joining and the last working day. These do not count as service.
 * Each leave is clipped to the service window, so leave after the last working day is ignored.
 */
export async function approvedUnpaidLeaveDays(tenantId: string, employeeId: string, from: Date, to: Date): Promise<number> {
  const { rawDb } = await import('@/lib/db');
  const rows = (await rawDb.prepare(`SELECT start_date, end_date, duration_days FROM leave_requests
    WHERE tenant_id = ? AND employee_id = ? AND status = 'APPROVED' AND lower(leave_type) = 'unpaid'
      AND start_date <= ?::timestamptz AND end_date >= ?::timestamptz`)
    .all(tenantId, employeeId, to.toISOString(), from.toISOString())) as Array<{ start_date: unknown; end_date: unknown; duration_days: unknown }>;
  let days = 0;
  // rawDb returns timestamptz as unix seconds (SQLite compat); accept strings and Dates too.
  const ms = (v: unknown) => typeof v === 'number' ? (v > 1e12 ? v : v * 1000) : new Date(v as string).getTime();
  for (const r of rows) {
    const s = ms(r.start_date), e = ms(r.end_date);
    if (isNaN(s) || isNaN(e)) continue;
    const full = Math.round((e - s) / 86400000) + 1;
    const clipped = Math.round((Math.min(e, to.getTime()) - Math.max(s, from.getTime())) / 86400000) + 1;
    if (clipped <= 0) continue;
    // Half-day requests keep their recorded duration; clipped requests are pro-rated by calendar day.
    const recorded = Number(r.duration_days);
    days += clipped >= full && recorded > 0 ? recorded : clipped;
  }
  return Math.floor(days);
}

export function rulesFor(country: string | null | undefined): CountryRules | null {
  const c = String(country || 'SA').toUpperCase() as CountryCode;
  return EOSB_COUNTRIES[c] ?? null;
}

export interface EosbInput {
  country: string;
  joiningDate: Date;
  endDate: Date;
  reason: string;
  basicSalary: number;
  allowances: number;
  wageBasis?: WageBasis;
  unpaidLeaveDays?: number;
  isNational?: boolean;
}

export interface EosbLine { label: string; amount: number }

export interface EosbResult {
  country: CountryCode;
  countryName: string;
  law: string;
  wageBasis: WageBasis;
  yearsOfService: number;
  serviceDays: number;
  countedYears: number;
  wage: number;
  dailyWage: number;
  lines: EosbLine[];
  fullAward: number;
  entitlementFraction: number;
  entitlementRule: string;
  payableAward: number;
  notes: string[];
}

export class EosbError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function calculateEosb(i: EosbInput): EosbResult {
  const rules = rulesFor(i.country);
  if (!rules) throw new EosbError(`End of service rules are not available for operating country "${i.country}". Supported: ${SUPPORTED_COUNTRIES.join(', ')}.`);
  if (isNaN(i.joiningDate.getTime())) throw new EosbError('Employee joining date is not set.');
  if (isNaN(i.endDate.getTime())) throw new EosbError('Enter a valid last working day.');
  if (i.endDate < i.joiningDate) throw new EosbError('Last working day cannot be before the joining date.');
  if (!rules.reasons.some(r => r.code === i.reason)) throw new EosbError(`Choose a valid reason for leaving under ${rules.countryName} law.`);

  const wageBasis = i.wageBasis ?? rules.defaultWageBasis;
  const wage = round2(wageBasis === 'BASIC' ? i.basicSalary : i.basicSalary + i.allowances);
  if (!(wage > 0)) throw new EosbError('Employee salary is not set. Assign a pay scale first.');

  const rawDays = Math.floor((i.endDate.getTime() - i.joiningDate.getTime()) / 86400000) + 1;
  const serviceDays = Math.max(0, rawDays - Math.max(0, Math.floor(i.unpaidLeaveDays ?? 0)));
  const years = serviceDays / 365;

  const base = { country: rules.country, countryName: rules.countryName, law: rules.law, wageBasis, yearsOfService: round2(years), serviceDays, wage };
  const ctx: Ctx = { years, wage, reason: i.reason, isNational: !!i.isNational };
  const r = CALC[rules.country](ctx);
  return {
    ...base,
    countedYears: round2(r.countedYears ?? years),
    dailyWage: round2(r.dailyWage),
    lines: r.lines.map(l => ({ label: l.label, amount: round2(l.amount) })),
    fullAward: round2(r.full),
    entitlementFraction: round2(r.fraction),
    entitlementRule: r.rule,
    payableAward: round2(r.payable ?? r.full * r.fraction),
    notes: r.notes ?? [],
  };
}

/* ------------------------------------------------------------- per country */

interface Ctx { years: number; wage: number; reason: string; isNational: boolean }
interface Calc {
  dailyWage: number; lines: EosbLine[]; full: number; fraction: number; rule: string;
  payable?: number; countedYears?: number; notes?: string[];
}

const none = (dailyWage: number, rule: string, notes: string[] = []): Calc => ({ dailyWage, lines: [], full: 0, fraction: 0, rule, notes });

const CALC: Record<CountryCode, (c: Ctx) => Calc> = {
  /** Bangladesh Labour Act 2006. */
  BD: ({ years, wage, reason }) => {
    const day = wage / 30;
    // Completed years; a part year over 6 months counts as a full year (Sec. 2(10), 14).
    const whole = Math.floor(years);
    const counted = whole + (years - whole > 0.5 ? 1 : 0);
    const gratuityDays = counted >= 10 ? 45 : 30;
    const gratuity = years >= 1 ? counted * gratuityDays * day : 0;
    const gLine = { label: `Gratuity: ${counted} yr x ${gratuityDays} days (Sec. 2(10))`, amount: gratuity };
    const comp = (days: number, label: string) => ({ label: `${label}: ${counted} yr x ${days} days`, amount: counted * days * day });
    const higher = (c: EosbLine, rule: string, notes: string[] = []): Calc => {
      const payable = Math.max(c.amount, gratuity);
      return {
        dailyWage: day, countedYears: counted, lines: [c, gLine], full: payable, fraction: 1, payable,
        rule: `${rule}; higher of compensation and gratuity (${payable === gratuity && gratuity > c.amount ? 'gratuity' : 'compensation'})`, notes,
      };
    };
    switch (reason) {
      case 'RESIGNATION': {
        if (years < 5) return none(day, 'Resignation under 5 years: no compensation (Sec. 27)', ['Notice: 60 days (permanent) / 30 days (temporary) or wages in lieu.']);
        const days = years >= 10 ? 30 : 14;
        const c = comp(days, 'Resignation compensation (Sec. 27)');
        return { dailyWage: day, countedYears: counted, lines: [c], full: c.amount, fraction: 1, rule: `Resignation ${years >= 10 ? '10+ years: 30' : '5-10 years: 14'} days per completed year (Sec. 27)`, notes: ['Any company gratuity scheme is paid in addition if more favourable.'] };
      }
      case 'RETIREMENT': return higher(comp(30, 'Retirement benefit (Sec. 28)'), 'Retirement: 30 days per completed year (Sec. 28)');
      case 'TERMINATION': return higher(comp(30, 'Termination compensation (Sec. 26)'), 'Termination by employer: 30 days per completed year (Sec. 26)', ['Plus 120 days\' notice (permanent, monthly rated) or wages in lieu.']);
      case 'RETRENCHMENT': return higher(comp(30, 'Retrenchment compensation (Sec. 20)'), 'Retrenchment: 30 days per completed year (Sec. 20)', ['Plus one month\'s notice or wages in lieu.']);
      case 'DISCHARGE_ILL_HEALTH': return higher(comp(30, 'Ill-health discharge (Sec. 22)'), 'Discharge for ill-health: 30 days per completed year (Sec. 22)');
      case 'DEATH':
        if (years < 2) return none(day, 'Death with under 2 years of service: no death benefit (Sec. 19)');
        return higher(comp(30, 'Death benefit (Sec. 19)'), 'Death in service: 30 days per completed year (Sec. 19)', ['Paid to the nominee or dependants.']);
      case 'DEATH_ON_DUTY':
        if (years < 2) return none(day, 'Death with under 2 years of service: no death benefit (Sec. 19)', ['Workmen\'s compensation for the accident is payable separately.']);
        return higher(comp(45, 'Death on duty benefit (Sec. 19)'), 'Death on duty: 45 days per completed year (Sec. 19)', ['Paid to the nominee or dependants. Accident compensation is payable separately.']);
      case 'DISMISSAL_MISCONDUCT': {
        if (years < 1) return none(day, 'Dismissal with under 1 year of service: no compensation (Sec. 23)');
        const c = comp(15, 'Dismissal compensation (Sec. 23(2))');
        return { dailyWage: day, countedYears: counted, lines: [c], full: c.amount, fraction: 1, rule: 'Dismissal for misconduct: 15 days per completed year (Sec. 23(2))' };
      }
      case 'DISMISSAL_THEFT_FRAUD': return none(day, 'No compensation: dismissal under Sec. 23(4)(b)');
    }
    return none(day, 'Unknown reason');
  },

  /** Saudi Arabia. */
  SA: ({ years, wage, reason }) => {
    const first = Math.min(years, 5) * (wage / 2);
    const after = Math.max(years - 5, 0) * wage;
    const full = first + after;
    const lines = [
      { label: 'First 5 years: half month per year (Art. 84)', amount: first },
      { label: 'After 5 years: one month per year (Art. 84)', amount: after },
    ];
    let fraction = 1, rule = 'Full award (Art. 84)';
    if (reason === 'ARTICLE_80') { fraction = 0; rule = 'No award: dismissal for cause (Art. 80)'; }
    else if (reason === 'ARTICLE_87') rule = 'Full award (Art. 87)';
    else if (reason === 'RESIGNATION') {
      if (years < 2) { fraction = 0; rule = 'Resignation under 2 years: no award (Art. 85)'; }
      else if (years < 5) { fraction = 1 / 3; rule = 'Resignation 2-5 years: one third (Art. 85)'; }
      else if (years < 10) { fraction = 2 / 3; rule = 'Resignation 5-10 years: two thirds (Art. 85)'; }
      else rule = 'Resignation 10+ years: full award (Art. 85)';
    }
    return { dailyWage: wage / 30, lines, full, fraction, rule };
  },

  /** UAE. */
  AE: ({ years, wage, isNational }) => {
    const day = wage / 30;
    if (isNational) return none(day, 'UAE nationals: pension under GPSSA / social security, not gratuity');
    if (years < 1) return none(day, 'Under 1 year of service: no gratuity (Art. 51)');
    const first = Math.min(years, 5) * 21 * day;
    const after = Math.max(years - 5, 0) * 30 * day;
    const cap = wage * 24;
    const full = Math.min(first + after, cap);
    return {
      dailyWage: day, full, fraction: 1, rule: 'Full gratuity (Art. 51); resignation does not reduce it',
      lines: [
        { label: 'First 5 years: 21 days per year', amount: first },
        { label: 'After 5 years: 30 days per year', amount: after },
        ...(first + after > cap ? [{ label: 'Capped at 2 years\' wage', amount: cap - (first + after) }] : []),
      ],
      notes: ['Unpaid absence days are excluded from service.'],
    };
  },

  /** Oman. */
  OM: ({ years, wage, isNational }) => {
    const day = wage / 30;
    if (isNational) return none(day, 'Omani employees: covered by the Social Protection Fund, no EOSB');
    if (years < 1) return none(day, 'Under 1 year of service: no EOSB');
    const amt = years * wage;
    return { dailyWage: day, full: amt, fraction: 1, rule: 'One month\'s basic wage per year of service', lines: [{ label: 'One month per year', amount: amt }] };
  },

  /** Bahrain. */
  BH: ({ years, wage, isNational }) => {
    const day = wage / 30;
    if (isNational) return none(day, 'Bahraini employees: covered by SIO, no EOSB');
    if (years < 1) return none(day, 'Under 1 year of service: no EOSB (Art. 116)');
    const first = Math.min(years, 3) * (wage / 2);
    const after = Math.max(years - 3, 0) * wage;
    return {
      dailyWage: day, full: first + after, fraction: 1, rule: 'Full award (Art. 116); resignation does not reduce it',
      lines: [
        { label: 'First 3 years: half month per year', amount: first },
        { label: 'After 3 years: one month per year', amount: after },
      ],
      notes: ['Since 2024 the award for expatriates is paid through SIO from the employer\'s monthly contributions.'],
    };
  },

  /** Qatar. */
  QA: ({ years, wage, reason }) => {
    const day = wage / 30;
    if (years < 1) return none(day, 'Under 1 year of service: no gratuity (Art. 54)');
    const amt = years * 21 * day;
    const notes = ['3 weeks is the legal minimum; a more favourable contract rate applies if agreed.'];
    if (reason === 'DISMISSAL') notes.push('Dismissal under Art. 61 does not forfeit gratuity.');
    return { dailyWage: day, full: amt, fraction: 1, rule: 'Minimum 3 weeks\' basic wage per year (Art. 54)', lines: [{ label: '21 days per year', amount: amt }], notes };
  },

  /** Kuwait. */
  KW: ({ years, wage, reason, isNational }) => {
    const day = wage / 26;
    if (isNational) return none(day, 'Kuwaiti employees: covered by PIFSS, no indemnity');
    const first = Math.min(years, 5) * 15 * day;
    const after = Math.max(years - 5, 0) * 30 * day;
    const cap = wage * 18;
    const full = Math.min(first + after, cap);
    const lines = [
      { label: 'First 5 years: 15 days per year', amount: first },
      { label: 'After 5 years: 30 days per year', amount: after },
      ...(first + after > cap ? [{ label: 'Capped at 18 months\' wage', amount: cap - (first + after) }] : []),
    ];
    let fraction = 1, rule = 'Full indemnity (Art. 51)';
    if (reason === 'DISMISSAL') { fraction = 0; rule = 'No indemnity: dismissal for gross misconduct (Art. 41)'; }
    else if (reason === 'RESIGNATION') {
      if (years < 3) { fraction = 0; rule = 'Resignation under 3 years: no indemnity (Art. 53)'; }
      else if (years < 5) { fraction = 0.5; rule = 'Resignation 3-5 years: half (Art. 53)'; }
      else if (years < 10) { fraction = 2 / 3; rule = 'Resignation 5-10 years: two thirds (Art. 53)'; }
      else rule = 'Resignation 10+ years: full (Art. 53)';
    }
    return { dailyWage: day, lines, full, fraction, rule };
  },
};
