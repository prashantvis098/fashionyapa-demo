import { NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { adminDb } from '@/lib/firebase/admin';
import { products as localProducts } from '@/lib/products';
import { activeHolds, availableStock, HOLD_MS } from '@/lib/payment-safety';

type CheckoutCustomer = { name?: string; email?: string; phone?: string; address?: string; city?: string; state?: string; pincode?: string };
type CheckoutLine = { id?: string | number; quantity?: number };
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const toPaise = (rupees: number) => Math.round(rupees * 100);
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
class CheckoutError extends Error { constructor(message: string, readonly status = 400, readonly restart = false) { super(message); } }

function canonicalPrice(product: FirebaseFirestore.DocumentData, id: string) {
  const storefrontId = Number(product.storefront_id ?? id);
  const price = product.price == null || product.price === '' ? null : Number(product.price);
  return price !== null && Number.isFinite(price) && price > 0 ? price : (localProducts.find(p => p.id === storefrontId)?.price ?? null);
}

export async function POST(request: Request) {
  if (process.env.VERCEL_ENV === 'preview' && (process.env.PREVIEW_ENABLE_CHECKOUT !== 'true' || !process.env.RAZORPAY_KEY_ID?.startsWith('rzp_test_'))) {
    return NextResponse.json({ error: 'This is a read-only preview. Real orders and payments are disabled.' }, { status: 403 });
  }
  let orderRef: FirebaseFirestore.DocumentReference | undefined;
  let reservedByThisRequest = false;
  let productRefs: FirebaseFirestore.DocumentReference[] = [];
  try {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) throw new CheckoutError('Online payment is temporarily unavailable.', 503);
    const body = await request.json().catch(() => null);
    if (body?.paymentMethod !== 'prepaid') throw new CheckoutError('Only full prepaid online payment is available.');
    const customer = body?.customer as CheckoutCustomer | undefined;
    const items = body?.items as CheckoutLine[] | undefined;
    if (!customer || !Array.isArray(items) || !items.length || items.length > 20) throw new CheckoutError('Customer and valid cart details are required.');
    const name = String(customer.name ?? '').trim();
    const email = String(customer.email ?? '').trim();
    const phone = String(customer.phone ?? '').trim();
    const address = String(customer.address ?? '').trim();
    const city = String(customer.city ?? '').trim();
    const state = String(customer.state ?? '').trim();
    const pincode = String(customer.pincode ?? '').trim();
    if (!name || name.length > 120 || !/^\d{10}$/.test(phone) || !/^\d{6}$/.test(pincode) || !address || address.length > 500 || !city || city.length > 100 || !state || state.length > 100 || email.length > 254 || !emailPattern.test(email)) throw new CheckoutError('Please enter valid delivery and contact details.');
    const normalized = items.map(line => ({ id: String(line?.id ?? '').trim(), quantity: Number(line?.quantity) }));
    if (normalized.some(line => !/^[A-Za-z0-9_-]{1,100}$/.test(line.id) || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 20)) throw new CheckoutError('Invalid cart item.');
    const attempt = body.requestId == null ? randomUUID() : String(body.requestId);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(attempt)) throw new CheckoutError('Invalid checkout reference.');
    const requestHash = digest(JSON.stringify({ name, email, phone, address, city, state, pincode, items: [...normalized].sort((a,b) => a.id.localeCompare(b.id)) }));
    const db = adminDb();
    orderRef = db.collection('orders').doc('checkout_' + attempt);
    const ref = orderRef;
    const replyForExisting = (order: FirebaseFirestore.DocumentData) => {
      if (order.checkout_request_hash !== requestHash) throw new CheckoutError('Checkout details changed. Please start a fresh checkout.', 409, true);
      if (['paid','advance_paid'].includes(String(order.payment_status))) throw new CheckoutError('Payment already recorded. Track your order or contact support; do not pay again.', 409);
      if (order.status === 'checkout_creation_failed') throw new CheckoutError('Checkout could not be prepared. Please try again.', 409, true);
      if (Number(order.reservation_expires_at) <= Date.now()) throw new CheckoutError('Your stock hold expired. Check your payment status before starting a fresh checkout.', 409, true);
      if (!order.razorpay_order_id) throw new CheckoutError('Checkout is still being prepared. Please wait a moment and retry.', 409);
      const total = Number(order.total_amount);
      return NextResponse.json({ orderId: ref.id, orderNumber: order.order_number, razorpayOrderId: order.razorpay_order_id, amount: toPaise(total), currency: 'INR', keyId, amountDueNow: total, total, method: 'prepaid', expiresAt: order.reservation_expires_at });
    };
    const existing = await ref.get();
    if (existing.exists) return replyForExisting(existing.data()!);

    const resolved: { ref: FirebaseFirestore.DocumentReference; quantity: number; id: string }[] = [];
    for (const line of normalized) {
      let snap = await db.collection('products').doc(line.id).get();
      if (!snap.exists && /^\d+$/.test(line.id)) {
        const match = await db.collection('products').where('storefront_id','==',Number(line.id)).limit(2).get();
        if (match.size > 1) throw new CheckoutError('Product reference is ambiguous. Please refresh your bag.', 409);
        if (!match.empty) snap = match.docs[0];
      }
      if (!snap.exists) throw new CheckoutError('A product is no longer available. Please refresh your bag.');
      if (resolved.some(item => item.ref.id === snap.id)) throw new CheckoutError('Duplicate cart item. Please refresh your bag.');
      resolved.push({ ref: snap.ref, quantity: line.quantity, id: line.id });
    }
    productRefs = resolved.map(item => item.ref);
    const orderNumber = 'FY-' + randomBytes(8).toString('hex').toUpperCase();
    const ip = (request.headers.get('x-vercel-forwarded-for') || request.headers.get('x-forwarded-for') || '').split(',')[0].trim();
    const limits = [{ key: 'phone_' + digest(phone), max: 5 }, ...(ip ? [{ key: 'ip_' + digest(ip), max: 15 }] : [])];
    const rateRefs = limits.map(item => db.collection('checkout_rate_limits').doc(item.key));
    const result = await db.runTransaction(async tx => {
      const prior = await tx.get(ref);
      if (prior.exists) return { created: false as const, order: prior.data()! };
      const snaps = await Promise.all(productRefs.map(p => tx.get(p)));
      const rateSnaps = await Promise.all(rateRefs.map(p => tx.get(p)));
      const nowMs = Date.now();
      const now = new Date(nowMs).toISOString();
      const expiresAt = nowMs + HOLD_MS;
      const counters = rateSnaps.map((snap,i) => {
        const data = snap.data();
        const started = Number(data?.windowStart ?? 0);
        const count = started > nowMs - HOLD_MS ? Number(data?.count ?? 0) : 0;
        if (count >= limits[i].max) throw new CheckoutError('Too many checkout attempts. Please wait and try again shortly.',429);
        return { windowStart: count ? started : nowMs, count: count + 1, expireAt: new Date(nowMs + 2 * HOLD_MS) };
      });
      let subtotal = 0;
      const holds = snaps.map(s => activeHolds(s.data()?.checkout_holds, nowMs));
      const verifiedItems = resolved.map((line,i) => {
        const product = snaps[i].data();
        if (!product || product.is_active !== true) throw new CheckoutError('A product is unavailable. Please refresh your bag.');
        const price = canonicalPrice(product, line.id);
        if (price == null || !Number.isFinite(price) || price <= 0) throw new CheckoutError('A product price is not available.');
        if (availableStock(product.stock,holds[i]) < line.quantity) throw new CheckoutError('Insufficient available stock for ' + String(product.name ?? 'a product') + '. Please refresh your bag.',409);
        subtotal += price * line.quantity;
        return { product_id: line.ref.id, storefront_id: Number(product.storefront_id ?? line.id), name: String(product.name ?? 'Fashionyapa product'), unit_price: price, quantity: line.quantity, image_url: String(product.image_url ?? product.image ?? '') };
      });
      const shipping = subtotal >= 1999 ? 0 : 49;
      const total = subtotal + shipping;
      if (!Number.isSafeInteger(toPaise(total)) || toPaise(total) <= 0) throw new CheckoutError('Invalid order total.');
      if (body.expectedTotal != null && (!Number.isFinite(Number(body.expectedTotal)) || toPaise(Number(body.expectedTotal)) !== toPaise(total))) throw new CheckoutError('The cart price has changed. Refresh your bag before paying.', 409, true);
      for (let i = 0; i < productRefs.length; i++) {
        holds[i][ref.id] = { quantity: resolved[i].quantity, expiresAt };
        tx.update(productRefs[i], { checkout_holds: holds[i] });
      }
      rateRefs.forEach((rateRef,i) => tx.set(rateRef,counters[i]));
      tx.set(ref, { order_number: orderNumber, customer_name: name, customer_email: email, customer_phone: phone, address: { address, city, state, pincode }, items: verifiedItems, subtotal_amount: subtotal, shipping_amount: shipping, total_amount: total, amount_paid: 0, amount_due: total, amount_due_now: total, payment_method: 'prepaid', payment_status: 'payment_pending', status: 'payment_pending', checkout_request_hash: requestHash, reservation_expires_at: expiresAt, inventory_status: 'reserved', created_at: now, updated_at: now });
      return { created: true as const, total, expiresAt };
    });
    if (!result.created) return replyForExisting(result.order);
    reservedByThisRequest = true;
    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const razorpayOrder = await razorpay.orders.create({ amount: toPaise(result.total), currency: 'INR', receipt: orderNumber, notes: { fashionyapa_order_id: ref.id, order_number: orderNumber, payment_method: 'prepaid' } });
    await ref.update({ razorpay_order_id: razorpayOrder.id, updated_at: new Date().toISOString() });
    return NextResponse.json({ orderId: ref.id, orderNumber, razorpayOrderId: razorpayOrder.id, amount: razorpayOrder.amount, currency: razorpayOrder.currency, keyId, amountDueNow: result.total, total: result.total, method: 'prepaid', expiresAt: result.expiresAt });
  } catch (error: unknown) {
    if (reservedByThisRequest && orderRef) {
      try {
        const ref = orderRef;
        await adminDb().runTransaction(async tx => {
          const order = await tx.get(ref);
          if (!order.exists || order.data()?.razorpay_order_id || order.data()?.payment_status !== 'payment_pending') return;
          const snaps = await Promise.all(productRefs.map(p => tx.get(p)));
          snaps.forEach((snap,i) => {
            if (!snap.exists) return;
            const holds = activeHolds(snap.data()?.checkout_holds);
            delete holds[ref.id];
            tx.update(productRefs[i], { checkout_holds: holds });
          });
          tx.update(ref,{ status: 'checkout_creation_failed', payment_status: 'checkout_creation_failed', inventory_status: 'released', updated_at: new Date().toISOString() });
        });
      } catch (cleanupError) { console.error('Checkout reservation cleanup failed:',cleanupError); }
    }
    if (error instanceof CheckoutError) return NextResponse.json({ error: error.message, restart: error.restart }, { status: error.status });
    console.error('Checkout creation failed:',error);
    return NextResponse.json({ error: 'Could not prepare checkout. Check your payment status before retrying.' }, { status: 500 });
  }
}
