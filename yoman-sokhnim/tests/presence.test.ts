import { describe, expect, it } from 'vitest';
import { parseUA } from '../lib/ua';
import { presenceStatus } from '../components/Online';

const base = { user_id: 'u', full_name: 'x', username: null, email: null, role: 'agent', status: 'active', last_login_at: null, last_seen: null, verified_at: null, active_sessions: 0, user_agent: null, page: null, sheets: [], pending_invite: false };

describe('משתמשים מחוברים', () => {
  it('זיהוי מכשיר', () => {
    const iphone = parseUA('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1');
    expect(iphone).toEqual({ device: 'אייפון', os: 'iOS 18', browser: 'Safari' });
    const win = parseUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36');
    expect(win).toEqual({ device: 'מחשב', os: 'Windows', browser: 'Chrome' });
  });
  it('סטטוסים', () => {
    const now = Date.parse('2026-12-12T20:00:00Z');
    expect(presenceStatus({ ...base, active_sessions: 1, last_seen: '2026-12-12T19:59:30Z' }, now).icon).toBe('🟢');
    expect(presenceStatus({ ...base, active_sessions: 1, last_seen: '2026-12-12T19:40:00Z' }, now).icon).toBe('🟡');
    expect(presenceStatus({ ...base }, now).icon).toBe('⚪');
    expect(presenceStatus({ ...base, pending_invite: true }, now).icon).toBe('🟠');
    expect(presenceStatus({ ...base, status: 'blocked', active_sessions: 1, last_seen: '2026-12-12T19:59:30Z' }, now).icon).toBe('🔴');
    expect(presenceStatus({ ...base, status: 'frozen' }, now).icon).toBe('⚫');
  });
});
