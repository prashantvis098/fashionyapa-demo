import type { MetadataRoute } from 'next';
import { adminDb } from '@/lib/firebase/admin';

export const dynamic = 'force-dynamic';
const base = 'https://www.fashionyapa.com';
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (process.env.VERCEL_ENV === 'preview') return [];
  const pages: MetadataRoute.Sitemap = [ { url: base }, { url: base + '/privacy-policy' }, { url: base + '/terms' } ];
  try {
    const snap = await adminDb().collection('products').where('is_active', '==', true).get();
    const seen = new Set<number>();
    for (const doc of snap.docs) {
      const data = doc.data();
      const id = Number(data.storefront_id ?? data.id ?? doc.id);
      if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue;
      seen.add(id);
      const updated = new Date(String(data.updated_at || ''));
      pages.push({ url: base + '/product/' + id, ...(Number.isFinite(updated.getTime()) ? { lastModified: updated } : {}) });
    }
  } catch (error) { console.error('Could not generate product sitemap:', error); }
  return pages;
}
