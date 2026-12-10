import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'KEEL — Capital Decision Lab',
  description: 'CoinGecko-led capital intelligence for Solana liquidity, execution and risk decisions.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
