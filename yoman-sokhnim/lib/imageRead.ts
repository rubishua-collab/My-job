/**
 * קריאה מתמונה: הסכמה שהשרת מחזיר, והפיכת השורות שנקראו לשורות בחשבון.
 * בלי קריאות רשת – קובץ טהור שאפשר לבדוק.
 */
import { z } from 'zod';
import type { LoserLine, WinnerLine } from './calc';

/** מה Claude מחזיר לכל תמונה. */
export const ReadResultSchema = z.object({
  rows: z.array(
    z.object({
      image: z.number().describe('מספר התמונה, מ-1'),
      player: z.string().describe('שם המשתמש של השחקן בדיוק כפי שכתוב בתמונה'),
      value: z.number().describe('גודל התוצאה כמספר חיובי, בלי סימן, כפי שמופיע בטבלה'),
      outcome: z.enum(['lost', 'won', 'unclear']).describe('lost = השחקן הפסיד (רווח לבית), won = השחקן זכה'),
      sure: z.boolean().describe('false אם השם או המספר לא קריאים בוודאות'),
      note: z.string().nullable().describe('הערה קצרה בעברית כשמשהו לא ברור, אחרת null'),
    }),
  ),
  questions: z.array(z.string()).describe('שאלות בעברית למשתמש על דברים לא ברורים'),
});
export type ReadResult = z.infer<typeof ReadResultSchema>;

export const SYSTEM_PROMPT = `אתה קורא צילומי מסך של טבלאות תוצאות מאתרי הימורים, עבור מנהל חשבונות של סוכנים.
לכל שורת שחקן בטבלה החזר את שם המשתמש בדיוק כפי שהוא כתוב (אותיות, ספרות, אותיות גדולות/קטנות), ואת התוצאה שלו.
- value: גודל התוצאה כמספר חיובי, כפי שהוא מופיע (נקודות). אל תכפיל ואל תחשב הנחות.
- outcome: האם השחקן הפסיד (lost, רווח לבית) או זכה (won). בדרך כלל מספר שלילי או אדום בעמודת רווח/הפסד של השחקן = השחקן הפסיד. קבע לפי כותרות העמודות והצבעים. אם אי אפשר לדעת – unclear.
- דלג על שורות סיכום (סה"כ/Total), כותרות ושורות ריקות. שחקן עם תוצאה 0 – דלג.
- אם שם או מספר לא קריא בוודאות: sure=false והסבר קצר ב-note.
- אל תמציא שורות. אם משהו לא ברור – שאל ב-questions, בעברית פשוטה וקצרה.`;

export interface ReadRow {
  key: string;
  include: boolean;
  player: string;
  points: number | null;
  kind: 'loser' | 'winner' | '';
  site: string;
  multiplier: number;
  sure: boolean;
  note: string | null;
}

export interface SavedPlayer {
  name: string;
  discountPct: number | null;
  commissionPct: number | null;
  subAgent: string | null;
}

/** שורה שנקראה → שורה לבדיקה, לפי האתר ו"פי כמה" שנבחרו לתמונה. */
export function toReviewRows(
  result: ReadResult,
  images: { site: string; multiplier: number }[],
  imageOffset: number,
  keyPrefix: string,
): ReadRow[] {
  return result.rows.map((r, i) => {
    const img = images[r.image - 1 - imageOffset] ?? images[0];
    return {
      key: `${keyPrefix}-${i}`,
      include: true,
      player: r.player.trim(),
      points: Number.isFinite(r.value) ? Math.abs(r.value) : null,
      kind: r.outcome === 'lost' ? 'loser' : r.outcome === 'won' ? 'winner' : '',
      site: img?.site ?? '',
      multiplier: img?.multiplier ?? 4,
      sure: r.sure && r.outcome !== 'unclear',
      note: r.note,
    };
  });
}

/** הופך את השורות שאושרו לשורות מפסידים וזוכים. שחקן שמור ממלא הנחה, עמלה וסוכן משנה. */
export function rowsToLines(rows: ReadRow[], players: SavedPlayer[], newId: () => string): { losers: LoserLine[]; winners: WinnerLine[]; skipped: number } {
  const byName = new Map(players.map((p) => [p.name.trim().toLowerCase(), p]));
  const losers: LoserLine[] = [];
  const winners: WinnerLine[] = [];
  let skipped = 0;
  for (const r of rows) {
    if (!r.include) continue;
    if (!r.player.trim() || r.points === null || !r.kind) {
      skipped++;
      continue;
    }
    const saved = byName.get(r.player.trim().toLowerCase());
    const base = { id: newId(), player: saved?.name ?? r.player.trim(), site: r.site, points: r.points, multiplier: r.multiplier, amount: null, subAgent: saved?.subAgent ?? null };
    if (r.kind === 'loser') losers.push({ ...base, discountPct: saved?.discountPct ?? null, commissionPct: saved?.commissionPct ?? null });
    else winners.push(base);
  }
  return { losers, winners, skipped };
}
