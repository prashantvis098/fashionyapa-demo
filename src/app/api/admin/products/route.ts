import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { requireAdmin } from '@/lib/firebase/admin-auth';

export async function GET(request: Request) {
  const access = await requireAdmin(request);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    const snap = await adminDb().collection('products').orderBy('updated_at', 'desc').limit(500).get();
    return NextResponse.json({ products: snap.docs.map(doc => ({ id: doc.id, ...doc.data() })) });
  } catch (error) {
    console.error('Admin product list failed', error);
    return NextResponse.json({ error: 'Could not load products.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const access = await requireAdmin(request);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const body = await request.json().catch(() => null);
  if (!body || typeof body.name !== 'string' || !body.name.trim() || body.name.length > 200) return NextResponse.json({ error: 'Product name is required.' }, { status: 400 });
  const price = body.price === '' || body.price == null ? null : Number(body.price);
  const stock = Number(body.stock ?? 0);
  const compareAt = body.compare_at_price === '' || body.compare_at_price == null ? null : Number(body.compare_at_price);
  const images = Array.isArray(body.images) ? body.images.filter((value: unknown) => typeof value === 'string' && value.length <= 2048 && value.startsWith('https://')) : [];
  if (images.length > 20 || (Array.isArray(body.images) && images.length !== body.images.length)) return NextResponse.json({ error: 'Invalid product images (maximum 20).' }, { status: 400 });
  if (typeof body.is_active !== 'boolean') return NextResponse.json({ error: 'Invalid product visibility.' }, { status: 400 });
  if (body.is_active && !(Number(price) > 0)) return NextResponse.json({ error: 'Active products require a positive price.' }, { status: 400 });
  for (const [key, limit] of Object.entries({ description: 15000, category: 100, tag: 100, subtitle: 300, slug: 200 })) {
    if (body[key] != null && (typeof body[key] !== 'string' || body[key].length > limit)) return NextResponse.json({ error: 'Invalid ' + key + '.' }, { status: 400 });
  }
  if (!images.length) return NextResponse.json({ error: 'Upload at least one product image.' }, { status: 400 });
  if (price !== null && (!Number.isFinite(price) || price < 0 || price > 1000000 || Math.abs(price * 100 - Math.round(price * 100)) > 0.000001)) return NextResponse.json({ error: 'Enter a valid price.' }, { status: 400 });
  if (compareAt !== null && (!Number.isFinite(compareAt) || compareAt < 0 || compareAt > 1000000 || Math.abs(compareAt * 100 - Math.round(compareAt * 100)) > 0.000001)) return NextResponse.json({ error: 'Enter a valid compare-at price.' }, { status: 400 });
  if (!Number.isSafeInteger(stock) || stock < 0 || stock > 1000000) return NextResponse.json({ error: 'Stock must be a non-negative whole number.' }, { status: 400 });
  try {
    const now = new Date().toISOString();
    const db = adminDb();
    const collection = db.collection('products');
    const counter = db.collection('store_counters').doc('product_id');
    const ref = collection.doc();
    const product = await db.runTransaction(async tx => {
    const counterSnap = await tx.get(counter);
    const existing = await tx.get(collection);
    const highest = existing.docs.reduce((max, doc) => Math.max(max, Number(doc.data().storefront_id) || 0), Number(counterSnap.data()?.last_id) || 0);
    const nextId = highest + 1;
    const product = {
      storefront_id: nextId, name: body.name.trim(),
      slug: String(body.slug || body.name).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
      description: String(body.description || ''), images, image_url: images[0], image: images[0],
      price, compare_at_price: compareAt, stock, is_active: Boolean(body.is_active),
      category: String(body.category || 'Viral Combos'), tag: String(body.tag || 'NEW ARRIVAL'),
      subtitle: String(body.subtitle || ''), created_at: now, updated_at: now,
    };
    tx.set(counter, { last_id: nextId });
    tx.create(ref, product);
    return product;
    });
    return NextResponse.json({ product: { id: ref.id, ...product } }, { status: 201 });
  } catch (error) {
    console.error('Admin product creation failed', error);
    return NextResponse.json({ error: 'Could not create product.' }, { status: 500 });
  }
}
