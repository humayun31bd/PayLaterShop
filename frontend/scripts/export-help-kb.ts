import { writeFileSync } from 'fs';
import { HELP_TOPICS } from '../src/app/features/help/help-content';

const WA = '+880 1977-790245';
const kb: any[] = HELP_TOPICS.map(t => {
  const parts: string[] = [t.summary];
  for (const s of t.sections) {
    let p = s.heading + ': ';
    if (s.body) p += s.body + ' ';
    if (s.steps) p += s.steps.map((x, i) => `${i + 1}. ${x}`).join(' ');
    if (s.table) p += s.table.rows.map(r => r.join(' - ')).join('; ');
    parts.push(p.trim());
  }
  parts.push(`Page: https://erp.intelligenterp.tech${t.route} . Full guide: https://erp.intelligenterp.tech/help/${t.id}`);
  const words = t.title.toLowerCase().split(/\W+/).filter(w => w.length > 2);
  return { id: 'erp_' + t.id.replace(/-/g, '_'), category: 'ERP ' + t.group, question: `How do I use ${t.title} in IntelligentERP?`,
    keywords: [t.title.toLowerCase(), t.id.replace(/-/g, ' '), t.group.toLowerCase(), ...words], answer: parts.join('\n').slice(0, 3500) };
});
kb.push(
  { id: 'erp_contact', category: 'Support', question: 'How do I contact IntelligentERP support? WhatsApp, phone, human agent',
    keywords: ['contact', 'whatsapp', 'phone', 'call', 'human', 'agent', 'support number', 'হোয়াটসঅ্যাপ', 'যোগাযোগ'],
    answer: `IntelligentERP support: WhatsApp ${WA} (https://wa.me/8801977790245). You can also ask here to talk to a human agent, request a call back, or start a voice or video call from this chat. Support site: https://support.intelligenterp.tech`,
    answer_bn: `IntelligentERP সাপোর্ট: হোয়াটসঅ্যাপ ${WA} (https://wa.me/8801977790245)। এখানে মানব এজেন্টের সাথে কথা বলতে বা কল ব্যাক চাইতে পারেন।` },
  { id: 'erp_login', category: 'Support', question: 'I cannot log in / forgot password / menu missing',
    keywords: ['login', 'log in', 'password', 'forgot', 'reset', 'menu', 'access', 'permission', 'cannot see'],
    answer: `Sign in at https://erp.intelligenterp.tech with your email. Employees see only My Self-Service by default; your administrator grants other menus in Settings > Manage Users > Menu Access. For a password reset ask your company admin, or contact support on WhatsApp ${WA}. Support never asks for your password.` },
  { id: 'erp_about', category: 'Support', question: 'What is IntelligentERP? modules features pricing demo',
    keywords: ['intelligenterp', 'erp', 'modules', 'features', 'price', 'pricing', 'demo', 'trial'],
    answer: `IntelligentERP is a multi-company cloud ERP: HR, attendance, leave, payroll with pay scales, bonus, loans, provident fund, gratuity, EOSB, employee self-service, accounting (vouchers, ledgers, financial statements), POS and ZATCA e-invoicing. For pricing or a demo contact WhatsApp ${WA}.` },
);
writeFileSync(process.argv[2], JSON.stringify(kb, null, 2));
console.log('topics', kb.length);
