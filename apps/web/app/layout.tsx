import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Workspace } from '../components/workspace';

export const metadata: Metadata = {
  title: 'KEEL — Capital Decision Lab',
  description: 'CoinGecko-led capital intelligence for Solana liquidity, execution and risk decisions.',
};

export const viewport: Viewport = { themeColor: '#edf0f8', colorScheme: 'light' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500;600&display=swap" />
      </head>
      <body>
        {/* Workspace state lives here so it survives navigation; route pages render nothing themselves. */}
        <Workspace />
        {children}
      </body>
    </html>
  );
}
