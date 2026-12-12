/**
 * קריאת צילומי מסך עם Claude – רק בצד השרת. המפתח (ANTHROPIC_API_KEY) לא מגיע לדפדפן.
 * רק משתמש מחובר (בדיקת טוקן של Supabase) יכול להשתמש, כדי שאף אחד אחר לא יבזבז את המפתח.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { createClient } from '@supabase/supabase-js';
import { ReadResultSchema, SYSTEM_PROMPT } from '@/lib/imageRead';

export const runtime = 'nodejs';
export const maxDuration = 120;

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://nkrspxfzxahopnjrvcpz.supabase.co';
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_QT4KywGNds_acAY0OoOu7Q_yQlMHq6b';
const MAX_IMAGES_PER_REQUEST = 4;
const MEDIA = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
type Media = (typeof MEDIA)[number];

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) return fail(503, 'הקריאה מתמונה עוד לא הופעלה – חסר מפתח Claude בהגדרות השרת.');

  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return fail(401, 'צריך להתחבר מחדש.');
  const { data: userData, error: authErr } = await createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } }).auth.getUser(token);
  if (authErr || !userData.user) return fail(401, 'צריך להתחבר מחדש.');

  let body: { images?: { data: string; mediaType: string }[]; firstIndex?: number };
  try {
    body = await req.json();
  } catch {
    return fail(400, 'הבקשה לא תקינה.');
  }
  const images = body.images ?? [];
  if (images.length === 0 || images.length > MAX_IMAGES_PER_REQUEST) return fail(400, `שולחים בין 1 ל-${MAX_IMAGES_PER_REQUEST} תמונות בכל פעם.`);
  if (images.some((i) => !MEDIA.includes(i.mediaType as Media) || typeof i.data !== 'string' || !i.data)) return fail(400, 'סוג תמונה לא נתמך.');
  const first = Number(body.firstIndex) || 1;

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  images.forEach((img, i) => {
    content.push({ type: 'text', text: `תמונה ${first + i}:` });
    content.push({ type: 'image', source: { type: 'base64', media_type: img.mediaType as Media, data: img.data } });
  });
  content.push({ type: 'text', text: 'קרא את כל שורות השחקנים מכל התמונות. ב-image כתוב את מספר התמונה כפי שמופיע מעליה.' });

  try {
    const client = new Anthropic();
    const msg = await client.beta.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM_PROMPT,
      output_config: { effort: 'medium', format: betaZodOutputFormat(ReadResultSchema) },
      messages: [{ role: 'user', content }],
    });
    if (msg.stop_reason === 'refusal') return fail(422, 'Claude לא הסכים לקרוא את התמונות האלה. אפשר להזין ידנית.');
    if (msg.stop_reason === 'max_tokens') return fail(422, 'יותר מדי שורות בבת אחת. נסה פחות תמונות בכל פעם.');
    if (!msg.parsed_output) return fail(502, 'התשובה לא הובנה. נסה שוב.');
    return Response.json({ result: msg.parsed_output, usage: { input: msg.usage.input_tokens, output: msg.usage.output_tokens } });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return fail(503, 'מפתח Claude לא תקין. צריך לבדוק אותו בהגדרות השרת.');
    if (e instanceof Anthropic.PermissionDeniedError) return fail(503, 'אין הרשאה למפתח Claude (אולי נגמר הקרדיט בחשבון).');
    if (e instanceof Anthropic.RateLimitError) return fail(429, 'יותר מדי בקשות כרגע. נסה שוב בעוד דקה.');
    if (e instanceof Anthropic.BadRequestError) return fail(400, 'Claude דחה את הבקשה: ' + e.message);
    if (e instanceof Anthropic.APIError) return fail(502, `שגיאה מ-Claude (${e.status}). נסה שוב.`);
    return fail(500, 'שגיאה: ' + (e as Error).message);
  }
}
