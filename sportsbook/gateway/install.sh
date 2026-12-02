#!/usr/bin/env bash
# התקנת שער ה-IP הקבוע על שרת Ubuntu חדש (22.04 / 24.04). מריצים פעם אחת כ-root:
#   nano install.sh      ← מדביקים את כל תוכן הקובץ הזה ושומרים (Ctrl+O, Enter, Ctrl+X)
#   sudo GATEWAY_PASSWORD='<סיסמה ארוכה>' bash install.sh
# הקובץ עצמאי: קוד השער (tifo-gateway.js) כלול בתוכו.
# בסיום: השער מאזין בפורט 8443, עולה מחדש לבד, וחומת האש פתוחה רק לפורט הזה ול-SSH.
set -euo pipefail
: "${GATEWAY_PASSWORD:?חובה להגדיר GATEWAY_PASSWORD (לפחות 24 תווים)}"
case "$GATEWAY_PASSWORD" in *[!A-Za-z0-9]*) echo "הסיסמה: אותיות באנגלית וספרות בלבד (בלי סימנים)"; exit 1;; esac
[ ${#GATEWAY_PASSWORD} -ge 24 ] || { echo "הסיסמה קצרה מ-24 תווים"; exit 1; }
PORT="${GATEWAY_PORT:-8443}"

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
id tifogw >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin tifogw
install -d -o root -g root /opt/tifo-gateway
cat > /opt/tifo-gateway/tifo-gateway.mjs <<'TIFOGW_EOF'
// שער יציאה עם כתובת IP קבועה ל-TifoSports.
// TifoSports מקבל קריאות מכתובת IP אחת בלבד. השרתים ב-Render יוצאים מכמה כתובות משותפות,
// לכן הקריאות לספק עוברות דרך השער הזה, שרץ על שרת קטן עם כתובת קבועה.
//
// אבטחה:
//  • השער מעביר רק חיבור מוצפן (HTTP CONNECT → TLS מקצה לקצה). הוא לא רואה את מפתח ה-API ולא את התוכן.
//  • מותר רק אל api.tifosports.com:443 ו-ws.tifosports.com:443 — לא שער פתוח לאינטרנט.
//  • חובה סיסמת שער (Proxy-Authorization). אפשר גם להגביל לכתובות מקור (ALLOW_CIDRS).
//  • ניסיונות כושלים חוזרים מאותה כתובת — חסימה ל-10 דקות.
// הפעלה: GATEWAY_PASSWORD=<סיסמה ארוכה> node tifo-gateway.js   (Node 18+, בלי חבילות)
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';

const PORT = Number(process.env.GATEWAY_PORT || 8443);
const USER = process.env.GATEWAY_USER || 'orbet';
const PASS = process.env.GATEWAY_PASSWORD || '';
const ALLOW = new Set((process.env.ALLOW_HOSTS || 'api.tifosports.com:443,ws.tifosports.com:443').split(',').map((s) => s.trim().toLowerCase()));
const CIDRS = (process.env.ALLOW_CIDRS || '').split(',').map((s) => s.trim()).filter(Boolean);
if (PASS.length < 24) { console.error('GATEWAY_PASSWORD חייבת להיות לפחות 24 תווים'); process.exit(1); }

const expected = Buffer.from('Basic ' + Buffer.from(`${USER}:${PASS}`).toString('base64'));
const fails = new Map(); // ip → { n, until }
const log = (...a) => console.log(new Date().toISOString(), ...a);

function ipInCidr(ip, cidr) {
  const [base, bits = '32'] = cidr.split('/');
  const toInt = (x) => x.split('.').reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
  if (!net.isIPv4(ip) || !net.isIPv4(base)) return ip === base;
  const mask = Number(bits) === 0 ? 0 : (~0 << (32 - Number(bits))) >>> 0;
  return (toInt(ip) & mask) === (toInt(base) & mask);
}
const clientIp = (sock) => String(sock.remoteAddress || '').replace(/^::ffff:/, '');

const server = http.createServer((req, res) => {
  if (req.url === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
  res.writeHead(405); res.end();
});

server.on('connect', (req, sock, head) => {
  const ip = clientIp(sock);
  const deny = (code, why) => { sock.end(`HTTP/1.1 ${code}\r\nConnection: close\r\n\r\n`); log('deny', ip, req.url, why); };
  const f = fails.get(ip);
  if (f && f.until > Date.now()) return deny('429 Too Many Requests', 'blocked');
  if (CIDRS.length && !CIDRS.some((c) => ipInCidr(ip, c))) return deny('403 Forbidden', 'source not allowed');
  const got = Buffer.from(String(req.headers['proxy-authorization'] || ''));
  if (got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) {
    const cur = fails.get(ip) || { n: 0, until: 0 };
    cur.n++; if (cur.n >= 20) { cur.until = Date.now() + 10 * 60e3; cur.n = 0; }
    fails.set(ip, cur);
    return deny('407 Proxy Authentication Required', 'bad auth');
  }
  const target = String(req.url || '').toLowerCase();
  if (!ALLOW.has(target)) return deny('403 Forbidden', `target ${target} not allowed`);
  const [host, port] = target.split(':');
  const up = net.connect(Number(port), host, () => {
    sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head?.length) up.write(head);
    up.pipe(sock); sock.pipe(up);
  });
  const t0 = Date.now();
  up.setKeepAlive(true, 30000); sock.setKeepAlive(true, 30000);
  up.on('error', (e) => { log('upstream error', target, e.code || e.message); sock.destroy(); });
  sock.on('error', () => up.destroy());
  sock.on('close', () => { up.destroy(); log('closed', ip, target, `${Math.round((Date.now() - t0) / 1000)}s`); });
  log('open', ip, target);
});

server.listen(PORT, () => log(`tifo-gateway מאזין בפורט ${PORT} · יעדים: ${[...ALLOW].join(', ')}${CIDRS.length ? ` · מקורות: ${CIDRS.join(', ')}` : ''}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
TIFOGW_EOF
chmod 0644 /opt/tifo-gateway/tifo-gateway.mjs
umask 077
cat > /etc/tifo-gateway.env <<EOF
GATEWAY_PORT=${PORT}
GATEWAY_USER=${GATEWAY_USER:-orbet}
GATEWAY_PASSWORD=${GATEWAY_PASSWORD}
ALLOW_CIDRS=${ALLOW_CIDRS:-}
EOF
chmod 600 /etc/tifo-gateway.env
cat > /etc/systemd/system/tifo-gateway.service <<EOF
[Unit]
Description=TifoSports fixed-IP gateway
After=network-online.target
Wants=network-online.target

[Service]
EnvironmentFile=/etc/tifo-gateway.env
ExecStart=$(command -v node) /opt/tifo-gateway/tifo-gateway.mjs
User=tifogw
Restart=always
RestartSec=2
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now tifo-gateway
if command -v ufw >/dev/null; then ufw allow OpenSSH; ufw allow "${PORT}/tcp"; ufw --force enable; fi
sleep 1
curl -fsS "http://127.0.0.1:${PORT}/healthz" && echo " — השער פעיל"
echo "כתובת ה-IP הציבורית של השרת (להזין ב-TifoSports): $(curl -fsS https://api.ipify.org || hostname -I | awk '{print $1}')"
