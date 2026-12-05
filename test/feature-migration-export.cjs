// חבילת העברה: בעלים בלבד, קישורי גובים עם טוקן, משתמשים בלי סיסמאות, בלי סודות בקבצים
const assert = require('assert');
const { spawn, execSync } = require('child_process'); const fs = require('fs'), os = require('os'), path = require('path');
const PORT = +process.env.PORT_T || 8975, U = 'http://localhost:' + PORT, D = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'));
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: '/home/user/My-job', env: { ...process.env, DATA_DIR: D, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' } });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  try {
    const lr = await fetch(U + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'owner', password: 'Owner-pass-1' }) });
    const ck = lr.headers.get('set-cookie').split(';')[0]; const H = { cookie: ck, 'Content-Type': 'application/json' };
    const api = async (m, u, b) => { const r = await fetch(U + u, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined }); return r.json(); };
    (JSON.stringify(await api('POST', '/api/users', { username: 'dana', name: 'דנה', role: 'collector', collector_name: 'דנה', password: 'Collector-pass-9' })).slice(0, 80));
    const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: '2026-12-05', opId: 'w1' });
    (JSON.stringify(await api('POST', '/api/clinks', { workId: W, c: 'דנה' })));
    (JSON.stringify(await api('POST', '/api/clinks', { c: 'דנה', perm: true })).slice(0, 200));
    const r = await fetch(U + '/api/migration/package', { headers: H }); assert.strictEqual(r.status, 200); assert.strictEqual(r.headers.get('content-type'), 'application/zip');
    const buf = Buffer.from(await r.arrayBuffer()); const z = path.join(D, 'p.zip'); fs.writeFileSync(z, buf);
    execSync(`cd ${D} && unzip -o -q p.zip -d out`); const L = fs.readFileSync(D + '/out/collector-links.csv', 'utf8'), Us = fs.readFileSync(D + '/out/users.csv', 'utf8'); assert.ok(/coll\.html\?k=/.test(L) && L.includes('דנה'), L); assert.ok(Us.includes('dana') && Us.includes('גובה'), Us);
    const B = JSON.parse(fs.readFileSync(D + '/out/' + fs.readdirSync(D + '/out').find(f => f.startsWith('yoman-app-backup')), 'utf8')); assert.strictEqual(B.format, 'yoman-app-backup'); assert.ok(B.collections.clinks.length === 2);
    assert.ok(JSON.parse(fs.readFileSync(D + '/out/reconciliation.json', 'utf8')).ok);
    assert.strictEqual(execSync(`grep -rlE "pass_hash|token_hash|Owner-pass|Collector-pass|p256dh" ${D}/out || true`).toString(), '');
    const nl = await fetch(U + '/api/migration/package'); assert.strictEqual(nl.status, 401); console.log('5/5 עברו');
  } catch (e) { console.error('✗', e.message); process.exitCode = 1; } finally { srv.kill(); }
})();
