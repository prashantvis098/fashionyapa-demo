import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { adminDb } from '@/lib/firebase/admin';

// Guest order lookup: both order number and checkout phone are required.
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const orderNumber = String(body?.orderNumber ?? '').trim().toUpperCase();
    const phone = String(body?.phone ?? '').replace(/\D/g, '').slice(-10);
    if (!/^FY-[A-Z0-9-]{5,24}$/.test(orderNumber) || !/^\d{10}$/.test(phone)) {
      return NextResponse.json({ error: 'Enter a valid order number and 10-digit phone number.' }, { status: 400 });
    }
    // Bound repeated guesses without storing raw IP addresses or phone numbers.
    const db = adminDb();
    const ip = (request.headers.get('x-forwarded-for') ?? request.headers.get('x-real-ip') ?? 'unknown').split(',')[0].trim();
    const now = Date.now();
    const windowMs = 10 * 60 * 1000;
    const bucket = Math.floor(now / windowMs);
    const keys = [{ name: 'ip:' + ip, limit: 40 }, { name: 'order:' + orderNumber, limit: 20 }];
    const allowed = await db.runTransaction(async (tx) => {
      const refs = keys.map(({ name }) => db.collection('order_lookup_rate_limits').doc(createHash('sha256').update(bucket + ':' + name).digest('hex')));
      const snapshots = await Promise.all(refs.map(ref => tx.get(ref)));
      const counts = snapshots.map(snapshot => Number(snapshot.data()?.count ?? 0));
      if (counts.some((count, i) => count >= keys[i].limit)) return false;
      refs.forEach((ref, i) => tx.set(ref, { count: counts[i] + 1, expireAt: new Date((bucket + 2) * windowMs) }));
      return true;
    });
    if (!allowed) return NextResponse.json({ error: 'Too many attempts. Please wait a few minutes and try again.' }, { status: 429, headers: { 'Retry-After': String(Math.ceil(((bucket + 1) * windowMs - now) / 1000)), 'Cache-Control': 'no-store' } });
    const snap = await db.collection('orders').where('order_number', '==', orderNumber).limit(1).get();
    if (snap.empty) return NextResponse.json({ error: 'Order not found. Check your details and try again.' }, { status: 404 });
    const doc = snap.docs[0];
    const order = doc.data();
    if (String(order.customer_phone ?? '').replace(/\D/g, '').slice(-10) !== phone) {
      return NextResponse.json({ error: 'Order not found. Check your details and try again.' }, { status: 404 });
    }
    return NextResponse.json({ order: {
      orderNumber: order.order_number,
      status: order.status,
      paymentStatus: order.payment_status,
      paymentMethod: order.payment_method,
      total: Number(order.total_amount ?? 0),
      amountPaid: Number(order.amount_paid ?? 0),
      createdAt: order.created_at,
      updatedAt: order.updated_at,
      tracking: order.tracking ?? null,
      items: Array.isArray(order.items) ? order.items.map((item: any) => ({ name: item.name, quantity: item.quantity, image: item.image_url })) : [],
      deliveryCity: order.address?.city ?? '',
      deliveryState: order.address?.state ?? '',
    }}, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Order lookup failed:', error);
    return NextResponse.json({ error: 'Unable to retrieve this order right now.' }, { status: 500 });
  }
}
