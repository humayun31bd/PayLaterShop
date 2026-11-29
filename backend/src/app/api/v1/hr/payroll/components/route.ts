import { payHandler } from '@/lib/hr/pay-http';
import { PAY_COMPONENT_OPTIONS } from '@/lib/hr/pay-structure';

export const dynamic = 'force-dynamic';

/** Selectable allowance and deduction types for pay scales. */
export const GET = payHandler(() => PAY_COMPONENT_OPTIONS);
