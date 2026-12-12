/** זיהוי משוער של מכשיר, מערכת הפעלה ודפדפן */
export function parseUA(ua: string | null | undefined): { device: string; os: string; browser: string } {
  const u = ua ?? '';
  const device = /iPad/.test(u) ? 'אייפד' : /iPhone/.test(u) ? 'אייפון' : /Android.*Mobile/.test(u) ? 'טלפון אנדרואיד' : /Android/.test(u) ? 'טאבלט אנדרואיד' : u ? 'מחשב' : '—';
  const os = /iPhone|iPad/.test(u)
    ? 'iOS ' + ((/OS (\d+)_/.exec(u) ?? [])[1] ?? '')
    : /Android/.test(u)
      ? 'Android ' + ((/Android (\d+)/.exec(u) ?? [])[1] ?? '')
      : /Mac OS X/.test(u)
        ? 'macOS'
        : /Windows/.test(u)
          ? 'Windows'
          : /Linux/.test(u)
            ? 'Linux'
            : '—';
  const browser = /Edg\//.test(u)
    ? 'Edge'
    : /SamsungBrowser/.test(u)
      ? 'Samsung'
      : /CriOS|Chrome\//.test(u)
        ? 'Chrome'
        : /FxiOS|Firefox\//.test(u)
          ? 'Firefox'
          : /Safari\//.test(u)
            ? 'Safari'
            : '—';
  return { device, os: os.trim(), browser };
}
