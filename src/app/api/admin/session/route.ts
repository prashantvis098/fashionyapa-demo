import { NextResponse } from 'next/server';
import { adminAuth } from '@/lib/firebase/admin';
import { isAuthorizedAdmin, isSameOriginWrite } from '@/lib/firebase/admin-auth';
export async function POST(request: Request) {
  if (!isSameOriginWrite(request)) return NextResponse.json({ error: 'Cross-site requests are not permitted.' }, { status: 403 });
  try {
    const { token } = await request.json();
    if (typeof token !== 'string' || token.length > 8192) return NextResponse.json({ error: 'Invalid sign-in token.' }, { status: 400 });
    const decoded = await adminAuth().verifyIdToken(token, true);
    if (!decoded.auth_time || Date.now() / 1000 - decoded.auth_time > 5 * 60) return NextResponse.json({ error: 'Please sign in again to start a new admin session.' }, { status: 401 });
    if (!await isAuthorizedAdmin(decoded.uid)) return NextResponse.json({ error: 'This account is not authorised as a store admin.' }, { status: 403 });
    const sessionCookie = await adminAuth().createSessionCookie(token, { expiresIn: 5 * 24 * 60 * 60 * 1000 });
    const response = NextResponse.json({ ok: true });
    response.cookies.set('fy_admin_token', sessionCookie, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge: 60 * 60 * 24 * 5 });
    return response;
  } catch { return NextResponse.json({ error: 'Sign-in verification failed. Please sign in again.' }, { status: 401 }); }
}
