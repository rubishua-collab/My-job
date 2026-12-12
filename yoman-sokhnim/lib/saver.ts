/**
 * שמירה אוטומטית.
 * כל שינוי נכנס לתור לפי מזהה החשבון שבו נעשה – כך שמירה שמסתיימת אחרי מעבר
 * לחשבון אחר עדיין נכתבת לרשומה הנכונה. אותו מזהה = אותה רשומה (אין כפילויות).
 */
import type { AccountInput } from './calc';
import { rememberAgent, rememberPlayerSubAgents, upsertAccount } from './db';

export type SaveState = 'idle' | 'pending' | 'saving' | 'error';

interface Job {
  acc: AccountInput;
  sheetId: string;
}

export function isEmptyAccount(a: AccountInput): boolean {
  return !a.agent.trim() && a.losers.length === 0 && a.winners.length === 0 && a.expenses.length === 0 && a.partners.length === 0;
}

export class Saver {
  private pending = new Map<string, Job>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  state: SaveState = 'idle';
  error: string | null = null;
  lastSavedAt: Date | null = null;
  constructor(
    private onChange: () => void,
    private delay = 800,
  ) {}

  private set(s: SaveState, err: string | null = null) {
    this.state = s;
    this.error = err;
    this.onChange();
  }

  queue(acc: AccountInput, sheetId: string) {
    if (isEmptyAccount(acc)) return;
    this.pending.set(acc.id, { acc, sheetId });
    if (this.state !== 'saving') this.set('pending');
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.flush().catch(() => {});
    }, this.delay);
  }

  hasPending(id?: string) {
    return id ? this.pending.has(id) : this.pending.size > 0;
  }

  /** שומר עכשיו את כל מה שממתין. נזרקת שגיאה אם השמירה נכשלה (הנתונים נשארים בתור). */
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.running) {
      try {
        await this.running;
      } catch {
        /* ננסה שוב למטה */
      }
    }
    if (this.pending.size === 0) {
      if (this.state !== 'error') this.set('idle');
      return;
    }
    const jobs = [...this.pending.values()];
    this.pending.clear();
    this.set('saving');
    this.running = (async () => {
      for (let i = 0; i < jobs.length; i++) {
        const { acc, sheetId } = jobs[i];
        try {
          await upsertAccount(acc, sheetId);
          if (acc.partners.length) await rememberAgent(sheetId, acc.agent, acc.partners);
          const pairs = [...acc.losers, ...acc.winners]
            .filter((l) => l.player.trim() && l.subAgent)
            .map((l) => ({ name: l.player.trim(), subAgent: l.subAgent as string }));
          const uniq = [...new Map(pairs.map((p) => [p.name, p])).values()];
          await rememberPlayerSubAgents(sheetId, uniq);
        } catch (e) {
          // מחזירים לתור את מה שלא נשמר (אלא אם כבר יש גרסה חדשה יותר)
          for (const j of jobs.slice(i)) if (!this.pending.has(j.acc.id)) this.pending.set(j.acc.id, j);
          throw e;
        }
      }
    })();
    try {
      await this.running;
      this.lastSavedAt = new Date();
      this.set(this.pending.size ? 'pending' : 'idle');
    } catch (e) {
      this.set('error', e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      this.running = null;
    }
    if (this.pending.size) return this.flush();
  }
}
