export type Product = {
  id: number;
  name: string;
  subtitle: string;
  price: number | null;
  tag: string;
  image: string;
  description: string;
};

// Keep this catalogue aligned with the prices displayed on the homepage.
// Combo 8 remains unavailable for purchase until its price is confirmed.
export const products: Product[] = [
  { id: 1, name: '8-in-1 Beauty Makeup Combo', subtitle: 'MARS, Lakmé & Insight essentials', price: 1300, tag: 'BEAUTY FAVOURITE', image: '/images/combos/combo-1/image-1.webp', description: 'A curated mix of makeup favourites for creating versatile everyday and occasion looks.' },
  { id: 2, name: 'Everyday Beauty Combo', subtitle: 'Everyday skincare and makeup essentials', price: 1162, tag: 'EVERYDAY GLOW', image: '/images/combos/combo-2/image-1.webp', description: 'Everyday beauty essentials brought together in one convenient combo.' },
  { id: 3, name: 'Insight Complete Makeup Combo', subtitle: 'A complete collection of Insight makeup', price: 2063, tag: 'MAKEUP ESSENTIALS', image: '/images/combos/combo-3/image-1.webp', description: 'A coordinated selection of Insight makeup essentials for your beauty routine.' },
  { id: 4, name: 'MARS Makeup Essentials Combo', subtitle: 'Face, eye, lip and nail essentials', price: 2300, tag: 'TRENDING COMBO', image: '/images/combos/combo-4/image-1.webp', description: 'A multi-category makeup set covering face, eyes, lips and nails.' },
  { id: 5, name: 'Swiss Beauty Complete Makeup Combo', subtitle: 'A versatile collection of makeup favourites', price: 3380, tag: 'COMPLETE COLLECTION', image: '/images/combos/combo-5/image-1.webp', description: 'A broad collection of makeup favourites to build out your beauty kit.' },
  { id: 6, name: 'Complete Body Care Combo', subtitle: 'Everyday cleansing and body-care essentials', price: 2300, tag: 'SELF-CARE FAVOURITE', image: '/images/combos/combo-6/image-1.webp', description: 'Body-care essentials grouped for a simple everyday self-care routine.' },
  { id: 7, name: 'Lazy Girl Makeup Combo', subtitle: 'Five essentials for a quick everyday look', price: 1575, tag: 'EASY EVERYDAY LOOK', image: '/images/combos/combo-7/image-1.webp', description: 'Five beauty essentials for a quick everyday look.' },
  { id: 8, name: 'Lip Care Combo', subtitle: 'A curated collection of lip-care and lip-colour essentials', price: null, tag: 'LIP CARE FAVOURITE', image: '/images/combos/combo-8/image-3.webp', description: 'A curated lip-care combo. Confirm the final selling price before accepting orders.' },
];

export const CART_STORAGE_KEY = 'fashionyapa-cart-v1';

// Only used on the server in an explicitly read-only Vercel preview.
// Production credentials are never copied into the preview environment.
export async function getPreviewCatalogue() {
  const response = await fetch('https://www.fashionyapa.com/api/products', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Public catalogue is unavailable.');
  const json = await response.json();
  if (!Array.isArray(json.products) || !json.configured) throw new Error('Public catalogue is unavailable.');
  return json.products.map((data: Record<string, unknown>) => {
    const id = Number(data.storefront_id ?? data.id);
    const safeImage = (value: unknown): value is string => typeof value === 'string' && (value.startsWith('https://') || value.startsWith('/images/'));
    const image = [data.image_url, data.image].find(safeImage) || '';
    return { id, storefront_id: id, name: String(data.name || ''), slug: String(data.slug || ''), subtitle: String(data.subtitle || ''), description: String(data.description || ''), tag: String(data.tag || 'VIRAL COMBO'), category: String(data.category || ''), price: data.price == null || !Number.isFinite(Number(data.price)) ? null : Number(data.price), compare_at_price: data.compare_at_price == null ? null : Number(data.compare_at_price), stock: Number.isFinite(Number(data.stock)) ? Math.max(0, Math.floor(Number(data.stock))) : 0, image, image_url: image, images: Array.isArray(data.images) ? data.images.filter(safeImage) : image ? [image] : [] };
  }).filter((item: { id: number; name: string }) => Number.isSafeInteger(item.id) && item.id > 0 && item.name);
}
