set -e
cd /home/intelligenterp-support/app/backend
TS=$(date +%s)
cp app/data/default_kb.json app/data/default_kb.json.bak.$TS
cp app/main.py app/main.py.bak.$TS
cp app/services/llm_service.py app/services/llm_service.py.bak.$TS
cp .env .env.bak.$TS
python3 - <<'PY'
import json
old=json.load(open('app/data/default_kb.json',encoding='utf-8'))
new=json.load(open('/tmp/erp_kb.json',encoding='utf-8'))
ids={d['id'] for d in new}
merged=new+[d for d in old if d['id'] not in ids and not d['id'].startswith('erp_')]
json.dump(merged,open('app/data/default_kb.json','w',encoding='utf-8'),ensure_ascii=False,indent=2)
print('kb',len(merged))
m=open('app/main.py',encoding='utf-8').read()
m=m.replace('bot_name="Support AI"','bot_name="IntelligentERP Assistant"').replace('brand_title="Customer Assistant"','brand_title="IntelligentERP Support"')
m=m.replace('welcome_message="Hello! I am your AI support assistant. I can help you check orders, delivery times, return policies, or connect you with our human team."','welcome_message="Hello! I am the IntelligentERP support assistant. Ask me about payroll, HR, leave, loans, PF, gratuity, accounting or your login. Chat, voice call, or WhatsApp +880 1977-790245."')
m=m.replace('''            "Track order ORD-1001",
            "Where do you deliver?",
            "How long does delivery take?",
            "What is your return policy?"''','''            "How do I run payroll?",
            "How do I apply for leave?",
            "I cannot see a menu",
            "Contact support on WhatsApp"''')
open('app/main.py','w',encoding='utf-8').write(m)
l=open('app/services/llm_service.py',encoding='utf-8').read()
l=l.replace('customer support AI assistant for an e-commerce store in Bangladesh.','customer support AI assistant for IntelligentERP (https://erp.intelligenterp.tech), a cloud ERP for HR, payroll, benefits and accounting. Human support WhatsApp: +880 1977-790245 (https://wa.me/8801977790245). When you cannot answer, share this WhatsApp number and offer a human agent. Link the relevant /help guide when useful.')
open('app/services/llm_service.py','w',encoding='utf-8').write(l)
PY
grep -q 'erp.intelligenterp.tech' .env || sed -i 's#^ALLOWED_ORIGINS=\(.*\)#ALLOWED_ORIGINS=\1,https://erp.intelligenterp.tech#' .env
grep -q '^WHATSAPP_NUMBER=' .env || echo 'WHATSAPP_NUMBER=+8801977790245' >> .env
systemctl restart customer-support
sleep 4
curl -s http://127.0.0.1:8100/api/v1/widget/config; echo
curl -s -X POST http://127.0.0.1:8100/api/v1/chat -H 'Content-Type: application/json' -d '{"session_id":"t-erp-1","message":"How do I run payroll?","assistant_id":"default"}' | head -c 700; echo
curl -s -X POST http://127.0.0.1:8100/api/v1/chat -H 'Content-Type: application/json' -d '{"session_id":"t-erp-2","message":"whatsapp number?","assistant_id":"default"}' | head -c 400; echo
