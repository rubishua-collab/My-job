// השעון של השרת לפי שעון ישראל: ״היום״ של איסוף יום ושל דפי הגובים. בבדיקות בלבד (ALLOW_TEST_CLOCK=1) אפשר להזיז אותו.
import { kvGet } from './db.js';
const testOn = () => process.env.ALLOW_TEST_CLOCK === '1';
export const nowMs = () => Date.now() + (testOn() ? (+((kvGet('testclock') || {}).skew) || 0) : 0);
export const todayIL = () => new Date(nowMs()).toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
