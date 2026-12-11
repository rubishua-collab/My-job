// חילוץ מובנה וסיכום בעברית מעמוד מדריך — רק כשמוגדר ANTHROPIC_API_KEY.
// בלי מפתח: העמוד נשמר כמדריך עם קישור למקור, ולא נוצרות ממנו משימות/קודים/נקודות.
import Anthropic from '@anthropic-ai/sdk';

export const llmEnabled = () => !!process.env.ANTHROPIC_API_KEY && process.env.DISABLE_LLM !== '1';
const MODEL = process.env.LLM_MODEL || 'claude-opus-5-5';
let client = null;

const SYSTEM = `You extract facts for a Hebrew companion app for the video game "Grand Theft Auto VI" (GTA VI, released Nov 19 2026 on PS5 / Xbox Series).
Rules:
- Only extract facts that the page itself states about GTA VI. Never add knowledge from GTA V, GTA Online (2013) or earlier games. If the page is about another game, return no items.
- Skip rumours, leaks, speculation and predictions; skip anything the page marks as unconfirmed.
- Write all *_he fields in clear, natural Hebrew. Keep in-game English names in name_en exactly as the page gives them.
- Cheat codes: include platforms exactly as the page states them. For controller sequences list inputs in order using only: cross, circle, square, triangle, up, down, left, right, L1, R1, L2, R2, L3, R3, options, touchpad. If the page does not give the exact input for PlayStation, omit the code.
- Locations: give region only if the page names one of: Vice City, Leonida Keys, Grassrivers, Port Gellhorn, Ambrosia, Mount Kalaga National Park. Never invent coordinates.
- Money amounts are numbers in in-game dollars. Leave unknown fields null.`;

const S = { type: ['string', 'null'] };
const N = { type: ['number', 'null'] };
const SA = { type: 'array', items: { type: 'string' } };
const item = {
  type: 'object', additionalProperties: false,
  required: ['type', 'name_en', 'name_he', 'summary_he', 'region', 'kind', 'platforms', 'reward_min', 'reward_max', 'cost', 'minutes', 'one_time',
    'how_he', 'start_he', 'requires_he', 'method', 'inputs', 'phone', 'text', 'where_he', 'confirm_he', 'duration_he', 'effects_he', 'hints', 'solution', 'order'],
  properties: {
    type: { type: 'string', enum: ['mission', 'place', 'money', 'code'] },
    name_en: S, name_he: S, summary_he: S, region: S,
    kind: { type: ['string', 'null'], enum: ['mission', 'money', 'collectible', 'secret', 'special', 'shop', 'vehicle', 'event', null] },
    platforms: SA, reward_min: N, reward_max: N, cost: N, minutes: N, one_time: { type: ['boolean', 'null'] },
    how_he: S, start_he: S, requires_he: S,
    method: { type: ['string', 'null'], enum: ['buttons', 'phone', 'text', 'menu', null] },
    inputs: SA, phone: S, text: S, where_he: S, confirm_he: S, duration_he: S, effects_he: S,
    hints: SA, solution: SA, order: N,
  },
};
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['about_gta6', 'summary_he', 'items'],
  properties: { about_gta6: { type: 'boolean' }, summary_he: { type: 'string' }, items: { type: 'array', items: item } },
};

export async function extractPage({ url, title, text }) {
  if (!llmEnabled()) return null;
  client ||= new Anthropic();
  const res = await client.messages.create({
    model: MODEL, max_tokens: 16000,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: `URL: ${url}\nTitle: ${title}\n\nPage text:\n${text}` }],
  });
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') return null;
  const block = res.content.find((b) => b.type === 'text');
  if (!block) return null;
  const out = JSON.parse(block.text);
  if (!out.about_gta6) return { summary_he: out.summary_he, items: [] };
  // התאמה לפורמט gta6guide/v1
  const items = out.items.map((i) => {
    const base = { type: i.type, game: 'GTA VI', name_en: i.name_en, name_he: i.name_he, region: i.region, platforms: i.platforms };
    if (i.type === 'mission') return { ...base, order: i.order, start_he: i.start_he, reward_he: i.summary_he,
      steps: i.hints.length || i.solution.length ? [{ key: 'main', title_he: i.name_he, hints: i.hints, solution: i.solution }] : [] };
    if (i.type === 'place') return { ...base, kind: i.kind, what_he: i.summary_he, how_to_get_he: i.how_he, access_he: i.requires_he };
    if (i.type === 'money') return { ...base, start_he: i.start_he, how_he: i.how_he || i.summary_he, requires_he: i.requires_he, one_time: i.one_time,
      reward_min: i.reward_min, reward_max: i.reward_max, cost: i.cost, minutes: i.minutes };
    return { ...base, effect_he: i.summary_he, method: i.method, inputs: i.inputs, phone: i.phone, text: i.text, where_he: i.where_he,
      where: i.where_he ? 'place' : 'unknown', confirm_he: i.confirm_he, duration_he: i.duration_he, effects_he: i.effects_he };
  });
  return { summary_he: out.summary_he, items };
}
