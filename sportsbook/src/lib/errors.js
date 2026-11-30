export class AppError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra; }
}
export const forbidden = (msg = 'אין לך הרשאה לפעולה הזו') => new AppError(403, 'FORBIDDEN', msg);
export const notFound = (msg = 'לא נמצא') => new AppError(404, 'NOT_FOUND', msg);
export const bad = (msg, code = 'BAD_REQUEST', extra) => new AppError(400, code, msg, extra);
export const conflict = (msg, code = 'CONFLICT', extra) => new AppError(409, code, msg, extra);
export const unauthorized = (msg = 'נדרשת התחברות') => new AppError(401, 'UNAUTHORIZED', msg);
