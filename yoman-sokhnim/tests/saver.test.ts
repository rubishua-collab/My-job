import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: { id: string; agent: string }[] = [];
let failNext = false;
vi.mock('../lib/db', () => ({
  upsertAccount: vi.fn(async (a: { id: string; agent: string }) => {
    await new Promise((r) => setTimeout(r, 5));
    if (failNext) {
      failNext = false;
      throw new Error('network');
    }
    calls.push({ id: a.id, agent: a.agent });
  }),
  rememberAgent: vi.fn(async () => {}),
  rememberPlayerSubAgents: vi.fn(async () => {}),
}));

import { Saver } from '../lib/saver';
import type { AccountInput } from '../lib/calc';

const acc = (id: string, agent: string): AccountInput => ({
  id,
  agent,
  date: '2026-12-08',
  createdAt: '2026-12-08T10:00:00Z',
  status: 'draft',
  closesMonth: false,
  losers: [],
  winners: [],
  expenses: [],
  partners: [],
});

describe('שמירה אוטומטית', () => {
  beforeEach(() => {
    calls.length = 0;
    failNext = false;
  });

  it('כמה שינויים באותו חשבון = שמירה אחת של הגרסה האחרונה', async () => {
    const s = new Saver(() => {}, 10_000);
    s.queue(acc('a', 'ר'), 'sheet');
    s.queue(acc('a', 'רו'), 'sheet');
    s.queue(acc('a', 'רובי'), 'sheet');
    await s.flush();
    expect(calls).toEqual([{ id: 'a', agent: 'רובי' }]);
  });

  it('לחיצה כפולה על שמירה לא יוצרת שתי רשומות', async () => {
    const s = new Saver(() => {}, 10_000);
    s.queue(acc('a', 'רובי'), 'sheet');
    await Promise.all([s.flush(), s.flush()]);
    expect(calls).toEqual([{ id: 'a', agent: 'רובי' }]);
  });

  it('שינוי שנעשה בחשבון אחד נשמר אליו גם אחרי מעבר לחשבון אחר', async () => {
    const s = new Saver(() => {}, 10_000);
    s.queue(acc('a', 'רובי'), 'sheet');
    s.queue(acc('b', 'דקל'), 'sheet');
    await s.flush();
    expect(calls).toEqual([
      { id: 'a', agent: 'רובי' },
      { id: 'b', agent: 'דקל' },
    ]);
  });

  it('שמירה שנכשלה נשארת בתור ומצליחה בניסיון חוזר', async () => {
    const s = new Saver(() => {}, 10_000);
    failNext = true;
    s.queue(acc('a', 'רובי'), 'sheet');
    await expect(s.flush()).rejects.toThrow();
    expect(s.state).toBe('error');
    expect(s.hasPending('a')).toBe(true);
    await s.flush();
    expect(calls).toEqual([{ id: 'a', agent: 'רובי' }]);
    expect(s.state).toBe('idle');
  });

  it('חשבון ריק לא נשמר', async () => {
    const s = new Saver(() => {}, 10_000);
    s.queue(acc('a', ''), 'sheet');
    await s.flush();
    expect(calls).toEqual([]);
  });
});
