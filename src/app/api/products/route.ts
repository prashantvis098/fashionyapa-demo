import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { getPreviewCatalogue } from '@/lib/products';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    if (process.env.VERCEL_ENV === 'preview' && !process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      return NextResponse.json({ products: await getPreviewCatalogue(), configured: true, readOnlyPreview: true }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const snap = await adminDb()
      .collection('products')
      .where('is_active', '==', true)
      .get();

    const products = snap.docs
      .map((doc) => {
        const data = doc.data();

        // Firestore boolean ko strictly check karo.
        // Agar missing hai to product hidden rahega.
        const isActive = data.is_active === true;

        if (!isActive) return null;

        const id = Number(
          data.storefront_id ?? data.id ?? doc.id
        );

        const fallbackImage =
          id >= 1 && id <= 7
            ? `/images/combos/combo-${id}/image-1.webp`
            : id === 8
              ? '/images/combo-gallery/combo-8/01.jpg'
              : '';

        const suppliedImage = String(
          data.image_url || data.image || ''
        ).trim();

        const mainImage =
          /^https?:\/\//i.test(suppliedImage)
            ? suppliedImage
            : fallbackImage || suppliedImage;

        const images =
          Array.isArray(data.images) && data.images.length
            ? data.images
            : mainImage
              ? [mainImage]
              : [];

        return {
          id, storefront_id: id,
          name: String(data.name || ''),
          slug: String(data.slug || ''),
          subtitle: String(data.subtitle || ''),
          description: String(data.description || ''),
          category: String(data.category || ''),
          tag: String(data.tag || ''),
          image: mainImage, image_url: mainImage, images,
          price: data.price ?? null,
          compare_at_price: data.compare_at_price ?? null,
          mrp: data.compare_at_price ?? null,
          stock: data.stock ?? 0,
        };
      })
      .filter(Boolean);

    return NextResponse.json(
      {
        products,
        configured: true,
      },
      {
        headers: {
          'Cache-Control':
            'no-store, no-cache, must-revalidate, proxy-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
        },
      }
    );
  } catch (error) {
    console.error('Products API error:', error);

    return NextResponse.json(
      {
        products: [],
        configured: false,
        error: 'Catalogue is temporarily unavailable.',
      },
      {
        status: 500,
        headers: {
          'Cache-Control': 'no-store',
          Pragma: 'no-cache',
          Expires: '0',
        },
      }
    );
  }
}
