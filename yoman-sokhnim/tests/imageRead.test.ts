import { describe, it, expect } from 'vitest';
import { calcLoser, DEFAULT_SETTINGS } from '../lib/calc';
import { ReadResultSchema, rowsToLines, toReviewRows, type ReadResult } from '../lib/imageRead';

const result: ReadResult = {
  rows: [
    { image: 4, player: ' Moshe12 ', value: 1000, outcome: 'lost', sure: true, note: null },
    { image: 5, player: 'dani', value: 250.5, outcome: 'won', sure: true, note: null },
    { image: 5, player: 'x?', value: 80, outcome: 'unclear', sure: true, note: 'הצבע לא ברור' },
  ],
  questions: ['האם העמודה האחרונה היא רווח השחקן?'],
};
const images = [
  { site: 'Simbet777.com', multiplier: 4 },
  { site: '50bet.net', multiplier: 2 },
];

describe('קריאה מתמונה', () => {
  it('הסכמה מקבלת תשובה תקינה', () => {
    expect(ReadResultSchema.parse(result)).toEqual(result);
  });

  it('לכל שורה האתר ו"פי כמה" של התמונה שלה (גם בקבוצה שנייה)', () => {
    const rows = toReviewRows(result, images, 3, 'b3'); // תמונות 4–5
    expect(rows.map((r) => [r.player, r.site, r.multiplier, r.kind, r.sure])).toEqual([
      ['Moshe12', 'Simbet777.com', 4, 'loser', true],
      ['dani', '50bet.net', 2, 'winner', true],
      ['x?', '50bet.net', 2, '', false],
    ]);
  });

  it('שחקן שמור ממלא הנחה, עמלה וסוכן משנה; שורה לא ברורה לא נכנסת', () => {
    const rows = toReviewRows(result, images, 3, 'b3');
    let n = 0;
    const { losers, winners, skipped } = rowsToLines(rows, [{ name: 'moshe12', discountPct: 25, commissionPct: 10, subAgent: 'אבי' }], () => `id${++n}`);
    expect(skipped).toBe(1);
    expect(losers).toEqual([
      { id: 'id1', player: 'moshe12', site: 'Simbet777.com', points: 1000, multiplier: 4, amount: null, subAgent: 'אבי', discountPct: 25, commissionPct: 10 },
    ]);
    expect(winners[0]).toMatchObject({ player: 'dani', points: 250.5, multiplier: 2, subAgent: null });
    // 1,000 × 4 = 4,000, הנחה 25% = 3,000, עמלה 10% = 300 → 2,700
    expect(calcLoser(losers[0], { ...DEFAULT_SETTINGS }).net).toBe(2700);
  });

  it('שורה שבוטל לה הסימון לא נכנסת', () => {
    const rows = toReviewRows(result, images, 3, 'b3').map((r) => ({ ...r, include: r.player === 'dani' }));
    const { losers, winners } = rowsToLines(rows, [], () => 'id');
    expect(losers).toHaveLength(0);
    expect(winners).toHaveLength(1);
  });
});
