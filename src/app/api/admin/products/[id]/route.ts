import { NextResponse } from 'next/server';
import { adminDb, adminAuth } from '@/lib/firebase/admin';
import { getStorage } from 'firebase-admin/storage';
import { requireAdmin } from '@/lib/firebase/admin-auth';

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  const access = await requireAdmin(request);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: 'Invalid product data.' }, { status: 400 });
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Invalid product data.' }, { status: 400 });
  const limits: Record<string, number> = { name: 200, description: 15000, category: 100, slug: 200, tag: 100, subtitle: 300 };
  for (const [key, limit] of Object.entries(limits)) {
    if (!(key in body)) continue;
    if (typeof body[key] !== 'string' || body[key].length > limit || (key === 'name' && !body[key].trim())) return NextResponse.json({ error: 'Invalid ' + key + '.' }, { status: 400 });
    update[key] = body[key].trim();
  }
  if ('is_active' in body) {
    if (typeof body.is_active !== 'boolean') return NextResponse.json({ error: 'Invalid product visibility.' }, { status: 400 });
    update.is_active = body.is_active;
  }
  const validImage = (value: unknown) => typeof value === 'string' && value.length <= 2048 && (value.startsWith('https://') || /^\/images\/[a-zA-Z0-9_./% -]+$/.test(value));
  if ('images' in body) {
    if (!Array.isArray(body.images) || body.images.length > 20 || !body.images.every(validImage)) return NextResponse.json({ error: 'Invalid product images.' }, { status: 400 });
    update.images = body.images; update.image_url = body.images[0] || ''; update.image = body.images[0] || '';
  }
  if ('image_url' in body && !('images' in body)) { if (!validImage(body.image_url)) return NextResponse.json({ error: 'Invalid product image.' }, { status: 400 }); update.image_url = body.image_url; update.image = body.image_url; }
  if ('price' in body) update.price = body.price === '' || body.price == null ? null : Number(body.price);
  if ('compare_at_price' in body) update.compare_at_price = body.compare_at_price === '' || body.compare_at_price == null ? null : Number(body.compare_at_price);
  for (const key of ['price', 'compare_at_price']) {
    if (update[key] === null || !(key in update)) continue;
    const value = Number(update[key]);
    if (!Number.isFinite(value) || value < 0 || value > 1000000 || Math.abs(value * 100 - Math.round(value * 100)) > 0.000001) return NextResponse.json({ error: 'Enter a valid price.' }, { status: 400 });
  }
  if ('stock' in body) { const stock = Number(body.stock); if (!Number.isSafeInteger(stock) || stock < 0 || stock > 1000000) return NextResponse.json({ error: 'Stock must be a non-negative whole number.' }, { status: 400 }); update.stock = stock; }
  try {
    const ref = adminDb().collection('products').doc((await params).id);
    await adminDb().runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error('Product not found.');
      const previous = snap.data() || {};
      const next = { ...previous, ...update };
      if (next.is_active && (!(Number(next.price) > 0) || !(Array.isArray(next.images) && next.images.length || next.image_url || next.image))) throw new Error('Active products need a valid price and image.');
      tx.update(ref, update);
    });
    const snap = await ref.get();
    return NextResponse.json({ product: { id: snap.id, ...snap.data() } });
  } catch (error) {
    console.error('Product update failed:', error);
    const message = error instanceof Error ? error.message : '';
    return NextResponse.json({ error: ['Product not found.', 'Active products need a valid price and image.'].includes(message) ? message : 'Could not update product.' }, { status: 400 });
  }
}

export async function DELETE(request: Request, { params }: Context) {
  const access = await requireAdmin(request);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    const ref = adminDb().collection('products').doc((await params).id);
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: 'Product not found.' }, { status: 404 });
    const data = snap.data() || {};
    const urls = Array.isArray(data.images) ? data.images : [data.image_url || data.image].filter(Boolean);
    const bucketName = process.env.FIREBASE_STORAGE_BUCKET || process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
    if (bucketName) {
      const bucket = getStorage(adminAuth().app).bucket(bucketName);
      await Promise.all(urls.map(async (url: unknown) => {
        if (typeof url !== 'string') return;
        try {
          const parsed = new URL(url);
          const match = parsed.pathname.match(/\/o\/(.+)$/);
          if (parsed.hostname === 'firebasestorage.googleapis.com' && match) {
            const path = decodeURIComponent(match[1]);
            if (path.startsWith('products/')) await bucket.file(path).delete({ ignoreNotFound: true });
          }
        } catch { /* keep deletion resilient for legacy/local image paths */ }
      }));
    }
    await ref.delete();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not delete product.' }, { status: 400 });
  }
}
