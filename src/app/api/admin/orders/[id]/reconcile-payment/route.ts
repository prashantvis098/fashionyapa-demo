import { NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import { adminDb } from '@/lib/firebase/admin';
import { requireAdmin } from '@/lib/firebase/admin-auth';
import { finalizeCapturedPayment } from '@/lib/payment-safety';

type Body = { paymentId?: string };

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      return NextResponse.json(
        { error: 'Razorpay live server keys are not configured.' },
        { status: 503 }
      );
    }

    const body = (await request.json().catch(() => null)) as Body | null;
    const paymentId = String(body?.paymentId ?? '').trim();
    if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) {
      return NextResponse.json({ error: 'Enter a valid Razorpay Payment ID.' }, { status: 400 });
    }

    const db = adminDb();
    const orderRef = db.collection('orders').doc((await params).id);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) {
      return NextResponse.json({ error: 'Fashionyapa order not found.' }, { status: 404 });
    }
    const order = orderSnap.data()!;
    if (!order.razorpay_order_id) {
      return NextResponse.json({ error: 'This order has no Razorpay Order ID saved.' }, { status: 409 });
    }

    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const payment = await razorpay.payments.fetch(paymentId);

    if (payment.status !== 'captured') {
      return NextResponse.json(
        { error: `Razorpay reports payment status "${payment.status}", not captured. No changes made.` },
        { status: 409 }
      );
    }
    if (payment.currency !== 'INR' || payment.order_id !== order.razorpay_order_id) {
      return NextResponse.json(
        { error: 'Payment currency or Razorpay Order ID does not match this Fashionyapa order.' },
        { status: 409 }
      );
    }

    // Payment notes are optional; the trusted gateway order ID, currency and amount must match.
    const expectedPaise = Math.round(Number(order.amount_due_now ?? order.total_amount) * 100);
    if (!Number.isFinite(expectedPaise) || Number(payment.amount) !== expectedPaise) {
      return NextResponse.json(
        { error: 'Captured amount does not match the amount due for this order. No changes made.' },
        { status: 409 }
      );
    }

    const result = await finalizeCapturedPayment((await params).id, payment, auth.uid);

    return NextResponse.json({
      success: true,
      alreadyReconciled: result.alreadyReconciled,
      orderNumber: String(order.order_number ?? ''),
      paymentStatus: result.paymentStatus,
      amountPaid: result.amountPaid,
      status: result.status,
    });
  } catch (error) {
    console.error('Admin Razorpay payment reconciliation failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Could not reconcile payment.' },
      { status: 500 }
    );
  }
}
