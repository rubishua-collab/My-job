// הפעלה מקומית: שירות הקליטה + שרת ה-API כשני תהליכים נפרדים (כמו בענן)
import { spawn } from 'node:child_process';
const run = (name, file) => {
  const p = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
  const pre = (d) => d.toString().split('\n').filter(Boolean).forEach((l) => console.log(`[${name}] ${l}`));
  p.stdout.on('data', pre); p.stderr.on('data', pre);
  p.on('exit', (c) => { console.log(`[${name}] יצא (${c}) — מפעיל מחדש`); setTimeout(() => run(name, file), 1000); });
  return p;
};
run('ingest', 'src/ingest/service.js');
run('api', 'src/api/server.js');
