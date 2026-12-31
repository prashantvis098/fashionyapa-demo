import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'Fashionyapa — Little things. Lovely looks.', description: 'Shop curated makeup, lip care and beauty combos at Fashionyapa. Discover your everyday favourites with secure prepaid checkout and clear delivery details.' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
