import { adminDb } from '@/lib/firebase/admin';

export const HOLD_MS = 15 * 60 * 1000;
export type Hold = { quantity: number; expiresAt: number };
export type Holds = Record<string, Hold>;

export function activeHolds(value: unknown, now = Date.now()): Holds {
  const result: Holds = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
  for (const [key, hold] of Object.entries(value)) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(key) || key === '__proto__' || key === 'constructor') continue;
    if (!hold || typeof hold !== 'object') continue;
    const { quantity, expiresAt } = hold as Hold;
    if (Number.isSafeInteger(quantity) && quantity > 0 && Number.isSafeInteger(expiresAt) && expiresAt > now) result[key] = { quantity, expiresAt };
  }
  return result;
}

export function availableStock(stock: unknown, holds: Holds, exceptOrder?: string): number {
  if (stock == null || stock === '') return 0;
  const count = Number(stock);
  if (!Number.isSafeInteger(count) || count < 0) return 0;
  return Math.max(0, count - Object.entries(holds).reduce((sum, [id, hold]) => sum + (id === exceptOrder ? 0 : hold.quantity), 0));
}

export type CapturedPayment = { id: string; order_id?: string | null; amount: number | string; currency: string; status: string };

/** Every capture path (checkout callback, webhook, admin reconciliation) uses the same transaction. */
export async function finalizeCapturedPayment(orderId: string, payment: CapturedPayment, reconciledBy?: string) {
  if (payment.status !== 'captured' || payment.currency !== 'INR' || !payment.id || !payment.order_id) throw new Error('Payment must be captured in INR.');
  const db = adminDb();
  const orderRef = db.collection('orders').doc(orderId);
  return db.runTransaction(async tx => {
    const snapshot = await tx.get(orderRef);
    if (!snapshot.exists) throw new Error('Order not found.');
    const order = snapshot.data()!;
    const expected = Math.round(Number(order.amount_due_now ?? order.total_amount) * 100);
    if (order.razorpay_order_id !== payment.order_id || !Number.isSafeInteger(expected) || expected <= 0 || Number(payment.amount) !== expected) {
      throw new Error('Payment order, currency or amount mismatch.');
    }
    if (['paid', 'advance_paid'].includes(String(order.payment_status))) {
      if (order.razorpay_payment_id !== payment.id) throw new Error('Order already has a different recorded payment. Manual review required.');
      return { orderNumber: String(order.order_number), paymentStatus: String(order.payment_status), amountPaid: Number(order.amount_paid), status: String(order.status), alreadyReconciled: true };
    }
    if (order.payment_status === 'refunded' || order.status === 'refunded') throw new Error('Refunded order requires manual review.');
    const sums = new Map<string, number>();
    const items = Array.isArray(order.items) ? order.items : [];
    let validItems = items.length > 0;
    for (const item of items) {
      const id = String(item?.product_id ?? '');
      const qty = Number(item?.quantity);
      if (!id || id.includes('/') || !Number.isSafeInteger(qty) || qty <= 0) { validItems = false; continue; }
      sums.set(id, (sums.get(id) ?? 0) + qty);
    }
    const lines = Array.from(sums, ([id, quantity]) => ({ ref: db.collection('products').doc(id), quantity }));
    const snaps = await Promise.all(lines.map(line => tx.get(line.ref)));
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const holds = snaps.map(snap => activeHolds(snap.data()?.checkout_holds, nowMs));
    // Expired/lost holds may be fulfilled only if no other customer's active hold is consumed.
    const inventoryOK = validItems && !['cancelled', 'refunded'].includes(String(order.status)) && lines.every((line, i) => snaps[i].exists && availableStock(snaps[i].data()?.stock, holds[i], orderId) >= line.quantity);
    const paymentStatus = order.payment_method === 'cod' ? 'advance_paid' : 'paid';
    const amountPaid = Number(payment.amount) / 100;
    const status = inventoryOK ? (['processing', 'shipped', 'delivered'].includes(String(order.status)) ? String(order.status) : 'confirmed') : 'stock_review';
    for (let i = 0; i < lines.length; i++) {
      if (!snaps[i].exists) continue;
      delete holds[i][orderId];
      tx.update(lines[i].ref, { checkout_holds: holds[i], ...(inventoryOK ? { stock: Number(snaps[i].data()?.stock) - lines[i].quantity, updated_at: now } : {}) });
    }
    tx.update(orderRef, {
      razorpay_payment_id: payment.id, payment_status: paymentStatus, amount_paid: amountPaid,
      amount_due: Math.max(0, Number(order.total_amount) - amountPaid), status, paid_at: now, updated_at: now,
      inventory_status: inventoryOK ? 'allocated' : 'review_required',
      ...(inventoryOK ? {} : { inventory_review_reason: 'Stock unavailable, product missing, or order cancelled at capture. Do not ship until reviewed.' }),
      ...(reconciledBy ? { payment_reconciled_at: now, payment_reconciled_by: reconciledBy } : {}),
    });
    return { orderNumber: String(order.order_number), paymentStatus, amountPaid, status, alreadyReconciled: false };
  });
}
