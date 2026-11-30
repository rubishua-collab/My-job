// הפצת עדכונים בין שירות הקליטה לשרתי ה-API דרך LISTEN/NOTIFY של PostgreSQL.
// כך כמה מופעי API יכולים לרוץ במקביל, וכולם מקבלים כל עדכון.
import pg from 'pg';
import { config, pgOptions } from '../lib/config.js';
import { pool } from './pool.js';

const CHANNEL = 'orbet_bus';

export async function publish(msg, client = pool) {
  const text = JSON.stringify(msg);
  if (Buffer.byteLength(text) < 7500) {
    await client.query('SELECT pg_notify($1, $2)', [CHANNEL, text]);
  } else {
    const r = await client.query('INSERT INTO bus_payloads(payload) VALUES ($1) RETURNING id', [text]);
    await client.query('SELECT pg_notify($1, $2)', [CHANNEL, JSON.stringify({ __ref: r.rows[0].id })]);
  }
}

export async function subscribe(onMessage) {
  let client;
  const connect = async () => {
    client = new pg.Client(pgOptions());
    client.on('error', () => {});
    client.on('end', () => setTimeout(() => connect().catch(() => {}), 1000));
    await client.connect();
    client.on('notification', async (n) => {
      try {
        let m = JSON.parse(n.payload);
        if (m.__ref) m = (await pool.query(`SELECT payload FROM bus_payloads WHERE id=$1`, [m.__ref])).rows[0]?.payload;
        if (m) onMessage(m);
      } catch (e) { console.error('[bus]', e.message); }
    });
    await client.query(`LISTEN ${CHANNEL}`);
  };
  await connect();
  return () => client.end();
}
