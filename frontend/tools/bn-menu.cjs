// Replace Arabic sidebar labels (labelAr) with Bangla. Field name kept for compatibility.
const fs = require('fs');
const f = process.argv[2];
const bn = {
  'Main': 'প্রধান', 'Executive Dashboard': 'ড্যাশবোর্ড', 'Analytics & Insights': 'বিশ্লেষণ ও অন্তর্দৃষ্টি',
  'Sales & POS': 'বিক্রয় ও POS', 'POS Register Terminal': 'POS বিক্রয় টার্মিনাল', 'POS Analytics Dashboard': 'POS বিশ্লেষণ',
  'Sales Tax Invoices': 'বিক্রয় ভ্যাট ইনভয়েস', 'Customer Directory': 'গ্রাহক তালিকা',
  'Inventory & Stock': 'ইনভেন্টরি ও স্টক', 'Products & Master Catalog': 'পণ্য ও ক্যাটালগ', 'Stock Management & Transfer': 'স্টক ব্যবস্থাপনা ও স্থানান্তর',
  'Opening Stock Entry': 'প্রারম্ভিক স্টক এন্ট্রি', 'Product Categories': 'পণ্যের ক্যাটাগরি', 'Sub Categories': 'সাব ক্যাটাগরি',
  'Print Barcode Labels': 'বারকোড লেবেল প্রিন্ট', 'Stock Movement Report': 'স্টক চলাচল রিপোর্ট', 'Inventory Report': 'ইনভেন্টরি রিপোর্ট',
  'Units of Measure': 'পরিমাপের একক', 'Variable Products': 'ভেরিয়েবল পণ্য',
  'Procurement & Purchases': 'ক্রয় ও সংগ্রহ', 'Purchase Bills & Invoices': 'ক্রয় বিল ও ইনভয়েস', 'Supplier Quotations': 'সরবরাহকারীর কোটেশন',
  'Purchase Orders': 'ক্রয় আদেশ', 'Goods Received (GRN)': 'পণ্য গ্রহণ (GRN)', 'Quality Check (QC)': 'মান যাচাই (QC)',
  'Comparative Statement': 'তুলনামূলক বিবরণী', 'Supplier Directory': 'সরবরাহকারী তালিকা',
  'Accounts & Finance': 'হিসাব ও অর্থ', 'Accounts Overview': 'হিসাব সংক্ষেপ', 'Chart of Accounts (COA)': 'হিসাবের তালিকা (COA)',
  'Vouchers': 'ভাউচার', 'Voucher Approval Center': 'ভাউচার অনুমোদন', 'General Ledger Book': 'সাধারণ খতিয়ান',
  'Cheque Book & Leaves': 'চেক বই ও পাতা', 'Financial Statements & Reports': 'আর্থিক বিবরণী ও রিপোর্ট', 'Payment Gateways': 'পেমেন্ট গেটওয়ে',
  'Human Resource (HRM)': 'মানবসম্পদ (HRM)', 'HR Overview Dashboard': 'মানবসম্পদ ড্যাশবোর্ড', 'My Self-Service': 'আমার সেলফ-সার্ভিস',
  'Employee Directory': 'কর্মচারী তালিকা', 'Daily Attendance & Time logs': 'দৈনিক হাজিরা', 'Leave Requests & Approvals': 'ছুটির আবেদন ও অনুমোদন',
  'Overtime Register': 'ওভারটাইম রেজিস্টার', 'Payroll Engine & Slips': 'বেতন প্রক্রিয়া ও স্লিপ', 'Salary Statement': 'বেতন বিবরণী',
  'Salary Payslip': 'বেতন স্লিপ', 'Payroll Policy & Pay Scales': 'বেতন নীতি ও স্কেল', 'Loans & Salary Advances': 'ঋণ ও অগ্রিম বেতন',
  'End of Service (EOSB)': 'চাকরি শেষের সুবিধা (EOSB)',
  'Bonus': 'বোনাস', 'Bonus Policy': 'বোনাস নীতি', 'Bonus Eligible Employees': 'বোনাসযোগ্য কর্মচারী', 'Generate Bonus (Monthly)': 'বোনাস তৈরি (মাসিক)',
  'Bonus Statements': 'বোনাস বিবরণী', 'Bonus Payslip': 'বোনাস স্লিপ',
  'Staff Benefit Management': 'কর্মী সুবিধা ব্যবস্থাপনা', 'Benefits Overview': 'সুবিধা সংক্ষেপ', 'Employee Loans': 'কর্মচারী ঋণ',
  'Apply for Loan': 'ঋণের আবেদন', 'Loan Approvals': 'ঋণ অনুমোদন', 'Loan Upload': 'ঋণ আপলোড', 'Provident Fund (PF)': 'প্রভিডেন্ট ফান্ড (PF)',
  'PF Members & Balances': 'PF সদস্য ও ব্যালেন্স', 'PF Rules & Policy': 'PF নিয়ম ও নীতি', 'PF Trustee Board': 'PF ট্রাস্টি বোর্ড',
  'PF Profit': 'PF মুনাফা', 'PF Statements & Slips': 'PF বিবরণী ও স্লিপ', 'Gratuity Policy': 'গ্র্যাচুইটি নীতি',
  'Gratuity Members': 'গ্র্যাচুইটি সদস্য', 'Gratuity Statements': 'গ্র্যাচুইটি বিবরণী', 'Gratuity Trustee Board': 'গ্র্যাচুইটি ট্রাস্টি বোর্ড',
  'Loan Policies': 'ঋণ নীতি', 'Benefit Reports': 'সুবিধা রিপোর্ট', 'Notifications': 'নোটিফিকেশন',
  'System Administration': 'সিস্টেম প্রশাসন', 'Tenant General Settings': 'সাধারণ সেটিংস', 'Accounting Settings': 'হিসাব সেটিংস',
  'Help Center': 'সহায়তা কেন্দ্র',
};
let s = fs.readFileSync(f, 'utf8'), n = 0, miss = [];
s = s.replace(/label: '([^']+)',(\s*)labelAr: '[^']*'/g, (m, en, sp) => {
  if (bn[en]) { n++; return `label: '${en}',${sp}labelAr: '${bn[en]}'`; }
  miss.push(en); return m;
});
fs.writeFileSync(f, s);
console.log('replaced', n, 'missing', miss);
