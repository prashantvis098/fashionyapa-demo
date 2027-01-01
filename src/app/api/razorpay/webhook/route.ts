
import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { adminDb } from '@/lib/firebase/admin';
import { finalizeCapturedPayment } from '@/lib/payment-safety';

export async function POST(request: Request) {
  const raw = await request.text();
  const signature =
    request.headers.get('x-razorpay-signature') || '';
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;

  if (!secret) {
    return NextResponse.json(
      { error: 'Webhook secret is not configured.' },
      { status: 503 }
    );
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(raw)
    .digest('hex');

  const expectedBuffer = Buffer.from(expected);
  const signatureBuffer = Buffer.from(signature);

  if (
    expectedBuffer.length !== signatureBuffer.length ||
    !crypto.timingSafeEqual(expectedBuffer, signatureBuffer)
  ) {
    return NextResponse.json(
      { error: 'Invalid webhook signature.' },
      { status: 400 }
    );
  }

  try {
    const event = JSON.parse(raw);

    if (event.event !== 'payment.captured') {
      return NextResponse.json({ received: true });
    }

    const entity = event.payload?.payment?.entity;
    if (!entity?.order_id || !entity?.id || entity.status !== 'captured' || entity.currency !== 'INR') {
      return NextResponse.json({ error: 'Invalid captured payment event.' }, { status: 400 });
    }
    const orders = await adminDb().collection('orders').where('razorpay_order_id', '==', String(entity.order_id)).limit(2).get();
    if (orders.empty) return NextResponse.json({ received: true });
    if (orders.size !== 1) throw new Error('Razorpay order reference is not unique.');
    await finalizeCapturedPayment(orders.docs[0].id, entity);
    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Razorpay webhook processing error:', error);

    return NextResponse.json(
      { error: 'Could not process webhook.' },
      { status: 500 }
    );
  }
}
