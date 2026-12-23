#!/bin/bash
# نسخة التجربة: سيرفر محلي على 8090 + نفق Cloudflare سريع (مجاني، من غير حساب).
# البيات في /workspace/samra/data/trial.db — بيانات وهمية، والدفع الحقيقي متوقف.
cd /workspace/samra
export SAMRA_DB=/workspace/samra/data/trial.db
export SAMRA_TRIAL=1
export PORT=8090
pkill -f "node src/server.js" 2>/dev/null
sleep 1
setsid nohup node src/server.js > /tmp/trial.log 2>&1 < /dev/null &
sleep 2
if ! pgrep -f "cloudflared tunnel --url http://localhost:8090" > /dev/null; then
  setsid nohup /workspace/samra/bin/cloudflared tunnel --url http://localhost:8090 --no-autoupdate > /tmp/cf.log 2>&1 < /dev/null &
  sleep 10
fi
grep -o "https://[a-z0-9-]*\.trycloudflare\.com" /tmp/cf.log | head -1
