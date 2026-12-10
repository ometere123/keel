import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    product: 'keel-capital-decision-lab',
    version: '0.1.0',
    modes: { liveIntelligence: true, paper: process.env.ENABLE_PAPER !== 'false', localProtocol: true, liveExecution: false },
    capabilities: { coingeckoSimplePrice: true, coingeckoPoolDiscovery: true, coingeckoLiquidityEvents: true, coingeckoHistoricalOhlcv: true, coingeckoHistoricalHedge: true, jupiterQuoteOnly: true, orcaExactOwnerAccounting: true, phoenixVenueRisk: false, d1PaperActivity: Boolean(process.env.NEXT_PUBLIC_API_URL) },
    providers: {
      coingecko: Boolean(process.env.COINGECKO_API_KEY || process.env.COINGECKO_PRO_API_KEY),
      jupiter: Boolean(process.env.JUPITER_API_KEY),
      helius: Boolean(process.env.HELIUS_API_KEY),
      privy: Boolean(process.env.PRIVY_APP_ID || process.env.NEXT_PUBLIC_PRIVY_APP_ID),
    },
    gates: {
      mainnetSend: process.env.ALLOW_MAINNET_SEND === 'true',
      liveSpot: process.env.ENABLE_LIVE_SPOT === 'true',
      liveLp: process.env.ENABLE_LIVE_LP === 'true',
      livePerps: process.env.ENABLE_LIVE_PERPS === 'true',
    },
    generatedAt: new Date().toISOString(),
  });
}
