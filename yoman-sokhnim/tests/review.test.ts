import { describe, expect, it } from 'vitest';
import { applyAction, BLOCK_MSG, canInsert, fingerprint, normalizeQuestions, progressOf, reviewLines, rowState, type Answer, type Question, type ReviewRow } from '@/lib/review';

const row = (key: string, p: Partial<ReviewRow> = {}): ReviewRow => ({
  key,
  lineId: 'L' + key,
  image: 1,
  player: 'P' + key,
  points: 100,
  kind: 'loser',
  site: 'a.com',
  multiplier: 4,
  sure: true,
  note: null,
  raw: '-100',
  first: { player: 'P' + key, points: 100, kind: 'loser' },
  excluded: false,
  inserted: false,
  reason: null,
  answer: null,
  ...p,
});
const q = (id: string, rowKeys: string[], p: Partial<Question> = {}): Question => ({
  id, n: 1, rowKeys, field: 'f', reason: 'r', text: 't', options: [], status: 'open', answer: null, history: [], note: null, source: 'claude', ...p,
});
const ans = (p: Partial<Answer>): Answer => ({ choice: 'x', action: 'none', text: '', amount: null, imageN: null, scope: 'image', at: '', by: 'u', ...p });

describe('בדיקת Claude – חסימת הכנסה', () => {
  it('שאלה פתוחה חוסמת עם ההודעה המדויקת', () => {
    const rows = [row('1'), row('2')];
    const r = canInsert(rows, [q('a', ['1'])]);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe(BLOCK_MSG);
  });
  it('שאלה כללית (בלי שורות) חוסמת הכול', () => {
    expect(canInsert([row('1')], [q('a', [])]).ok).toBe(false);
  });
  it('שורה לא ודאית בלי שאלה חוסמת', () => {
    expect(canInsert([row('1', { sure: false })], []).ok).toBe(false);
  });
  it('שורה בלי מפסיד/זוכה חוסמת', () => {
    expect(canInsert([row('1', { kind: '' })], []).ok).toBe(false);
  });
  it('החרגה משחררת את החסימה', () => {
    const rows = [row('1', { excluded: true }), row('2')];
    const qs = normalizeQuestions(rows, [q('a', ['1'])]);
    expect(qs[0].status).toBe('excluded');
    expect(canInsert(rows, qs).ok).toBe(true);
  });
  it('תשובה שממתינה לעיבוד (כחול) עדיין חוסמת', () => {
    expect(canInsert([row('1')], [q('a', ['1'], { status: 'processing' })]).ok).toBe(false);
    expect(canInsert([row('1')], [q('a', ['1'], { status: 'clarify' })]).ok).toBe(false);
    expect(canInsert([row('1')], [q('a', ['1'], { status: 'resolved' })]).ok).toBe(true);
  });
  it('אין שורות – אין הכנסה', () => {
    expect(canInsert([row('1', { inserted: true })], []).ok).toBe(false);
  });
});

describe('בדיקת Claude – תשובות', () => {
  it('אישור מסמן ודאי ומחזיר מהחרגה', () => {
    const out = applyAction([row('1', { sure: false, excluded: true })], q('a', ['1']), ans({ action: 'confirm_row' }));
    expect(out.status).toBe('resolved');
    expect(out.rows[0].sure).toBe(true);
    expect(out.rows[0].excluded).toBe(false);
  });
  it('סכום ידני רק לשורה אחת ורק חיובי', () => {
    expect(applyAction([row('1')], q('a', ['1']), ans({ action: 'set_amount', amount: 250 })).rows[0].points).toBe(250);
    expect(applyAction([row('1'), row('2')], q('a', ['1', '2']), ans({ action: 'set_amount', amount: 250 })).status).toBe('processing');
    expect(applyAction([row('1')], q('a', ['1']), ans({ action: 'set_amount', amount: -5 })).status).toBe('processing');
  });
  it('היפוך מפסיד/זוכה', () => {
    expect(applyAction([row('1')], q('a', ['1']), ans({ action: 'flip_kind' })).rows[0].kind).toBe('winner');
  });
  it('תשובה חופשית לא משנה נתונים – ממתינה לעיבוד של Claude', () => {
    const rows = [row('1')];
    const out = applyAction(rows, q('a', ['1']), ans({ action: 'none', text: 'זה בעצם 300' }));
    expect(out.status).toBe('processing');
    expect(out.rows).toEqual(rows);
  });
  it('לא נוגע בשורה שכבר הוכנסה', () => {
    const out = applyAction([row('1', { inserted: true })], q('a', ['1']), ans({ action: 'flip_kind' }));
    expect(out.rows[0].kind).toBe('loser');
  });
});

describe('בדיקת Claude – שורות לחשבון', () => {
  it('מזהה קבוע, בלי מוחרגות ובלי מה שכבר הוכנס, עם נתוני שחקן שמור', () => {
    const rows = [row('1'), row('2', { excluded: true }), row('3', { inserted: true }), row('4', { kind: 'winner', player: 'p4' })];
    const out = reviewLines(rows, [{ name: 'P1', discountPct: 15, commissionPct: 2, subAgent: 'S' }, { name: 'P4', discountPct: null, commissionPct: null, subAgent: null }]);
    expect(out.keys).toEqual(['1', '4']);
    expect(out.losers[0]).toMatchObject({ id: 'L1', player: 'P1', points: 100, multiplier: 4, discountPct: 15, commissionPct: 2, subAgent: 'S' });
    expect(out.winners[0]).toMatchObject({ id: 'L4', player: 'P4' });
    // פעמיים אותן שורות = אותם מזהים (מונע כפילות)
    expect(reviewLines(rows, []).losers[0].id).toBe(out.losers[0].id);
  });
  it('טביעת אצבע משתנה כשהחשבון משתנה ולא תלויה בסדר', () => {
    const a = { losers: [{ id: '1', player: 'a', points: 5 }, { id: '2', player: 'b', points: 6 }], winners: [] };
    const b = { losers: [a.losers[1], a.losers[0]], winners: [] };
    expect(fingerprint(a)).toBe(fingerprint(b));
    expect(fingerprint(a)).not.toBe(fingerprint({ ...a, losers: [{ ...a.losers[0], points: 7 }, a.losers[1]] }));
  });
  it('מד התקדמות', () => {
    const rows = [row('1'), row('2', { excluded: true }), row('3', { sure: false })];
    const p = progressOf(rows, [q('a', ['3']), q('b', ['1'], { status: 'resolved' })]);
    expect(p).toMatchObject({ questions: 2, answered: 1, open: 1, rows: 3, excluded: 1, ready: 1 });
    expect(rowState(rows[2], [])).toBe('question');
  });
});
