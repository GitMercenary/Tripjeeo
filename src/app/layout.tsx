import type { Metadata, Viewport } from 'next';
import { brand, brandCssVars } from '@/config/brand';
import { Cormorant_Garamond, Figtree } from 'next/font/google';
import './globals.css';

// Hero type (Figtree, 400-800), self-hosted by Next at build time: no request to Google from the guest's phone.
// display: swap, so the text shows at once in the fallback font and never waits for the download. Only the hero uses it.
const body = Figtree({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], display: 'swap', variable: '--font-body',
  fallback: ['system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'] });

// Luxury & Premium section heading and card titles only: an elegant serif (self-hosted by Next, same as Figtree).
const luxe = Cormorant_Garamond({ subsets: ['latin'], weight: ['500', '600', '700'], display: 'swap', variable: '--font-luxe',
  fallback: ['Georgia', 'Times New Roman', 'serif'] });

export const metadata: Metadata = {
  title: { default: brand.name, template: `%s · ${brand.name}` },
  description: brand.tagline,
  icons: { icon: brand.icon },
};

export const viewport: Viewport = { themeColor: brand.colors.primary, width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${body.variable} ${luxe.variable}`}>
      <head>
        <style dangerouslySetInnerHTML={{ __html: brandCssVars() }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
