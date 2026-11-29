set -e
cd /home/suparggbd/app/backend
cp app/services/projects.py /root/backups/projects.py.pre-paylatershop
python3 - <<'PY'
import re
p="app/services/projects.py"
s=open(p,encoding="utf-8").read()
if '"paylatershop"' not in s:
    entry='''    "paylatershop": {
        "name": "Pay Later Shop",
        "domain": "paylatershop.arggbd.com",
        "brand_title": "Pay Later Shop Support",
        "brand_title_bn": "পে লেটার শপ সাপোর্ট",
        "welcome": "Assalamu Alaikum! Welcome to Pay Later Shop support. Ask me about POS sales, purchases, stock, accounts, payroll or your login.",
        "welcome_bn": "আসসালামু আলাইকুম! পে লেটার শপ সাপোর্টে স্বাগতম। POS বিক্রি, ক্রয়, স্টক, হিসাব, বেতন বা লগইন নিয়ে জিজ্ঞেস করুন।",
        "prompts": ["How do I make a POS sale?", "How do I add a product?", "How do I add an employee?", "I forgot my password"],
        "prompts_bn": ["কীভাবে POS-এ বিক্রি করব?", "কীভাবে পণ্য যোগ করব?", "কীভাবে কর্মচারী যোগ করব?", "পাসওয়ার্ড ভুলে গেছি"],
        "voice_greeting": "Hello, you are speaking with the Pay Later Shop AI assistant. I can help with sales, purchases, stock, accounts and payroll. Say agent at any time to reach a person.",
        "voice_greeting_bn": "আসসালামু আলাইকুম, পে লেটার শপের এআই সহকারী বলছি। বিক্রি, ক্রয়, স্টক, হিসাব বা বেতন নিয়ে সাহায্য করতে পারি। যেকোনো সময় এজেন্ট বললে একজন প্রতিনিধির সাথে কথা বলতে পারবেন।",
    },
'''
    crlf="\r\n" in s; s=s.replace("\r\n","\n")
    s=re.sub(r"\n}\n\n\ndef project_info","\n"+entry+"}\n\n\ndef project_info",s,count=1)
    assert '"paylatershop"' in s
    if crlf: s=s.replace("\n","\r\n")
    open(p,"w",encoding="utf-8",newline="").write(s)
print("ok")
PY
grep -q 'value="paylatershop"' ../agent/index.html || sed -i 's#<option value="marketplace">Marketplace (marketplace.arggbd.com)</option>#<option value="marketplace">Marketplace (marketplace.arggbd.com)</option><option value="paylatershop">Pay Later Shop (paylatershop.arggbd.com)</option>#' ../agent/index.html
systemctl restart customer-support
sleep 4
curl -s "http://127.0.0.1:8100/api/v1/widget/config?assistant_id=paylatershop" | head -c 160; echo
