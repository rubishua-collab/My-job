/** קריאה ל-Claude מהשרת בלבד. המפתח לא מגיע לדפדפן. */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import { SYSTEM } from '../review';

export type ImgBlock = { data: string; mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; label: string };

export class ClaudeFail extends Error {
  constructor(
    public status: number,
    msg: string,
  ) {
    super(msg);
  }
}

/**
 * שולח את התמונות (קבועות – נשמרות במטמון בין קריאות באותה בדיקה) ואחריהן את הטקסט המשתנה.
 * מחזיר תשובה מובנית לפי הסכמה.
 */
export async function askClaude<S extends z.ZodType>(schema: S, images: ImgBlock[], text: string, effort: 'low' | 'medium' | 'high' = 'medium'): Promise<z.infer<S>> {
  if (!process.env.ANTHROPIC_API_KEY) throw new ClaudeFail(503, 'Claude עוד לא הופעל – חסר מפתח בהגדרות השרת.');
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  images.forEach((img, i) => {
    content.push({ type: 'text', text: img.label });
    content.push({
      type: 'image',
      source: { type: 'base64', media_type: img.mediaType, data: img.data },
      ...(i === images.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}),
    });
  });
  content.push({ type: 'text', text });
  try {
    const client = new Anthropic();
    const msg = await client.beta.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { effort, format: betaZodOutputFormat(schema) },
      messages: [{ role: 'user', content }],
    });
    if (msg.stop_reason === 'refusal') throw new ClaudeFail(422, 'Claude לא הסכים לבצע את הבדיקה הזאת. אפשר להמשיך ידנית.');
    if (msg.stop_reason === 'max_tokens') throw new ClaudeFail(422, 'יותר מדי נתונים בבת אחת. נסה פחות תמונות בכל פעם.');
    if (!msg.parsed_output) throw new ClaudeFail(502, 'התשובה של Claude לא הובנה. נסה שוב.');
    return msg.parsed_output as z.infer<S>;
  } catch (e) {
    if (e instanceof ClaudeFail) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new ClaudeFail(503, 'מפתח Claude לא תקין. צריך לבדוק אותו בהגדרות השרת.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new ClaudeFail(503, 'אין הרשאה למפתח Claude (אולי נגמר הקרדיט בחשבון).');
    if (e instanceof Anthropic.RateLimitError) throw new ClaudeFail(429, 'יותר מדי בקשות כרגע. נסה שוב בעוד דקה.');
    if (e instanceof Anthropic.BadRequestError) throw new ClaudeFail(400, 'Claude דחה את הבקשה. נסה שוב או פחות תמונות.');
    if (e instanceof Anthropic.APIError) throw new ClaudeFail(502, `שגיאה מ-Claude (${e.status}). נסה שוב.`);
    console.error('claude', e);
    throw new ClaudeFail(500, 'שגיאה בשרת. נסה שוב.');
  }
}
