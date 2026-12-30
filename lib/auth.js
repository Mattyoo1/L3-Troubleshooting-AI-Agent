import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const HOURS = 8;
const COOKIE = '__Host-l3_admin';
const digest = (v) => createHash('sha256').update(String(v)).digest();
export const safeEqual = (a, b) => timingSafeEqual(digest(a), digest(b));

// 짧은 비밀번호나 비밀키로는 관리자 기능이 켜지지 않는다.
export const authReady = () => (process.env.ADMIN_PASSWORD || '').length >= 12 && (process.env.SESSION_SECRET || '').length >= 32;

// 비밀번호를 바꾸면 이전 로그인이 모두 풀리도록 서명에 비밀번호를 섞는다.
export const sign = (value) => createHmac('sha256', `${process.env.SESSION_SECRET}|${process.env.ADMIN_PASSWORD}`).update(value).digest('base64url');

export const checkPassword = (pw) => authReady() && typeof pw === 'string' && safeEqual(pw, process.env.ADMIN_PASSWORD);

export function sessionCookie() {
  const body = `${Date.now() + HOURS * 3600e3}.${randomBytes(12).toString('base64url')}`;
  return `${COOKIE}=${body}.${sign(`session:${body}`)}; Path=/; Max-Age=${HOURS * 3600}; HttpOnly; Secure; SameSite=Strict`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

export function isAdmin(req) {
  if (!authReady()) return false;
  const raw = String(req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  const [exp, nonce, sig, extra] = (raw || '').slice(COOKIE.length + 1).split('.');
  if (!exp || !nonce || !sig || extra !== undefined) return false;
  return safeEqual(sig, sign(`session:${exp}.${nonce}`)) && Number(exp) > Date.now();
}
export function requireAdmin(req, res) {
  if (isAdmin(req)) return true;
  res.status(401).json({ error: 'Admin login required' });
  return false;
}
