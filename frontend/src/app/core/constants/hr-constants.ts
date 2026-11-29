export interface CountryDialCode {
  name: string;
  code: string;
  dialCode: string;
}

export const HR_COUNTRY_CODES: CountryDialCode[] = [
  { name: 'Saudi Arabia', code: 'SA', dialCode: '+966' },
  { name: 'United Arab Emirates', code: 'AE', dialCode: '+971' },
  { name: 'Kuwait', code: 'KW', dialCode: '+965' },
  { name: 'Qatar', code: 'QA', dialCode: '+974' },
  { name: 'Bahrain', code: 'BH', dialCode: '+973' },
  { name: 'Oman', code: 'OM', dialCode: '+968' },
  { name: 'Egypt', code: 'EG', dialCode: '+20' },
  { name: 'Jordan', code: 'JO', dialCode: '+962' },
  { name: 'Lebanon', code: 'LB', dialCode: '+961' },
  { name: 'Bangladesh', code: 'BD', dialCode: '+880' },
  { name: 'India', code: 'IN', dialCode: '+91' },
  { name: 'Pakistan', code: 'PK', dialCode: '+92' },
  { name: 'Philippines', code: 'PH', dialCode: '+63' },
  { name: 'United States / Canada', code: 'US', dialCode: '+1' },
  { name: 'United Kingdom', code: 'GB', dialCode: '+44' },
  { name: 'Germany', code: 'DE', dialCode: '+49' },
  { name: 'France', code: 'FR', dialCode: '+33' },
  { name: 'Turkey', code: 'TR', dialCode: '+90' },
  { name: 'Sudan', code: 'SD', dialCode: '+249' },
  { name: 'Yemen', code: 'YE', dialCode: '+967' }
];

/** Example local mobile numbers (without dial code) used as input placeholders. */
export const PHONE_EXAMPLES: Record<string, string> = {
  SA: '50 123 4567',
  AE: '50 123 4567',
  KW: '5012 3456',
  QA: '3312 3456',
  BH: '3600 1234',
  OM: '9212 3456',
  EG: '100 123 4567',
  BD: '1712 345678',
  IN: '98765 43210',
  PK: '300 1234567',
  PH: '917 123 4567'
};

/** Dial-code entry for a tenant country code, falling back to Saudi Arabia. */
export function dialCodeFor(countryCode: string | null | undefined): CountryDialCode {
  const code = (countryCode || 'SA').toUpperCase();
  return HR_COUNTRY_CODES.find(c => c.code === code) ?? HR_COUNTRY_CODES[0];
}

/** Full international example, e.g. "+880 1712 345678" for Bangladesh. */
export function phoneExampleFor(countryCode: string | null | undefined): string {
  const c = dialCodeFor(countryCode);
  return `${c.dialCode} ${PHONE_EXAMPLES[c.code] ?? 'XXX XXX XXXX'}`;
}

export const HR_NATIONALITIES: string[] = [
  'Saudi Arabian',
  'Emirati',
  'Kuwaiti',
  'Qatari',
  'Bahraini',
  'Omani',
  'Egyptian',
  'Jordanian',
  'Lebanese',
  'Bangladeshi',
  'Indian',
  'Pakistani',
  'Filipino',
  'Sudanese',
  'Yemeni',
  'Turkish',
  'Other'
];

export const HR_DEPARTMENTS: string[] = [
  'Human Resources (HR)',
  'Information Technology (IT)',
  'Finance & Accounting',
  'Sales & Marketing',
  'Operations & Logistics',
  'Customer Support',
  'Legal & Compliance',
  'Administration',
  'Research & Development'
];

export const HR_DESIGNATIONS: string[] = [
  'Software Engineer',
  'Senior Software Engineer',
  'Tech Lead / Architect',
  'HR Manager',
  'HR Officer / Generalist',
  'Chief Accountant',
  'Accountant',
  'Financial Analyst',
  'Sales Executive',
  'Sales Manager',
  'Operations Manager',
  'Marketing Specialist',
  'Customer Support Specialist',
  'Administrative Assistant',
  'General Manager'
];

export const HR_SHIFTS: string[] = [
  'Day Shift (09:00 AM - 05:00 PM)',
  'Morning Shift (08:00 AM - 04:00 PM)',
  'Evening Shift (02:00 PM - 10:00 PM)',
  'Night Shift (10:00 PM - 06:00 AM)',
  'Rotational Shift',
  'Flexible Working Hours (8 Hours/Day)'
];

export const HR_OFF_DAYS: string[] = [
  'Friday & Saturday',
  'Saturday & Sunday',
  'Friday Only',
  'Sunday Only',
  'Rotational Off Days'
];

export const HR_YEARLY_BENEFITS: string[] = [
  'Annual Bonus (1 Month Salary)',
  'Air Ticket Allowance (Annual Return Ticket)',
  'Medical Insurance (Class A - VIP Coverage)',
  '30 Days Paid Annual Vacation',
  'Housing Allowance (25% of Basic)',
  'Transportation Allowance (10% of Basic)',
  'End of Service Benefit (EOSB) as per Saudi Labor Law'
];

export const HR_POPULAR_SKILLS: string[] = [
  'Flutter & Dart',
  'ZATCA E-Invoicing',
  'Financial Accounting',
  'HR & Payroll Management',
  'Saudi Labor Law Compliance',
  'Node.js & TypeScript',
  'PostgreSQL / SQLite',
  'ERP Operations',
  'Project Management',
  'Sales & CRM',
  'Customer Relations'
];

export const HR_DOCUMENT_TYPES: string[] = [
  'National ID / Iqama Copy',
  'Saudi ID',
  'Passport Copy',
  'Driving License',
  'Iqama',
  'Visa',
  'Work Permit',
  'Employment Contract',
  'Educational Certificate',
  'Medical Fitness Certificate',
  'GOSI / Social Insurance Copy',
  'Other Document'
];

export const HR_GENDERS: string[] = ['Male', 'Female'];

export const HR_EMPLOYMENT_TYPES: string[] = [
  'Full-time',
  'Part-time',
  'Contract',
  'Temporary',
  'Intern'
];

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
