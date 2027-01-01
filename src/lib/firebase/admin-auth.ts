import { cookies } from 'next/headers';
import { adminAuth, adminDb } from './admin';

// Same-origin browser writes only; existing strict HttpOnly session is required.
export function isSameOriginWrite(request: Request) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false;
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const supplied = new URL(origin);
    const host = request.headers.get('host') || new URL(request.url).host;
    return supplied.host === host && (supplied.protocol === 'https:' || (process.env.NODE_ENV !== 'production' && supplied.protocol === 'http:'));
  } catch { return false; }
}
export async function isAuthorizedAdmin(uid: string) {
  const allowed = (process.env.FIREBASE_ADMIN_UIDS || '').split(',').map(v => v.trim()).filter(Boolean);
  const doc = await adminDb().collection('admin_users').doc(uid).get();
  const record = doc.data();
  if (record?.disabled === true || record?.active === false || record?.is_active === false) return false;
  return allowed.includes(uid) || doc.exists;
}
export async function getAdminUser() {
  try {
    const token = (await cookies()).get('fy_admin_token')?.value;
    if (!token) return { user: null, isAdmin: false };
    const decoded = await adminAuth().verifySessionCookie(token, true);
    return { user: { uid: decoded.uid, email: decoded.email || '' }, isAdmin: await isAuthorizedAdmin(decoded.uid) };
  } catch { return { user: null, isAdmin: false }; }
}
export async function requireAdmin(request: Request) {
  if (!isSameOriginWrite(request)) return { ok: false as const, status: 403, error: 'Cross-site requests are not permitted.' };
  try {
    const token = (await cookies()).get('fy_admin_token')?.value;
    if (!token) return { ok: false as const, status: 401, error: 'Please sign in again.' };
    const decoded = await adminAuth().verifySessionCookie(token, true);
    if (!await isAuthorizedAdmin(decoded.uid)) return { ok: false as const, status: 403, error: 'Admin access required.' };
    return { ok: true as const, uid: decoded.uid };
  } catch { return { ok: false as const, status: 401, error: 'Authentication expired. Please sign in again.' }; }
}
