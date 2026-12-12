import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { id: string; base: number | null; reason?: string }[] = [];
let server: Record<string, number> = {};
let failNext: Error | null = null;

vi.mock('@/lib/db', () => {
  class ConflictError extends Error {
    constructor(public deleted: boolean) {
      super(deleted ? 'deleted' : 'conflict');
    }
  }
  return {
    ConflictError,
    rememberAgent: async () => {},
    rememberPlayerSubAgents: async () => {},
    saveAccount: async (a: { id: string }, _s: string, base: number | null, reason?: string) => {
      calls.push({ id: a.id, base, reason });
      if (failNext) {
        const e = failNext;
        failNext = null;
        throw e;
      }
      const cur = server[a.id];
      if (cur === undefined && base !== null && base !== 0) throw new ConflictError(true);
      if (cur !== undefined && base !== null && base !== cur) throw new ConflictError(false);
      server[a.id] = (cur ?? 0) + 1;
      return server[a.id];
    },
  };
});

const store: Record<string, string> = {};
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => void (store[k] = v),
  removeItem: (k: string) => void delete store[k],
  clear: () => {},
  key: () => null,
  length: 0,
};

const { Saver } = await import('@/lib/saver');
const acc = (id: string, points: number, version?: number) => ({
  id, agent: 'א', date: '2026-12-12', createdAt: '', status: 'draft' as const, closesMonth: false, version,
  losers: [{ id: 'l', player: 'p', points }], winners: [], expenses: [], partners: [],
});

beforeEach(() => {
  calls.length = 0;
  server = {};
  failNext = null;
  for (const k of Object.keys(store)) delete store[k];
});

describe('שמירה – שלב 6', () => {
  it('חשבון חדש ואז עדכון: הגרסה עולה ואין התנגשות', async () => {
    const s = new Saver(() => {});
    s.queue(acc('a', 1), 'sh');
    await s.flush();
    s.queue(acc('a', 2), 'sh');
    await s.flush();
    expect(calls.map((c) => c.base)).toEqual([0, 1]);
    expect(s.state).toBe('idle');
    expect(store['yoman.unsaved.v1']).toBeUndefined();
  });

  it('משתמש אחר שמר בינתיים – לא דורסים, מצב התנגשות, השינוי נשמר במכשיר', async () => {
    server.a = 3;
    const s = new Saver(() => {});
    s.queue(acc('a', 9, 3), 'sh');
    server.a = 4; // מישהו אחר שמר
    await expect(s.flush()).rejects.toThrow();
    expect(s.state).toBe('conflict');
    expect(server.a).toBe(4);
    expect(JSON.parse(store['yoman.unsaved.v1']).a.job.acc.losers[0].points).toBe(9);
    // עריכה נוספת בזמן ההתנגשות לא נשלחת
    s.queue(acc('a', 10, 3), 'sh');
    await expect(s.flush()).rejects.toThrow();
    expect(calls.length).toBe(1);
  });

  it('בחירה "שמור את שלי" שולחת בלי בדיקת גרסה; "טען עדכני" מוותר', async () => {
    server.a = 1;
    const s = new Saver(() => {});
    s.queue(acc('a', 5, 1), 'sh');
    server.a = 2;
    await s.flush().catch(() => {});
    await s.resolve('a', 'mine');
    expect(calls.at(-1)!.base).toBeNull();
    expect(s.state).toBe('idle');

    server.b = 1;
    s.queue(acc('b', 5, 1), 'sh');
    server.b = 2;
    await s.flush().catch(() => {});
    await s.resolve('b', 'theirs');
    expect(s.state).toBe('idle');
    expect(s.hasPending()).toBe(false);
  });

  it('כישלון רשת: הנתונים נשארים בתור ובמכשיר, ושחזור אחרי רענון שולח אותם', async () => {
    const s = new Saver(() => {});
    failNext = new Error('network');
    s.queue(acc('a', 7), 'sh');
    await expect(s.flush()).rejects.toThrow('network');
    expect(s.state).toBe('error');
    expect(store['yoman.unsaved.v1']).toBeTruthy();
    // "רענון": מנוע שמירה חדש
    const s2 = new Saver(() => {});
    const rec = s2.recover('sh');
    expect(rec.map((a) => a.id)).toEqual(['a']);
    expect(s2.recover('other')).toEqual([]);
    await s2.flush();
    expect(server.a).toBe(1);
    expect(store['yoman.unsaved.v1']).toBeUndefined();
  });

  it('חשבון שנטען מחדש בגרסה חדשה יותר – העריכה מבוססת עליו', async () => {
    server.a = 5;
    const s = new Saver(() => {});
    s.queue(acc('a', 1, 4), 'sh'); // נפתח בגרסה 4, בינתיים 5
    await s.flush().catch(() => {});
    expect(s.state).toBe('conflict');
    await s.resolve('a', 'theirs');
    s.queue(acc('a', 2, 5), 'sh'); // נפתח מחדש בגרסה 5
    await s.flush();
    expect(calls.at(-1)!.base).toBe(5);
  });

  it('סיבה לגרסה לפני פעולה משמעותית', async () => {
    const s = new Saver(() => {});
    s.markReason('a', 'לפני הכנסה מבדיקת Claude');
    s.queue(acc('a', 1), 'sh');
    await s.flush();
    expect(calls[0].reason).toBe('לפני הכנסה מבדיקת Claude');
    s.queue(acc('a', 2), 'sh');
    await s.flush();
    expect(calls[1].reason).toBeUndefined();
  });

  it('חשבון שנמחק בכוונה לא נשמר שוב', async () => {
    const s = new Saver(() => {});
    s.queue(acc('a', 1), 'sh');
    s.drop('a');
    await s.flush();
    expect(calls.length).toBe(0);
  });
});
