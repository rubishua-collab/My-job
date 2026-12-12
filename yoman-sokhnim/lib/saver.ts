/**
 * שמירה אוטומטית.
 * כל שינוי נכנס לתור לפי מזהה החשבון שבו נעשה – כך שמירה שמסתיימת אחרי מעבר
 * לחשבון אחר עדיין נכתבת לרשומה הנכונה. אותו מזהה = אותה רשומה (אין כפילויות).
 *
 * שלב 6:
 * - כל שמירה נשלחת עם מספר הגרסה שהעריכה התבססה עליה. אם מישהו אחר שמר בינתיים –
 *   השמירה נעצרת (לא דורסים) והמשתמש בוחר מה לעשות.
 * - מה שעוד לא נשמר נשמר גם במכשיר (localStorage), כך שרענון או סגירה לא מאבדים נתונים.
 */
import type { AccountInput } from './calc';
import { ConflictError, rememberAgent, rememberPlayerSubAgents, saveAccount } from './db';

/** idle=הכל שמור · pending/offline=ממתין לסנכרון · saving=שומר · error/conflict=נכשל */
export type SaveState = 'idle' | 'pending' | 'saving' | 'offline' | 'error' | 'conflict';

interface Job {
  acc: AccountInput;
  sheetId: string;
  reason?: string;
}

const LS_KEY = 'yoman.unsaved.v1';

export function isEmptyAccount(a: AccountInput): boolean {
  return !a.agent.trim() && a.losers.length === 0 && a.winners.length === 0 && a.expenses.length === 0 && a.partners.length === 0;
}

type Stored = Record<string, { job: Job; base: number | null }>;

function readStore(): Stored {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || '{}') as Stored;
  } catch {
    return {};
  }
}

export class Saver {
  private pending = new Map<string, Job>();
  /** חשבונות שנעצרו כי מישהו אחר שינה/מחק אותם */
  conflicts = new Map<string, Job & { deleted: boolean }>();
  /** הגרסה שהעריכה מבוססת עליה, לכל חשבון. null = לשמור בכל זאת (אחרי בחירת המשתמש). */
  private bases = new Map<string, number | null>();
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

  /** שומר במכשיר את כל מה שעוד לא אושר על ידי השרת */
  private persist() {
    try {
      const out: Stored = {};
      for (const [id, job] of [...this.pending, ...this.conflicts]) out[id] = { job: { acc: job.acc, sheetId: job.sheetId, reason: job.reason }, base: this.bases.get(id) ?? null };
      if (Object.keys(out).length) localStorage.setItem(LS_KEY, JSON.stringify(out));
      else localStorage.removeItem(LS_KEY);
    } catch {
      /* אין אחסון במכשיר – ממשיכים בלי */
    }
  }

  private noteBase(acc: AccountInput) {
    const known = this.bases.get(acc.id);
    const v = acc.version ?? 0;
    // חשבון שנטען מחדש מהשרת בגרסה חדשה יותר – העריכה מבוססת עליו
    if (known === undefined || (known !== null && v > known)) this.bases.set(acc.id, v);
  }

  queue(acc: AccountInput, sheetId: string, reason?: string) {
    if (isEmptyAccount(acc)) return;
    this.noteBase(acc);
    const prev = this.pending.get(acc.id) ?? this.conflicts.get(acc.id);
    const job: Job = { acc, sheetId, reason: reason ?? prev?.reason };
    if (this.conflicts.has(acc.id)) {
      // עדיין בהתנגשות: שומרים את העריכה בצד עד שהמשתמש יבחר
      this.conflicts.set(acc.id, { ...job, deleted: this.conflicts.get(acc.id)!.deleted });
      this.persist();
      return;
    }
    this.pending.set(acc.id, job);
    this.persist();
    if (this.state !== 'saving' && this.state !== 'conflict') this.set('pending');
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.flush().catch(() => {});
    }, this.delay);
  }

  /** סיבה לגרסה (לפני פעולה משמעותית) לשמירה הבאה של החשבון */
  markReason(id: string, reason: string) {
    const j = this.pending.get(id);
    if (j) j.reason = reason;
    else this.reasons.set(id, reason);
  }
  private reasons = new Map<string, string>();

  hasPending(id?: string) {
    return id ? this.pending.has(id) || this.conflicts.has(id) : this.pending.size > 0 || this.conflicts.size > 0;
  }

  /** החשבון נמחק בכוונה – לא לשמור אותו */
  drop(id: string) {
    this.pending.delete(id);
    this.conflicts.delete(id);
    this.bases.delete(id);
    this.persist();
    if (!this.conflicts.size && this.state === 'conflict') this.set(this.pending.size ? 'pending' : 'idle');
  }

  /** מחזיר עבודות שלא נשמרו לפני רענון/סגירה של הדף הזה, ומכניס אותן לתור */
  recover(sheetId: string): AccountInput[] {
    const st = readStore();
    const out: AccountInput[] = [];
    for (const [id, { job, base }] of Object.entries(st)) {
      if (job.sheetId !== sheetId || this.pending.has(id)) continue;
      this.bases.set(id, base);
      this.pending.set(id, job);
      out.push(job.acc);
    }
    if (out.length) this.set('pending');
    return out;
  }

  /** החלטת המשתמש בהתנגשות: mine = לשמור את השינויים שלי (הגרסה של השני נשמרת בהיסטוריה); theirs = לוותר על שלי */
  async resolve(id: string, choice: 'mine' | 'theirs') {
    const c = this.conflicts.get(id);
    if (!c) return;
    this.conflicts.delete(id);
    if (choice === 'mine') {
      this.bases.set(id, c.deleted ? 0 : null);
      this.pending.set(id, { acc: { ...c.acc }, sheetId: c.sheetId, reason: c.reason });
      this.persist();
      this.set('pending');
      await this.flush();
    } else {
      this.bases.delete(id);
      this.persist();
      this.set(this.conflicts.size ? 'conflict' : this.pending.size ? 'pending' : 'idle');
    }
  }

  /** שומר עכשיו את כל מה שממתין. נזרקת שגיאה אם השמירה נכשלה (הנתונים נשארים בתור ובמכשיר). */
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
    if (this.conflicts.size) {
      this.set('conflict', [...this.conflicts.values()][0].deleted ? new ConflictError(true).message : new ConflictError(false).message);
      throw new ConflictError([...this.conflicts.values()][0].deleted);
    }
    if (this.pending.size === 0) {
      if (this.state !== 'error' && this.state !== 'offline') this.set('idle');
      return;
    }
    const jobs = [...this.pending.values()];
    this.pending.clear();
    this.set('saving');
    let conflict: ConflictError | null = null;
    this.running = (async () => {
      for (let i = 0; i < jobs.length; i++) {
        const { acc, sheetId } = jobs[i];
        const reason = jobs[i].reason ?? this.reasons.get(acc.id);
        try {
          const base = this.bases.has(acc.id) ? this.bases.get(acc.id)! : (acc.version ?? 0);
          const v = await saveAccount(acc, sheetId, base, reason);
          this.bases.set(acc.id, v);
          this.reasons.delete(acc.id);
          if (acc.partners.length) await rememberAgent(sheetId, acc.agent, acc.partners);
          const pairs = [...acc.losers, ...acc.winners]
            .filter((l) => l.player.trim() && l.subAgent)
            .map((l) => ({ name: l.player.trim(), subAgent: l.subAgent as string }));
          const uniq = [...new Map(pairs.map((p) => [p.name, p])).values()];
          await rememberPlayerSubAgents(sheetId, uniq);
        } catch (e) {
          if (e instanceof ConflictError) {
            // לא דורסים: עוצרים את החשבון הזה וממשיכים לשמור את השאר
            const newer = this.pending.get(acc.id);
            this.pending.delete(acc.id);
            this.conflicts.set(acc.id, { ...(newer ?? jobs[i]), deleted: e.deleted });
            conflict = e;
            continue;
          }
          // מחזירים לתור את מה שלא נשמר (אלא אם כבר יש גרסה חדשה יותר)
          for (const j of jobs.slice(i)) if (!this.pending.has(j.acc.id)) this.pending.set(j.acc.id, j);
          throw e;
        }
      }
    })();
    try {
      await this.running;
      this.persist();
      if (conflict) {
        this.set('conflict', (conflict as ConflictError).message);
        throw conflict;
      }
      this.lastSavedAt = new Date();
      this.set(this.pending.size ? 'pending' : 'idle');
    } catch (e) {
      this.persist();
      if (e instanceof ConflictError) throw e;
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      this.set(offline ? 'offline' : 'error', offline ? 'אין חיבור לאינטרנט. השינויים שמורים במכשיר ויישלחו כשהחיבור יחזור.' : e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      this.running = null;
    }
    if (this.pending.size) return this.flush();
  }
}
