import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { requireAdmin } from '@/lib/firebase/admin-auth';
import { activeHolds, availableStock } from '@/lib/payment-safety';
const statuses = ['pending','confirmed','processing','shipped','delivered','cancelled','refunded','payment_pending','checkout_creation_failed','stock_review'];
const fulfilment = ['confirmed','processing','shipped','delivered'];
const paidStatuses = ['paid','advance_paid','captured','success','completed'];
export async function PATCH(request:Request,{params}:{params:Promise<{id:string}>}) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return NextResponse.json({error:auth.error},{status:auth.status});
  const b = await request.json().catch(()=>null);
  if (!b || (b.status===undefined && b.tracking===undefined) || (b.status!==undefined && !statuses.includes(b.status))) return NextResponse.json({error:'Invalid order update.'},{status:400});
  const db = adminDb();
  const ref = db.collection('orders').doc((await params).id);
  try {
    const now = new Date().toISOString();
    const update: Record<string,unknown> = {updated_at:now, updated_by:auth.uid};
    if (b.tracking!==undefined) {
      const courier = String(b.tracking?.courier ?? '').trim().slice(0,80);
      const awb = String(b.tracking?.awb ?? '').trim().slice(0,100);
      const url = String(b.tracking?.url ?? '').trim().slice(0,500);
      if (url && !/^https:\/\//i.test(url)) return NextResponse.json({error:'Tracking URL must start with https://.'},{status:400});
      update.tracking = {courier,awb,url,updated_at:now};
    }
    await db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error('Order not found.');
      const order = snap.data()!;
      const status = String(b.status ?? order.status);
      const paid = paidStatuses.includes(String(order.payment_status));
      if (b.status!==undefined) {
        if (status==='stock_review' && order.status!=='stock_review') throw new Error('Stock review is assigned by the payment system.');
        if (fulfilment.includes(status) && !paid) throw new Error('Verify captured payment before confirming or shipping an order.');
        if (status==='refunded' && order.payment_status!=='refunded') throw new Error('Verify and record the actual refund through the payment provider before marking this order refunded.');
        if (paid && ['payment_pending','checkout_creation_failed','pending'].includes(status)) throw new Error('A verified payment cannot be changed to a pending or failed order.');
        if (['cancelled','refunded'].includes(String(order.status)) && fulfilment.includes(status)) throw new Error('Closed orders require separate support review.');
        const needsReview = order.inventory_status==='review_required' || order.status==='stock_review';
        if (needsReview && ['processing','shipped','delivered'].includes(status)) throw new Error('Restock and confirm the inventory-review order before dispatch.');
        if ((needsReview && status==='confirmed') || (status==='cancelled' && !paid)) {
          const quantities = new Map<string,number>();
          for (const item of Array.isArray(order.items) ? order.items : []) {
            const productId = String(item?.product_id ?? '');
            const quantity = Number(item?.quantity);
            if (!productId || productId.includes('/') || !Number.isSafeInteger(quantity) || quantity<1) {
              if (status==='confirmed') throw new Error('Order item references need manual review.');
              continue;
            }
            quantities.set(productId,(quantities.get(productId) ?? 0)+quantity);
          }
          const lines = Array.from(quantities,([id,quantity])=>({ref:db.collection('products').doc(id),quantity}));
          const products = await Promise.all(lines.map(line=>tx.get(line.ref)));
          const holds = products.map(product=>activeHolds(product.data()?.checkout_holds));
          if(status==='confirmed' && (!lines.length || !lines.every((line,i)=>products[i].exists && availableStock(products[i].data()?.stock,holds[i],ref.id)>=line.quantity))) throw new Error('Insufficient available stock. Restock products before confirming this paid order.');
          lines.forEach((line,i)=>{
            if(!products[i].exists)return;
            delete holds[i][ref.id];
            tx.update(line.ref,{checkout_holds:holds[i],...(status==='confirmed'?{stock:Number(products[i].data()?.stock)-line.quantity,updated_at:now}:{})});
          });
          if(status==='confirmed') Object.assign(update,{inventory_status:'allocated',inventory_review_resolved_by:auth.uid,inventory_review_resolved_at:now});
          else update.inventory_status='released';
        }
        update.status = status;
      }
      tx.update(ref,update);
    });
    const saved = await ref.get();
    return NextResponse.json({order:{id:saved.id,...saved.data()}});
  } catch (error) { return NextResponse.json({error:error instanceof Error?error.message:'Could not update order.'},{status:400}); }
}
