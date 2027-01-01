
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Truck,
  ShieldCheck,
} from 'lucide-react';

import { products, getPreviewCatalogue } from '@/lib/products';
import { cache } from 'react';
import type { Metadata } from 'next';
import AddToCartButton from './product-actions';
import ProductGallery from './product-gallery';
import { adminDb } from '@/lib/firebase/admin';

export const dynamic = 'force-dynamic';

const loadProduct = cache(async (id: string) => {
  const productId = Number(id);
  if (!Number.isSafeInteger(productId) || productId <= 0) return undefined;

  let product: ((typeof products)[number] & { images?: string[]; stock?: number }) | undefined;

  try {
    if (process.env.VERCEL_ENV === 'preview' && !process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      const catalogue = await getPreviewCatalogue();
      return catalogue.find((item: { id: number }) => item.id === productId) as typeof product;
    }
    const db = adminDb();

    const byId = await db.collection('products').doc(String(id)).get();

    const queryMatch = byId.exists
      ? undefined
      : (
          await db
            .collection('products')
            .where('storefront_id', '==', productId)
            .limit(1)
            .get()
        ).docs[0];

    const match = byId.exists ? byId : queryMatch;

    if (match?.exists) {
      const data = match.data();

      if (data?.is_active === true) {
        const fallbackProduct = products.find(
          (item) => item.id === Number(data.storefront_id || id),
        );

        product = {
          id: Number(data.storefront_id || id),
          name: String(data.name || ''),
          subtitle: String(data.subtitle || data.description || ''),
          price:
            data.price == null
              ? (fallbackProduct?.price ?? null)
              : Number(data.price),
          stock: data.stock == null || !Number.isFinite(Number(data.stock)) ? undefined : Math.max(0, Math.floor(Number(data.stock))),
          tag: String(data.tag || 'VIRAL COMBO'),
          image: String(data.image_url || data.image || ''),
          images: Array.isArray(data.images) ? data.images : [],
          description: String(data.description || ''),
        } as typeof product;
      } else {
        product = undefined;
      }
    }
  } catch (error) {
    console.error('Could not load product from Firestore:', error);
  }

  return product;
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const product = await loadProduct((await params).id);
  if (!product) return { title: 'Product not found | Fashionyapa', robots: { index: false, follow: false } };
  const description = (product.description || product.subtitle || 'Shop this curated beauty combo at Fashionyapa.').replace(/\s+/g, ' ').slice(0, 158);
  const url = 'https://www.fashionyapa.com/product/' + product.id;
  return { title: product.name + ' | Fashionyapa', description, alternates: { canonical: url }, openGraph: { title: product.name + ' | Fashionyapa', description, url, images: product.image ? [product.image] : [] } };
}

export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const productId = Number((await params).id);
  const product = await loadProduct((await params).id);
  if (!product) notFound();

  const hasPrice = typeof product.price === 'number' && Number.isFinite(product.price) && product.price > 0;
  const removeStalePriceNote = (text: string) => hasPrice ? text.replace(/Final selling price awaiting confirmation\.?/gi, '').trim() : text;
  const description = removeStalePriceNote(product.description || '');
  const subtitle = removeStalePriceNote(product.subtitle || '');

  // Keep the legacy image fallback and include uploaded gallery photos.
  const fallbackImage =
    productId === 8
      ? '/images/combos/combo-8/image-3.webp'
      : `/images/combos/combo-${productId}/image-1.webp`;

  const savedImage = String(product.image || '').trim();

  const isOldBrokenPath =
    /^\/images\/combos\/combo-\d+\.png$/i.test(savedImage);

  const mainImage =
    savedImage && !isOldBrokenPath
      ? savedImage
      : fallbackImage;

  const galleryImages = Array.from(new Set([mainImage, ...(product.images || [])]
    .filter((image): image is string => typeof image === "string" && image.trim().length > 0)
    .map((image) => image.trim())
    .filter((image) => !/^\/images\/combos\/combo-\d+\.png$/i.test(image))));

  return (
    <main className="detail-page">
      <div className="detail-topbar">
        <Link href="/#products">
          <ArrowLeft size={16} />
          Back to Viral Combos
        </Link>

        <Link href="/checkout">
          Shopping bag
          <ArrowRight size={15} />
        </Link>
      </div>

      <div className="detail-layout">
        {galleryImages.length > 1 ? (
          <ProductGallery images={galleryImages} name={product.name} />
        ) : (
        <div
          className="product-gallery"
          style={{
            width: '100%',
            minWidth: 0,
          }}
        >
          <div
            style={{
              width: '100%',
              aspectRatio: '1 / 1',
              overflow: 'hidden',
              borderRadius: '14px',
              background: '#f6e8e3',
            }}
          >
            <img
              src={mainImage}
              alt={product.name}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                display: 'block',
              }}
            />
          </div>
        </div>
        )}

        <div className="detail-copy">
          <p className="detail-eyebrow">
            FASHIONYAPA · VIRAL COMBOS
          </p>

          <h1>{product.name}</h1>

          {subtitle && subtitle !== description && (
            <p className="detail-subtitle">{subtitle}</p>
          )}

          <div className="detail-price">
            {!hasPrice
              ? 'Price to be confirmed'
              : `₹${product.price!.toLocaleString('en-IN')}`}
          </div>

          {description && <p className="detail-description" style={{ whiteSpace: "pre-line" }}>{description}</p>}

          <ul className="detail-points">
            <li>
              <CheckCircle2 size={17} />
              Carefully curated beauty essentials
            </li>

            <li>
              <Truck size={17} />
              Estimated delivery in 7–10 days
            </li>

            <li>
              <ShieldCheck size={17} />
              Secure full prepaid online payment
            </li>
          </ul>

          <AddToCartButton
            productId={product.id}
            disabled={!hasPrice}
            stock={product.stock}
          />

          {!hasPrice && (
            <p className="detail-pending">
              We’ll enable ordering once the selling price is confirmed.
            </p>
          )}

          <div className="detail-policy">
            <strong>Shipping</strong>
            <span>
              ₹49 below ₹1,999 · Free on orders of ₹1,999 and above
            </span>

            <strong>Returns</strong>
            <span>
              No return or exchange, as provided by the brand.
              Please review the policy before ordering.
            </span>
          </div>
        </div>
      </div>
    </main>
  );
}
