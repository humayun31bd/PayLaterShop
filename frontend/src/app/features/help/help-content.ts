/**
 * Help Center content. One entry per topic, opened at /help/<topic>.
 * Pages link here with <app-help-link topic="..."> so every help file has a stable, shareable URL.
 */
export interface HelpSection { heading: string; body?: string; steps?: string[]; table?: { head: string[]; rows: string[][] } }
export interface HelpTopic {
  id: string;
  group: 'HR' | 'Payroll' | 'Bonus' | 'Loans' | 'Provident Fund' | 'Gratuity' | 'Recruitment' | 'Access';
  title: string;
  /** Page this help describes (the "Open page" button). */
  route: string;
  summary: string;
  sections: HelpSection[];
  related?: string[];
}

export const HELP_TOPICS: HelpTopic[] = [
  // ------------------------------------------------------------------ HR
  {
    id: 'employees', group: 'HR', title: 'Employee Directory', route: '/hr/employees',
    summary: 'The master record of every employee. Payroll, attendance, leave, loans, PF, gratuity, bonus and EOSB all read from it.',
    sections: [
      { heading: 'Add an employee', steps: [
        'Open HR > Employee Directory and click Add Employee.',
        'Personal: first and last name, father / mother name, phone, email, address, National ID (Iqama in Saudi Arabia), passport.',
        'Job: department, designation, branch, line manager, joining date, working hours, off day, shift.',
        'Salary: choose the Pay Grade and Pay Scale. Basic, allowances and deductions come from the scale.',
        'Payment method: BANK, CASH or MOBILE banking.',
        'Save. The employee code (EMP-0001...) is given in joining order.'
      ] },
      { heading: 'Fields that drive other modules', table: { head: ['Field', 'Used by'], rows: [
        ['Joining date', 'Service length for EOSB, gratuity, PF eligibility, bonus minimum service, loan minimum service.'],
        ['Pay scale', 'Payroll, salary statement, payslip, bonus basis, EOSB wage, PF contribution basis.'],
        ['Line manager', 'First approver for leave and loans (LINE_MANAGER step).'],
        ['National / Iqama ID', 'Required for the Saudi WPS file and GOSI.'],
        ['Email', 'Self-Service login and email notifications.'],
        ['Status ACTIVE / INACTIVE / LEFT', 'Only ACTIVE employees are included in payroll, bonus and PF posting. LEFT moves gratuity members to settlement.'],
      ] } },
      { heading: 'Self-Service login', body: 'Every active employee can get a login linked to their record (role EMPLOYEE). They see only My Self-Service: profile, payslips, leave and loan applications. An admin can give more menus in Settings > Manage Users > Menu Access.' },
      { heading: 'Tips', body: 'Search and filter by department, designation or status. Open a row for the full Employee Master Profile with documents, education and experience. Do not delete employees who have payroll history. Set the status to LEFT instead.' },
    ],
    related: ['pay-scale', 'leave', 'eosb', 'menu-access']
  },
  {
    id: 'leave', group: 'HR', title: 'Leave Requests & Approvals', route: '/hr/leaves',
    summary: 'Employees apply for leave, approvers decide level by level, and balances update automatically.',
    sections: [
      { heading: 'Yearly entitlement', table: { head: ['Leave type', 'Entitlement'], rows: [
        ['Casual leave', '10 days a year'],
        ['Sick leave', '14 days a year'],
        ['Unpaid leave', '30 days a year'],
        ['Earned / Annual leave', '1 day for every 18 days present in the year'],
        ['Maternity, Paternity, Hajj / Umrah, Emergency, Marriage, Educational', 'No fixed quota. Granted case by case through approval.'],
        ['Weekly holiday, national holidays, Eid', 'Not leave. Set in the holiday calendar.'],
      ] } },
      { heading: 'Apply for leave', steps: [
        'Employee: open My Self-Service > Leave, or HR: open Leave Requests and click New Request.',
        'Choose the leave type, start and end date and give a reason.',
        'The remaining balance is shown before you submit. Submit.',
        'Status becomes PENDING and the first approver is notified.'
      ] },
      { heading: 'Approval workflow', body: 'Set the levels in Settings > HR > Leave Approval Workflow. Each level is the applicant\'s LINE_MANAGER, a specific EMPLOYEE, a specific USER or any user with a ROLE. Status moves PENDING > MANAGER_APPROVED (some levels done) > APPROVED, or REJECTED at any level. Every decision is kept in the audit trail.' },
      { heading: 'Approve or reject', steps: [
        'Open Leave Requests & Approvals. Requests waiting for you are listed first.',
        'Check the dates and the employee\'s balance.',
        'Approve (moves to the next level, or APPROVED at the last level) or Reject with a comment.',
        'The applicant, earlier approvers and anyone set in the notification settings are informed (in-app and email).'
      ] },
      { heading: 'Effect on payroll', body: 'Approved leave is not deducted: only days marked ABSENT in Daily Attendance are deducted, at Basic / 30 per day. For unpaid leave, mark those days ABSENT in attendance so payroll deducts them.' },
    ],
    related: ['employees', 'overtime', 'payroll']
  },
  {
    id: 'overtime', group: 'HR', title: 'Overtime Register', route: '/hr/overtime',
    summary: 'Record overtime hours, approve them, and payroll pays approved hours automatically.',
    sections: [
      { heading: 'Steps', steps: [
        'Open HR > Overtime Register and click New Overtime.',
        'Choose the employee, the date, the number of hours and the reason.',
        'Save. Status is PENDING.',
        'The approver sets it to APPROVED (or REJECTED).',
        'Run the payroll cycle. Approved hours inside the cycle dates are paid.'
      ] },
      { heading: 'Rate', table: { head: ['Item', 'Rule'], rows: [
        ['Hourly rate', 'Basic / 240 (30 days x 8 hours)'],
        ['Overtime pay', 'Approved hours x hourly rate x 1.5'],
        ['Example', 'Basic 48,000: hourly 200, 10 hours = 10 x 200 x 1.5 = 3,000'],
      ] } },
      { heading: 'Good to know', body: 'Only APPROVED overtime is paid. Overtime is counted by its date, so an entry dated outside the payroll cycle goes to the payroll month that contains it. Changing overtime after the salary is approved does not change that salary.' },
    ],
    related: ['payroll', 'leave']
  },
  {
    id: 'hr-loans', group: 'HR', title: 'Loans & Salary Advances (HR)', route: '/hr/loans',
    summary: 'Simple HR register of loans and salary advances with a monthly installment deducted from salary.',
    sections: [
      { heading: 'Steps', steps: [
        'Open HR > Loans & Salary Advances and click Request Loan / Salary Advance.',
        'Choose the employee, the amount, the monthly installment and the reason.',
        'HR updates the status to APPROVED (or REJECTED).',
        'Each payroll deducts the monthly installment until the remaining amount is zero.'
      ] },
      { heading: 'HR loans or Staff Benefit loans?', table: { head: ['', 'HR Loans & Salary Advances', 'Staff Benefit > Employee Loans'], rows: [
        ['Use for', 'Quick advances, simple fixed installments', 'Policy loans (personal, house, vehicle, PF loan)'],
        ['Policy checks', 'None', 'Amount limits, service, EMI % of basic, PF balance'],
        ['Interest', 'None', 'None, Flat or Reducing (EMI)'],
        ['Approval', 'Status change by HR', 'Multi-level approval path'],
        ['Payroll', 'Installment deducted', 'Due installment deducted, posted as repayment when salary is PAID'],
      ] } },
      { heading: 'Tip', body: 'Use one system per employee for the same advance, otherwise payroll deducts both. For new loans with a policy, prefer Staff Benefit > Apply for Loan.' },
    ],
    related: ['loan-apply', 'loan-policies', 'payroll']
  },
  {
    id: 'eosb', group: 'HR', title: 'End of Service Benefit (EOSB)', route: '/hr/eosb',
    summary: 'Calculates the final settlement benefit for a leaving employee under the labour law of your operating country.',
    sections: [
      { heading: 'Steps', steps: [
        'Open HR > End of Service (EOSB).',
        'Choose the employee. Joining date and wage come from the employee record and pay scale.',
        'Enter the last working day and choose the separation reason.',
        'Review the breakdown line by line, then print it for the settlement file.'
      ] },
      { heading: 'Country rules', table: { head: ['Country', 'Law', 'Main rule'], rows: [
        ['Bangladesh', 'Labour Act 2006 (amended 2013/2018)', 'Gratuity Sec. 2(10), plus compensation by reason: resignation Sec. 27, retirement 28, termination 26, retrenchment 20, ill-health 22, death 19. Dismissal for misconduct Sec. 23.'],
        ['Saudi Arabia', 'Labor Law Art. 84, 85, 87, 80', 'Half month per year for the first 5 years, one month per year after. Resignation: none under 2 years, 1/3 from 2, 2/3 from 5, full from 10 years. Art. 87 cases get the full award. Art. 80 dismissal forfeits it.'],
        ['UAE', 'Decree-Law 33/2021 Art. 51', '21 days basic per year for 5 years, 30 days after, capped at 2 years\' wage.'],
        ['Oman', 'RD 53/2023', 'Non-Omanis: one month basic per year. Omanis: social insurance.'],
        ['Bahrain', 'Law 36/2012 Art. 116', 'Half month per year for the first 3 years, one month after.'],
        ['Qatar', 'Law 14/2004 Art. 54', 'Minimum 3 weeks basic per year after 1 year.'],
        ['Kuwait', 'Law 6/2010 Art. 51/53', '15 days per year for 5 years, 30 days after, capped at 18 months. Resignation scale applies.'],
      ] } },
      { heading: 'Good to know', body: 'The country comes from Settings > Tenant Location & Tax Compliance. Amounts are estimates for the final settlement. Check unusual cases with your legal adviser. The employee must have a joining date and a pay scale, or the calculation stops with a message.' },
    ],
    related: ['employees', 'gratuity-members', 'pay-scale']
  },

  // ------------------------------------------------------------------ LOANS (Staff Benefit)
  {
    id: 'loan-policies', group: 'Loans', title: 'Loan Policies', route: '/benefits/policies',
    summary: 'Each loan type defines who can borrow, how much, the interest and the approval path every application follows.',
    sections: [
      { heading: 'Policy fields', table: { head: ['Field', 'Meaning'], rows: [
        ['Code / Name', 'e.g. SAL_ADV Salary Advance, PERSONAL, HOUSE, VEHICLE, PF_LOAN.'],
        ['Minimum / Maximum amount', 'Allowed amount range.'],
        ['Max x basic salary', 'Cap as a multiple of basic, e.g. 1 x basic for a salary advance.'],
        ['Max installments', 'Longest repayment period in months.'],
        ['Minimum service (months)', 'Months since joining needed to apply.'],
        ['Max EMI % of basic', 'Monthly installment cannot exceed this % of basic salary.'],
        ['Interest method / rate', 'NONE (interest-free), FLAT (principal x rate x months / 12) or REDUCING (standard EMI on the outstanding balance).'],
        ['PF balance %', 'PF loans only: limit as a % of the member\'s available PF balance.'],
        ['Approval path', 'Ordered levels, e.g. LINE_MANAGER > HR > FINANCE. Optional auto-approve below an amount.'],
      ] } },
      { heading: 'Default loan types (edit to your policy)', table: { head: ['Type', 'Interest', 'Notes'], rows: [
        ['Salary Advance', 'None', 'Up to 1 x basic, 3 installments'],
        ['Personal Loan', 'Flat', 'Minimum 12 months service'],
        ['House Building Loan', 'Reducing', 'Minimum 36 months service'],
        ['Vehicle Loan', 'Reducing', 'Minimum 24 months service'],
        ['Provident Fund Loan', 'Flat', 'Limited to a % of PF balance'],
      ] } },
      { heading: 'Rules', body: 'An employee with an open loan (pending, approved or disbursed) of a type cannot apply for the same type again until it is settled. If the Loan Approval Workflow is enabled in Settings > HR, it replaces each type\'s own approval path. Changing a policy affects new applications only.' },
    ],
    related: ['loan-apply', 'loan-approvals', 'loans']
  },
  {
    id: 'loan-apply', group: 'Loans', title: 'Apply for Loan', route: '/benefits/apply',
    summary: 'Online loan application with a live policy check and repayment schedule before you submit.',
    sections: [
      { heading: 'Steps', steps: [
        'Open Staff Benefit > Apply for Loan (employees: My Self-Service > Loans).',
        'Choose the employee (HR) and the loan type.',
        'Enter the amount, the number of installments and the purpose.',
        'Read the eligibility check: green means it meets the policy, red lists each rule that fails.',
        'Check the schedule: EMI, total interest, total payable and every installment date.',
        'Submit. Status PENDING. The first approver is notified.'
      ] },
      { heading: 'Common messages', table: { head: ['Message', 'Meaning / fix'], rows: [
        ['Amount above maximum', 'Lower the amount or check the x basic cap.'],
        ['Minimum service not met', 'The employee joined too recently for this loan type.'],
        ['Installment above % of basic', 'Increase the number of installments or lower the amount.'],
        ['Open loan of this type exists', 'Settle the current loan of this type first.'],
        ['Insufficient PF balance', 'PF loans are limited by the available PF balance.'],
      ] } },
    ],
    related: ['loan-policies', 'loan-approvals', 'loans']
  },
  {
    id: 'loan-approvals', group: 'Loans', title: 'Loan Approvals', route: '/benefits/approvals',
    summary: 'Approve or reject pending loans, one by one or in bulk. Each approval moves the loan one level up its path.',
    sections: [
      { heading: 'Steps', steps: [
        'Open Staff Benefit > Loan Approvals. Loans waiting at your level are listed.',
        'Open a loan to see the employee, policy check and schedule, or tick several loans.',
        'Approve (with a comment if needed). The loan moves to the next level. The last level makes it APPROVED.',
        'Or Reject with a reason. The applicant is notified.',
        'After APPROVED, Finance opens the loan in Employee Loans and records the disbursement.'
      ] },
      { heading: 'Status flow', body: 'PENDING > (each level) > APPROVED > DISBURSED > SETTLED. Pending and approved loans can be CANCELLED with a reason. Rejected loans stop at REJECTED.' },
    ],
    related: ['loan-apply', 'loans', 'loan-policies']
  },
  {
    id: 'loans', group: 'Loans', title: 'Employee Loans', route: '/benefits/loans',
    summary: 'All loan applications and running loans. Open a loan to disburse, repay, reschedule, modify the schedule, settle or cancel.',
    sections: [
      { heading: 'Actions on a loan', table: { head: ['Action', 'What it does'], rows: [
        ['Disburse', 'Record payment to the employee (date, mode, reference). Repayments start.'],
        ['Repay', 'Record a manual repayment. Payroll repayments are posted automatically when the salary is marked PAID.'],
        ['Settle', 'Pay the full outstanding balance early.'],
        ['Reschedule', 'Spread the remaining balance over a new number of installments.'],
        ['Modify schedule', 'Skip an installment (moved to the end), change a due date or an amount (difference goes to the last installment).'],
        ['Cancel', 'Pending or approved loans, with a reason. Disbursed loans only by an admin before any repayment.'],
      ] } },
      { heading: 'Payroll link', body: 'Installments due in the payroll month are deducted when payroll runs. When the salary is marked PAID they are posted as repayments (never twice). When the outstanding balance reaches zero the loan becomes SETTLED automatically.' },
      { heading: 'Bulk upload', body: 'Use Staff Benefit > Loan Upload to import many loans from CSV: validate first (nothing saved), then import. Rows can be new applications, pre-approved loans or running loans with an amount already paid.' },
    ],
    related: ['loan-apply', 'loan-approvals', 'payroll']
  },

  // ------------------------------------------------------------------ PROVIDENT FUND
  {
    id: 'pf', group: 'Provident Fund', title: 'Provident Fund (PF)', route: '/benefits/pf',
    summary: 'Quick PF screen: contribution rates, monthly posting, member balances and PF loans.',
    sections: [
      { heading: 'Fund components', table: { head: ['Component', 'Meaning'], rows: [
        ['Own', 'Employee contribution deducted from salary.'],
        ['Company', 'Employer contribution.'],
        ['Profit on own / Profit on company', 'Yearly profit credited to each share.'],
        ['PF loan', 'Outstanding PF loans reduce the available balance.'],
      ] } },
      { heading: 'Monthly routine', steps: [
        'Make sure the PF rule is set (PF Rules & Policy).',
        'Each month open PF Members & Balances and post the month. Eligible staff are enrolled automatically.',
        'Employee and employer amounts are calculated from the rule (e.g. 10% + 10% of basic).',
        'Check balances, then print slips in PF Statements & Slips.'
      ] },
      { heading: 'Every statement reconciles', body: 'Opening + own + company + profit + transfers in + adjustments - withdrawals - forfeiture = closing.' },
    ],
    related: ['pf-rules', 'pf-members', 'pf-profit']
  },
  {
    id: 'pf-members', group: 'Provident Fund', title: 'PF Members & Balances', route: '/benefits/pf/members',
    summary: 'Every member\'s fund split into own, company and profit. Enrol, post monthly contributions, adjust with a reason, and exit with vesting.',
    sections: [
      { heading: 'Steps', steps: [
        'Enrol: eligible employees join automatically when they pass the eligibility months (if auto-enrol is on), or click Enrol.',
        'Post contributions: choose the month and post. Each month uses the rule in force at month end.',
        'Opening balance: for members who join with an existing fund, enter the opening amount per component.',
        'Adjust: add, subtract or set a component. A reason and an effective date are required. The change is kept in the audit trail.',
        'Exit: when a member leaves, choose the exit date. The company share is paid by the vesting schedule, the rest is forfeited.'
      ] },
      { heading: 'Vesting example (default, set your own)', table: { head: ['Service', 'Company share paid'], rows: [
        ['Under 3 years', '0%'], ['3 to 5 years', '50%'], ['5 years or more', '100%'],
      ] } },
      { heading: 'Good to know', body: 'Negative balances and future dates are refused. The employee\'s own share and its profit are always paid in full on exit.' },
    ],
    related: ['pf-rules', 'pf-profit', 'pf']
  },
  {
    id: 'pf-rules', group: 'Provident Fund', title: 'PF Rules & Policy', route: '/benefits/pf/rules',
    summary: 'Contribution rules and fund policy. A new version applies from its effective date. Older months keep their own rule.',
    sections: [
      { heading: 'Contribution rules', table: { head: ['Setting', 'Meaning'], rows: [
        ['Eligibility (months)', 'Months of service before joining the fund.'],
        ['Auto-enrol', 'Enrol eligible staff automatically.'],
        ['Basis', 'BASIC or GROSS salary.'],
        ['Employee rate / Employer rate', 'e.g. 10% + 10%.'],
        ['Voluntary range', 'Extra employee contribution allowed, and whether the employer matches it.'],
        ['Monthly cap', 'Maximum contribution per month.'],
      ] } },
      { heading: 'Fund policy', table: { head: ['Setting', 'Meaning'], rows: [
        ['Profit method', 'Average monthly, closing or opening balance.'],
        ['Default profit rate', 'e.g. 8%. Used when profit is calculated.'],
        ['Fiscal year start', 'Month the PF year starts.'],
        ['Vesting schedule', 'Company share paid on exit by years of service.'],
        ['Forfeiture', 'Where the unvested company share goes.'],
        ['Withdrawal / PF loan limit', 'Maximum % of balance for in-service withdrawals and PF loans.'],
        ['Signatures needed', 'Trustee signatures required to post a profit declaration (0 = not required).'],
      ] } },
      { heading: 'Important', body: 'The default figures (10% + 10%, vesting 0/50/100% at 0/3/5 years, 8% profit, 2 signatures) are placeholders. Replace them with your PF trust deed. To change a rule, create a new version with an effective date. Never edit past months.' },
    ],
    related: ['pf-trustees', 'pf-members', 'pf-profit']
  },
  {
    id: 'pf-trustees', group: 'Provident Fund', title: 'PF Trustee Board', route: '/benefits/pf/trustees',
    summary: 'Board members, who signs which PF documents, and in what order. Their names and signatures print on PF slips and statements.',
    sections: [
      { heading: 'Add a trustee', steps: [
        'Open Staff Benefit > PF Trustee Board and click Add Trustee.',
        'Enter the name, role (Chairman, Member Secretary, Member...), email and signing order.',
        'Tick the documents they sign: PF slips, statements, profit declarations, PF + gratuity slips.',
        'Set valid from / to dates and upload a signature image (optional).',
        'Save.'
      ] },
      { heading: 'Signing', body: 'Profit declarations need the number of distinct, valid signatures set in PF Rules. A trustee signs with their own PF_TRUSTEE login (matched by email), or an admin records the signature for them. PF and gratuity trustees are separate boards.' },
    ],
    related: ['pf-profit', 'pf-rules', 'gratuity-trustees']
  },
  {
    id: 'pf-profit', group: 'Provident Fund', title: 'PF Profit Distribution', route: '/benefits/pf/profit',
    summary: 'Yearly profit for the fund: calculate or upload it, trustees sign, post to members, members are notified.',
    sections: [
      { heading: 'Steps', steps: [
        'After the fiscal year ends, open Staff Benefit > PF Profit and choose the year.',
        'Calculate from the rule (rate x balance by the profit method), or upload a CSV employee-wise.',
        'Review the DRAFT declaration: profit on own and profit on company per member. Edit lines if needed.',
        'Trustees sign (as many as PF Rules requires).',
        'Post. Profit is credited on the fiscal year end date.',
        'Every member gets a notification with their profit and PF balance. It can be re-sent.'
      ] },
      { heading: 'CSV upload columns', table: { head: ['Column', 'Meaning'], rows: [
        ['employeeId / employeeEmail / employeeCode / memberNo', 'Any one to match the member.'],
        ['profitOwn and profitCompany', 'Profit per share.'],
        ['or profit', 'One amount, split by the member\'s fund share.'],
      ] } },
      { heading: 'Good to know', body: 'Editing a draft resets the signatures, so the board signs again. Posted profit can only be changed with an audited adjustment. Repeating the same change does not post twice.' },
    ],
    related: ['pf-trustees', 'pf-members', 'pf-rules']
  },

  // ------------------------------------------------------------------ GRATUITY
  {
    id: 'gratuity-members', group: 'Gratuity', title: 'Gratuity Members', route: '/benefits/gratuity/members',
    summary: 'Membership follows HR automatically. Each member shows service, wage and accrued gratuity. Changes need a reason.',
    sections: [
      { heading: 'Membership', steps: [
        'Eligible employees join automatically after the eligibility period when they are created or updated in HR.',
        'Click Sync membership with HR to bring everyone up to date.',
        'Employees who leave or are deactivated in HR become EXIT_PENDING.',
        'Settle an EXIT_PENDING member: choose the separation reason and date. The payout follows the policy scale, then the member becomes EXITED and is notified.'
      ] },
      { heading: 'Modifications', table: { head: ['Type', 'Use'], rows: [
        ['Amount + / -', 'Add or deduct a fixed amount.'],
        ['Service days + / -', 'Add or remove service, e.g. unpaid leave not counted.'],
        ['Wage override', 'Use a different wage for the calculation.'],
      ] } },
      { heading: 'Calculation', body: 'Gratuity = wage x sum of (years in each slab x months per year), capped at the maximum months, then x the separation % for the reason. Saudi default: half month per year for 5 years, one month after. Resignation pays 0% under 2 years, 1/3 from 2, 2/3 from 5, 100% from 10 years. Misconduct pays 0%.' },
      { heading: 'Good to know', body: 'Reversing a modification keeps it in the history. Nothing is deleted. Members are never settled automatically: settlement is a deliberate action with a reason.' },
    ],
    related: ['gratuity-trustees', 'eosb']
  },
  {
    id: 'gratuity-trustees', group: 'Gratuity', title: 'Gratuity Trustee Board', route: '/benefits/gratuity/trustees',
    summary: 'The separate board of the gratuity fund: who signs the yearly statements, settlements and policy, and in what order.',
    sections: [
      { heading: 'Steps', steps: [
        'Open Staff Benefit > Gratuity Trustee Board and click Add Trustee.',
        'Enter the name, role, email, signing order and validity dates. Upload a signature image if needed.',
        'Tick the documents they sign: yearly statement, settlement, policy.',
        'Save.'
      ] },
      { heading: 'Yearly statement', body: 'In Gratuity Statements: generate the year (draft snapshot of every member), the trustees sign (as many as the gratuity policy needs), approve, then publish. Publishing notifies each member of their accrued gratuity. It does not pay anything.' },
      { heading: 'Good to know', body: 'PF and gratuity boards never mix. A person on both boards is added to each board separately.' },
    ],
    related: ['gratuity-members', 'pf-trustees']
  },

  // ------------------------------------------------------------------ PAYROLL
  {
    id: 'pay-scale', group: 'Payroll', title: 'Pay Grades & Pay Scales', route: '/hr/payroll-policy',
    summary: 'A pay scale is the salary policy of a grade: basic salary plus the allowances and deductions every employee on that scale receives.',
    sections: [
      { heading: 'How it fits together', body: 'Pay Grade (e.g. Grade 5) > Pay Scale (e.g. Grade 5 Step 1, basic 48,000) > Employees. Each employee is assigned one pay scale in the Employee Directory. Payroll, Salary Statement, Payslip, Bonus and EOSB all read the salary from that scale.' },
      { heading: 'Create a pay scale', steps: [
        'Open HR > Payroll Policy & Pay Scales.',
        'Click New Pay Grade, give it a code and name, save.',
        'On the grade, click New Pay Scale. Enter the scale name and Basic Salary.',
        'Add allowances (House Rent, Medical, Transport, Lunch, Hardship, Charge, Distance, Technical, Other).',
        'Add deductions (Provident Fund, Welfare Fund, Revenue Stamp, Income Tax, GOSI, loans).',
        'Check the live preview (Gross, Total Deductions, Net), then save.',
        'Assign the scale to employees in HR > Employee Directory > Edit > Pay Scale.'
      ] },
      { heading: 'Calculation types', table: { head: ['Type', 'Meaning', 'Example (basic 48,000)'], rows: [
        ['FIXED', 'A fixed amount every month', 'Transport 3,500 = 3,500'],
        ['PERCENT of Basic', 'Percentage of the basic salary', 'House Rent 50% = 24,000'],
        ['PERCENT of Gross', 'Percentage of basic + all other allowances', 'Deduction 2% of Gross'],
      ] } },
      { heading: 'Rules', body: 'Gross = Basic + all active allowances. Net = Gross - all active deductions (never below zero). Inactive components are ignored. Changing a scale changes future DRAFT payrolls only: approved and paid salaries keep the amounts they were approved with.' },
    ],
    related: ['payroll', 'salary-statement', 'bonus-policy']
  },
  {
    id: 'payroll', group: 'Payroll', title: 'Payroll Execution Engine & WPS', route: '/hr/payroll',
    summary: 'Run the monthly payroll cycle, review the paysheet, approve, pay and create the bank / WPS file.',
    sections: [
      { heading: 'Monthly steps', steps: [
        'Choose Month and Year at the top.',
        'Click Run Payroll Cycle. Pick All Company Staff or one department and the attendance cycle (1st to month end, or 26th to 25th).',
        'Review the Department Paysheet tab. Columns are the allowances and deductions of the pay scales.',
        'Approve: per employee (check icon) or Approve All Drafts. Approved salaries are locked.',
        'Bank Payout tab: fix any "Blocked" rows, then download the bank advice / WPS file.',
        'After the bank transfer, Mark All as Paid. Loan installments are recovered at this step.',
        'A salary journal is posted to Accounts automatically when salaries are paid: Dr Salary Expense (gross), Cr Deductions Payable, Cr Bank / Cash (net). The accounts come from Accounting > Account Mapping > Payroll & Salaries. If a mapping is missing nothing is posted; set it and click Post to Accounts.',
        'Made a mistake after approving? An administrator can reopen APPROVED salaries to DRAFT (undo icon or Reopen Approved). A reason is required and it is saved in the audit log. PAID salaries cannot be reopened.'
      ] },
      { heading: 'What the engine calculates', table: { head: ['Item', 'Rule'], rows: [
        ['Basic & allowances', 'From the employee\'s pay scale. Employees without a scale use the basic and allowances on their profile.'],
        ['Absence', 'Basic / 30 for each ABSENT day in the cycle (from Daily Attendance).'],
        ['Overtime', 'Approved overtime hours x (Basic / 240) x 1.5.'],
        ['Loans & advances', 'Monthly installment of approved loans + Staff Benefit loan installments due this month.'],
        ['Statutory', 'GOSI / PF / tax exactly as defined on the pay scale. Saudi employees without a scale: GOSI 9.75% of (Basic + Housing).'],
        ['Net pay', 'Gross - all deductions, never below zero.'],
      ] } },
      { heading: 'Tabs', table: { head: ['Tab', 'Use'], rows: [
        ['Payroll Engine & Declare', 'Department totals, Draft / Approved / Paid counts, batch Approve, Pay and Clear Drafts.'],
        ['Department Paysheet', 'One row per employee with every policy column, totals, net in words. Excel and Print (A3 landscape).'],
        ['Employee Pay Slips', 'Pay slip per employee with each policy line, the rule used, net in words and signature lines.'],
        ['Bank Payout & WPS', 'Only APPROVED / PAID salaries. Shows readiness, totals by payment method, and downloads the file.'],
        ['Pay Policy', 'The rules above, as applied for your country.'],
      ] } },
      { heading: 'Status flow', body: 'DRAFT (recalculated each time you run the cycle) > APPROVED (locked, can go to the bank) > PAID (payment date recorded, loan installments recovered). Re-running the cycle never changes approved or paid salaries. To recalculate approved salaries, that has to be done by an administrator in the database, so check carefully before approving.' },
      { heading: 'Saudi Arabia (WPS)', body: 'The SIF file lists Employee ID, Name, National / Iqama ID, GOSI number, Basic, Housing, Other earnings, Deductions and Net. Employees without an ID number are blocked from the file until you add it in the Employee Directory.' },
      { heading: 'Bangladesh (Bank advice)', body: 'The bank advice lists each employee\'s gross, deductions and net salary with the net amount in words (Taka, lakh, crore) and the grand total.' },
    ],
    related: ['pay-scale', 'salary-statement', 'salary-payslip']
  },
  {
    id: 'salary-statement', group: 'Payroll', title: 'Salary Statement', route: '/hr/salary-statement',
    summary: 'Monthly salary sheet grouped by Division > Region > Branch, with every allowance and deduction column and the grand total in words.',
    sections: [
      { heading: 'Use it', steps: [
        'Open HR > Salary Statement and choose the month.',
        'Optionally filter by Division, Region or Branch.',
        'Print (A3 landscape, header on every page, signing space per employee), Excel or PDF.'
      ] },
      { heading: 'Where the numbers come from', body: 'Amounts come from each employee\'s pay scale. Working days and absent deductions (Basic / 30 per day) come from attendance. With no attendance for the month, the full month is paid.' },
    ],
    related: ['salary-payslip', 'pay-scale', 'payroll']
  },
  {
    id: 'salary-payslip', group: 'Payroll', title: 'Salary Payslip', route: '/hr/salary-payslip',
    summary: 'Printable payslip for one employee and month, with earnings, deductions, net pay and net pay in words.',
    sections: [
      { heading: 'Use it', steps: [
        'Open HR > Salary Payslip.',
        'Choose the month and the employee.',
        'Print (A4 portrait), Excel or PDF. Employees can also see their own payslip in My Self-Service.'
      ] },
    ],
    related: ['salary-statement', 'payroll']
  },

  // ------------------------------------------------------------------ BONUS
  {
    id: 'bonus-policy', group: 'Bonus', title: 'Bonus Policy', route: '/hr/bonus/policy',
    summary: 'Defines the festival bonuses, who receives each one, how much, the month it is paid and the service rules.',
    sections: [
      { heading: 'Policy settings', table: { head: ['Setting', 'Meaning'], rows: [
        ['Salary basis', 'BASIC or GROSS salary from the employee\'s pay scale.'],
        ['Minimum service (months)', 'Completed months from joining to the payment date needed for the full bonus. 0 = no minimum.'],
        ['Short service rule', 'FULL: full bonus anyway. PRORATA: months served / minimum. NONE: no bonus.'],
        ['Round to', 'Round each bonus to the nearest 1, 10, 100 ...'],
      ] } },
      { heading: 'Bonus events (defaults, edit as needed)', table: { head: ['Event', 'Who', 'Rate', 'Month'], rows: [
        ['Eid-ul-Fitr Bonus', 'Muslim', '100% of basis', 'Set every year'],
        ['Eid-ul-Adha Bonus', 'Muslim', '100%', 'Set every year'],
        ['Durga Puja Bonus', 'Hindu', '100%', 'October'],
        ['Christmas Bonus', 'Christian', '100%', 'December'],
        ['Buddha Purnima Bonus', 'Buddhist', '100%', 'May'],
        ['Pohela Boishakh Bonus', 'All employees', '20%', 'April'],
      ] } },
      { heading: 'Important', body: 'Eid dates move about 11 days earlier every year. Update the payment month of the Eid bonuses at the start of each year. Changing the policy affects bonuses generated afterwards, not runs already approved.' },
    ],
    related: ['bonus-employees', 'bonus-generate']
  },
  {
    id: 'bonus-employees', group: 'Bonus', title: 'Bonus Eligible Employees', route: '/hr/bonus/employees',
    summary: 'Record each employee\'s religion and bonus eligibility. Used only for bonus administration.',
    sections: [
      { heading: 'Use it', steps: [
        'Open Bonus > Bonus Eligible Employees.',
        'Set the religion for every employee (Muslim, Hindu, Christian, Buddhist, Other, Not disclosed).',
        'Untick Eligible for anyone who must not receive bonuses, and add a remark.',
        'Save.'
      ] },
      { heading: 'Why it matters', body: 'Religion-specific bonuses (Eid, Puja, Christmas) skip employees whose religion is not recorded, and show "Religion not recorded" as the reason. Bonuses for All employees (Pohela Boishakh) do not need a religion.' },
    ],
    related: ['bonus-policy', 'bonus-generate']
  },
  {
    id: 'bonus-generate', group: 'Bonus', title: 'Generate Bonus (Monthly)', route: '/hr/bonus/generate',
    summary: 'Creates the bonus run for every bonus event paid in the chosen month.',
    sections: [
      { heading: 'Steps', steps: [
        'Open Bonus > Generate Bonus and choose the month and payment date.',
        'Click Generate. One DRAFT run is created per bonus event paid that month.',
        'Review each line: eligible employees with the amount, excluded employees with the reason.',
        'Fix data if needed (religion, joining date, pay scale) and generate again: drafts are replaced.',
        'Approve the run, then Mark as Paid after the transfer.'
      ] },
      { heading: 'How each amount is calculated', body: 'Amount = Salary basis x Rate % x Service factor, then rounded. Service factor is 1 when the employee meets the minimum service, otherwise per the short service rule (pro-rata = months served / minimum months).' },
      { heading: 'Exclusion reasons', table: { head: ['Reason', 'Fix'], rows: [
        ['Marked not eligible', 'Tick Eligible in Bonus Eligible Employees.'],
        ['Religion not recorded', 'Set the religion in Bonus Eligible Employees.'],
        ['Not applicable to religion', 'Correct: this bonus is for another religion.'],
        ['Joins after the payment date', 'Correct: not employed yet on the payment date.'],
        ['Short service (rule NONE)', 'Change the short service rule in Bonus Policy if needed.'],
      ] } },
    ],
    related: ['bonus-policy', 'bonus-statements', 'bonus-payslip']
  },
  {
    id: 'bonus-statements', group: 'Bonus', title: 'Bonus Statements', route: '/hr/bonus/statements',
    summary: 'Employee-wise bonus register, branch-wise summary and the annual bonus statement for a year.',
    sections: [
      { heading: 'Use it', steps: [
        'Open Bonus > Bonus Statements and choose the year.',
        'See every employee with each bonus received that year and the total.',
        'Print or export to Excel for finance and audit.'
      ] },
    ],
    related: ['bonus-generate', 'bonus-payslip']
  },
  {
    id: 'bonus-payslip', group: 'Bonus', title: 'Bonus Payslip', route: '/hr/bonus/payslip',
    summary: 'Printable bonus slip for one employee: bonus name, salary basis, rate, service months, amount and amount in words.',
    sections: [
      { heading: 'Use it', steps: [
        'Open Bonus > Bonus Payslip.',
        'Choose the year, the bonus run and the employee.',
        'Print or save as PDF.'
      ] },
    ],
    related: ['bonus-generate', 'bonus-statements']
  },

  // ------------------------------------------------------------------ RECRUITMENT
  {
    id: 'recruitment', group: 'Recruitment', title: 'Recruitment Workflow', route: '/hr/recruitment',
    summary: 'From manpower requisition to the new employee record, in the same order as the Recruitment menu.',
    sections: [
      { heading: 'The steps', steps: [
        'Manpower Requisition: a branch or department asks for headcount. It goes through the approval chain up to management.',
        'Job Circular: an approved requisition becomes a circular with eligibility (degree, CGPA, age, experience) and a deadline.',
        'Candidates: applications are entered or imported. Each candidate gets a Tracking ID.',
        'Online Pre-Test (optional): an MCQ screening test before shortlisting.',
        'Shortlisting: the engine checks every applicant against the criteria and the pre-test result.',
        'Written Exam: halls, schedules, admit cards with QR code, attendance and marks entry.',
        'Viva: boards, evaluators, scoring and the final merit list.',
        'Deployment: issue the appointment letter, then Onboard to Employee Directory to create the employee.'
      ] },
      { heading: 'Status of a candidate', table: { head: ['Status', 'Meaning'], rows: [
        ['APPLIED', 'Application received.'],
        ['SHORTLISTED', 'Passed shortlisting; can be called for the written exam.'],
        ['SELECTED', 'Passed exam and viva.'],
        ['DEPLOYED', 'Appointment letter issued.'],
        ['REJECTED', 'Not eligible or failed a stage.'],
      ] } },
      { heading: 'Who can do what', body: 'Recruitment menus follow User-wise Menu Access. Give HR officers only the steps they handle, for example Candidates and Exams.' },
    ],
    related: ['recruitment-shortlisting', 'recruitment-pretest', 'recruitment-messages', 'employees']
  },
  {
    id: 'recruitment-shortlisting', group: 'Recruitment', title: 'Shortlisting Engine', route: '/hr/recruitment?tab=shortlisting',
    summary: 'Checks every applicant of a circular against the rules and shows who qualifies and why others do not.',
    sections: [
      { heading: 'Criteria', table: { head: ['Rule', 'Check'], rows: [
        ['Minimum CGPA', 'Highest result must be at or above the value.'],
        ['Minimum experience', 'Years of experience.'],
        ['Minimum degree', 'Any, Bachelor or Master.'],
        ['Maximum age', 'Age on the circular deadline.'],
        ['Districts', 'Only applicants from the chosen districts / cities.'],
        ['Pre-Test', 'Must pass, minimum score %, or top N by merit (only when the circular has a pre-test).'],
      ] } },
      { heading: 'Run it', steps: [
        'Pick the circular. The preview updates as you change the criteria; nothing is saved yet.',
        'Each disqualified applicant shows the reasons, plus the pre-test score and rank when used.',
        'Click Execute to mark the eligible applicants SHORTLISTED.',
        'Reset sets all candidates of the circular back to APPLIED if you need to run it again.'
      ] },
    ],
    related: ['recruitment', 'recruitment-pretest']
  },
  {
    id: 'recruitment-pretest', group: 'Recruitment', title: 'Online Pre-Test (MCQ)', route: '/hr/recruitment/pre-test',
    summary: 'A timed online multiple-choice test that candidates take with their Tracking ID and a one-time access code.',
    sections: [
      { heading: 'Set up', steps: [
        'Open Recruitment > Pre-Test and pick the circular.',
        'Set the title, duration, pass mark %, number of questions per paper, negative marking and the open / close window.',
        'Add questions one by one or bulk import a CSV. Each paper is drawn at random from the active questions.',
        'Publish the test.'
      ] },
      { heading: 'Invite candidates', steps: [
        'Click Issue Access Codes. Every applicant of the circular gets a code (Regenerate makes new ones).',
        'Send the codes by SMS, WhatsApp or both. The stored message log hides the code.',
        'Candidates open the exam link (/pre-test on the ERP address), enter Tracking ID and code, and take the test.'
      ] },
      { heading: 'During and after the test', body: 'Answers save as the candidate clicks. The timer is kept on the server, so a refresh does not reset it. When time runs out the paper is submitted automatically. Results show score, percent, pass / fail and merit rank. Reset an attempt to let a candidate start again (for example after a power cut).' },
      { heading: 'Use in shortlisting', body: 'In the Shortlisting Engine tick "Filter by Pre-Test" and choose Must pass, Min. score % and / or Top N by merit.' },
    ],
    related: ['recruitment-shortlisting', 'recruitment-messages']
  },
  {
    id: 'recruitment-messages', group: 'Recruitment', title: 'SMS & WhatsApp to Candidates', route: '/hr/recruitment?tab=shortlisting',
    summary: 'Send interview invitations and pre-test codes by SMS, WhatsApp or both.',
    sections: [
      { heading: 'Send', steps: [
        'Select candidates in the grid, then Bulk Send SMS or Bulk Send WhatsApp (or use the buttons on one row).',
        'Tick SMS, WhatsApp or both, fill date, time and venue, and check the preview.',
        'Placeholders: {{candidateName}}, {{trackingId}}, {{position}}, {{interviewDate}}, {{interviewTime}}, {{venue}}.'
      ] },
      { heading: 'Live or simulate', body: 'Each channel shows "live" or "simulate". Simulate means the gateway is not configured on the server yet: messages are logged but not delivered. SMS needs an HTTPS SMS gateway account; WhatsApp needs a Meta WhatsApp Business account with an approved message template. Ask support to connect them.' },
      { heading: 'Phone numbers', body: 'Local numbers are converted automatically (01XXXXXXXXX to +8801XXXXXXXXX, 05XXXXXXXX to +9665XXXXXXXX). Candidates without a valid number are listed as failed.' },
    ],
    related: ['recruitment-pretest', 'recruitment']
  },

  // ------------------------------------------------------------------ ACCESS
  {
    id: 'menu-access', group: 'Access', title: 'User-wise Menu Access', route: '/settings',
    summary: 'Each user sees only the menus they were given. Employees start with My Self-Service only.',
    sections: [
      { heading: 'Roles', table: { head: ['Role', 'Default menus'], rows: [
        ['ADMIN', 'Everything, always.'],
        ['STAFF', 'Everything, unless you restrict them with Menu Access.'],
        ['EMPLOYEE', 'My Self-Service only, plus the pages you tick.'],
      ] } },
      { heading: 'Give a user more access', steps: [
        'Open Settings > Manage Users.',
        'Click the lock icon (Menu Access) on the user.',
        'Tick whole groups or single pages. My Self-Service is always on.',
        'Save. The user sees the change the next time they open or refresh the ERP.'
      ] },
      { heading: 'Good to know', body: 'Hidden pages are also blocked when typed in the address bar. The Help Center is always available to everyone.' },
    ],
  },
];

export const HELP_BY_ID: Record<string, HelpTopic> = Object.fromEntries(HELP_TOPICS.map(t => [t.id, t]));
