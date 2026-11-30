import { test } from 'node:test';
import assert from 'node:assert/strict';
import { totp, verifyTotp, newTotpSecret, hashPassword, verifyPassword } from '../../src/lib/crypto.js';
import { similarity, mappingScore } from '../../src/domain/mapping.js';
import { translate, settleResult } from '../../src/ingest/providers/sportradar-uof.js';
import { buildMarkets, settleResults } from '../../src/ingest/models.js';
import { scoreKey } from '../../src/domain/feed.js';

test('TOTP: RFC 6238 test vector and window', () => {
  // RFC 6238 SHA1 secret "12345678901234567890" → base32
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(totp(secret, 59 * 1000), '287082');
  const s = newTotpSecret();
  assert.ok(verifyTotp(s, totp(s)));
  assert.ok(!verifyTotp(s, '000000') || totp(s) === '000000');
});

test('passwords: scrypt hash verifies only the right password', () => {
  const h = hashPassword('Secret!234');
  assert.ok(verifyPassword('Secret!234', h));
  assert.ok(!verifyPassword('secret!234', h));
});

test('mapping: names + start time → confidence', () => {
  assert.equal(similarity('FC Barcelona', 'Barcelona'), 1);
  assert.ok(similarity('Man Utd', 'Manchester United') > 0.9);
  const a = { home_en: 'Manchester United', away_en: 'West Ham', start_at: '2026-12-01T20:00:00Z' };
  assert.ok(mappingScore(a, { home_en: 'Man Utd', away_en: 'West Ham Utd', start_at: '2026-12-01T20:40:00Z' }) < 0.92, 'time drift → review, not auto');
  assert.ok(mappingScore(a, { home_en: 'Manchester United', away_en: 'West Ham', start_at: '2026-12-01T20:00:00Z' }) >= 0.92);
});

test('UOF: void factors and market status', () => {
  assert.equal(settleResult({ result: '1' }), 'won');
  assert.equal(settleResult({ result: '0', void_factor: '1' }), 'void');
  assert.equal(settleResult({ result: '1', void_factor: '0.5' }), 'half_won');
  const m = translate('<bet_stop event_id="sr:match:9" product="1" timestamp="5" groups="all"/>');
  assert.equal(m.kind, 'bet_stop'); assert.equal(m.uof_id, 'sr:match:9'); assert.equal(m.markets, null);
});

test('demo model: probabilities follow the score, settlement follows the final result', () => {
  const m = { sport: 'soccer', status: 'live', home_he: 'א', away_he: 'ב', rh: 80, ra: 80, score: { home: 0, away: 0 }, clock: { minute: 63 } };
  const before = buildMarkets(m).find((x) => x.key === '1x2').outcomes[0].odds;
  const after = buildMarkets({ ...m, score: { home: 1, away: 0 } }).find((x) => x.key === '1x2').outcomes[0].odds;
  assert.ok(after < before, 'home odds drop after home goal');
  const r = settleResults({ score: { home: 2, away: 1, ht: { home: 0, away: 0 } }, marketKeys: ['1x2', 'ou:2.5', 'btts'] });
  assert.deepEqual(r['1x2'], { 1: 'won', X: 'lost', 2: 'lost' });
  assert.equal(r['ou:2.5'].over, 'won'); assert.equal(r.btts.yes, 'won');
  assert.equal(scoreKey('soccer', { home: 1, away: 0 }), '1:0');
});
