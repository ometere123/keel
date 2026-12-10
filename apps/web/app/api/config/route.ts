import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    privyAppId: process.env.NEXT_PUBLIC_PRIVY_APP_ID || process.env.PRIVY_APP_ID || null,
    apiUrl: process.env.NEXT_PUBLIC_API_URL || null,
    modes: { paper: process.env.ENABLE_PAPER !== 'false', liveExecution: false },
  });
}
