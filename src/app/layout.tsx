import type { Metadata } from 'next';
import './globals.css';
const title = 'Fashionyapa — Little things. Lovely looks.';
const description = 'Shop curated makeup, lip care and beauty combos at Fashionyapa. Discover your everyday favourites with secure prepaid checkout and clear delivery details.';
export const metadata: Metadata = {
  metadataBase: new URL('https://www.fashionyapa.com'),
  title, description,
  openGraph: { title, description, siteName: 'Fashionyapa', type: 'website', locale: 'en_IN' },
  twitter: { card: 'summary', title, description },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const preview = process.env.VERCEL_ENV === 'preview' && process.env.PREVIEW_ENABLE_CHECKOUT !== 'true';
  return <html lang="en-IN"><body>{preview && <div role="status" style={{ background: '#6f423f', color: 'white', textAlign: 'center', padding: '8px 12px', fontSize: 13 }}>Read-only preview · Real orders and payments are disabled.</div>}{children}</body></html>;
}
