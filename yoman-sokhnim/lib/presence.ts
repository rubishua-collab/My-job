/**
 * דיווח "אני פעיל" לשרת וניתוק אוטומטי אחרי חוסר פעילות.
 * השרת אוכף בעצמו: חיבור שלא דיווח פעילות יותר מזמן הניתוק – לא רואה נתונים.
 */
import { sb } from './supabase';
import { logSecurity } from './access';

export const LOGOUT_NOTICE = 'yoman.logoutNotice';

/** העמוד הנוכחי במערכת (לתצוגה במסך המשתמשים המחוברים) */
let currentPage = 'כניסה';
export const setPage = (p: string) => {
  currentPage = p;
};
export const getPage = () => currentPage;
const HEARTBEAT_MS = 60_000;

export function startPresence(opts: { idleMinutes: number; enforceIdle: boolean; getPage: () => string; onEnded: (msg: string) => void }): () => void {
  let lastActivity = Date.now();
  let lastSent = 0;
  let stopped = false;

  const end = async (msg: string, idle: boolean) => {
    if (stopped) return;
    stopped = true;
    sessionStorage.setItem(LOGOUT_NOTICE, msg);
    if (idle) await logSecurity('client.idle_logout');
    opts.onEnded(msg);
  };

  const idleExceeded = () => opts.enforceIdle && Date.now() - lastActivity > opts.idleMinutes * 60_000;

  const send = async () => {
    if (stopped) return;
    if (idleExceeded()) return void end(`נותקת אוטומטית אחרי ${opts.idleMinutes} דקות ללא פעילות. יש להתחבר מחדש.`, true);
    // מדווחים רק אם הייתה פעילות מאז הדיווח הקודם
    if (lastActivity <= lastSent && lastSent !== 0) return;
    lastSent = Date.now();
    const { data, error } = await sb().rpc('touch_session', { p_page: opts.getPage() });
    if (!error && data === false && opts.enforceIdle) void end('החיבור נותק (חסימה, ניתוק על ידי המנהל או חוסר פעילות). יש להתחבר מחדש.', false);
  };

  const activity = () => {
    const wasIdle = Date.now() - lastSent > HEARTBEAT_MS;
    if (idleExceeded()) return void send();
    lastActivity = Date.now();
    if (wasIdle) void send();
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') activity();
  };

  const evs = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
  evs.forEach((e) => window.addEventListener(e, activity, { passive: true }));
  document.addEventListener('visibilitychange', onVisible);
  const timer = setInterval(() => void send(), HEARTBEAT_MS);
  void send();

  return () => {
    stopped = true;
    clearInterval(timer);
    evs.forEach((e) => window.removeEventListener(e, activity));
    document.removeEventListener('visibilitychange', onVisible);
  };
}

export { parseUA } from './ua';
