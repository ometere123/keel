import { Connection, PublicKey, type AccountInfo } from '@solana/web3.js';
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, unpackMint } from '@solana/spl-token';
import BN from 'bn.js';
import { ProxyAgent, setGlobalDispatcher } from 'undici';
import {
  NO_TOKEN_EXTENSION_CONTEXT,
  ORCA_WHIRLPOOL_PROGRAM_ID,
  PDAUtil,
  ParsablePosition,
  ParsableTickArray,
  ParsableWhirlpool,
  PoolUtil,
  PriceMath,
  TickArrayUtil,
  collectFeesQuote,
  collectRewardsQuote,
} from '@orca-so/whirlpools-sdk';
import { fetchTokenPrice } from './intelligence';

const RPC_URL = () => process.env.MAINNET_RPC_URL || (process.env.HELIUS_API_KEY ? `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(process.env.HELIUS_API_KEY)}` : '');
if (process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY) {
  try { setGlobalDispatcher(new ProxyAgent(process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY || '')); } catch { /* direct networking remains the production default */ }
}
const ui = (raw: string, decimals: number) => Number(BigInt(raw)) / 10 ** decimals;
const accountMap = (keys: PublicKey[], values: Array<AccountInfo<Buffer> | null>) => new Map(keys.map((key, index) => [key.toBase58(), values[index]]));

function independentAmounts(liquidity: string, sqrtPrice: string, lower: string, upper: string) {
  const l = BigInt(liquidity); const p = BigInt(sqrtPrice); const a = BigInt(lower); const b = BigInt(upper); const q64 = 1n << 64n;
  if (p <= a) return { tokenARaw: (l * (b - a) * q64 / (a * b)).toString(), tokenBRaw: '0' };
  if (p < b) return { tokenARaw: (l * (b - p) * q64 / (p * b)).toString(), tokenBRaw: (l * (p - a) / q64).toString() };
  return { tokenARaw: '0', tokenBRaw: (l * (b - a) / q64).toString() };
}

async function mintWithProgram(connection: Connection, address: PublicKey) {
  const info = await connection.getAccountInfo(address, 'confirmed');
  if (!info) return null;
  try { return { ...unpackMint(address, info), address, tokenProgram: info.owner }; } catch { return null; }
}

export async function readOrcaPositions(ownerAddress: string, maxPositions = 6) {
  const rpc = RPC_URL();
  if (!rpc) return { status: 'blocked', reason: 'HELIUS_API_KEY or MAINNET_RPC_URL is required for exact Orca reads.' as const, positions: [] };
  const owner = new PublicKey(ownerAddress);
  const connection = new Connection(rpc, { commitment: 'confirmed' });
  const tokenAccountResults = await Promise.all([TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].map((programId) => connection.getParsedTokenAccountsByOwner(owner, { programId }, 'confirmed')));
  const positionMints = tokenAccountResults.flatMap((result) => result.value.map((row) => ({ mint: new PublicKey(row.account.data.parsed.info.mint), amount: row.account.data.parsed.info.tokenAmount.amount, decimals: row.account.data.parsed.info.tokenAmount.decimals }))).filter((row) => row.amount === '1' && row.decimals === 0).slice(0, maxPositions);
  const positionPdas = positionMints.map((row) => PDAUtil.getPosition(ORCA_WHIRLPOOL_PROGRAM_ID, row.mint).publicKey);
  if (!positionPdas.length) return { status: 'no_positions' as const, owner: ownerAddress, observedSlot: await connection.getSlot('confirmed'), positions: [] };
  const positionInfos = await connection.getMultipleAccountsInfo(positionPdas, 'confirmed');
  const decoded = positionPdas.map((address, index) => ({ address, position: positionInfos[index] ? ParsablePosition.parse(address, positionInfos[index]) : null, positionMint: positionMints[index].mint })).filter((row): row is { address: PublicKey; position: NonNullable<ReturnType<typeof ParsablePosition.parse>>; positionMint: PublicKey } => Boolean(row.position));
  if (!decoded.length) return { status: 'partial_decode' as const, owner: ownerAddress, observedSlot: await connection.getSlot('confirmed'), positions: [] };
  const poolKeys = decoded.map((row) => row.position.whirlpool);
  const poolInfos = await connection.getMultipleAccountsInfo(poolKeys, 'confirmed');
  const poolMap = accountMap(poolKeys, poolInfos);
  const poolRows = decoded.map((row) => ({ ...row, poolAddress: row.position.whirlpool, pool: ParsableWhirlpool.parse(row.position.whirlpool, poolMap.get(row.position.whirlpool.toBase58())) })).filter((row): row is typeof row & { pool: NonNullable<ReturnType<typeof ParsableWhirlpool.parse>> } => Boolean(row.pool));
  const tickKeys = poolRows.flatMap((row) => [PDAUtil.getTickArrayFromTickIndex(row.position.tickLowerIndex, row.pool.tickSpacing, row.poolAddress, ORCA_WHIRLPOOL_PROGRAM_ID).publicKey, PDAUtil.getTickArrayFromTickIndex(row.position.tickUpperIndex, row.pool.tickSpacing, row.poolAddress, ORCA_WHIRLPOOL_PROGRAM_ID).publicKey]);
  const mintKeys = poolRows.flatMap((row) => [row.pool.tokenMintA, row.pool.tokenMintB, ...row.pool.rewardInfos.filter((reward) => PoolUtil.isRewardInitialized(reward)).map((reward) => reward.mint)]);
  const allKeys = [...new Map([...tickKeys, ...mintKeys].map((key) => [key.toBase58(), key])).values()];
  const allInfos = await connection.getMultipleAccountsInfo(allKeys, 'confirmed');
  const allMap = accountMap(allKeys, allInfos);
  const slot = await connection.getSlot('confirmed');
  const epoch = Number((await connection.getEpochInfo('confirmed')).epoch);
  const blockTime = await connection.getBlockTime(slot);
  const positions = [];
  for (const row of poolRows) {
    const lowerKey = tickKeys.find((key) => key.equals(PDAUtil.getTickArrayFromTickIndex(row.position.tickLowerIndex, row.pool.tickSpacing, row.poolAddress, ORCA_WHIRLPOOL_PROGRAM_ID).publicKey));
    const upperKey = tickKeys.find((key) => key.equals(PDAUtil.getTickArrayFromTickIndex(row.position.tickUpperIndex, row.pool.tickSpacing, row.poolAddress, ORCA_WHIRLPOOL_PROGRAM_ID).publicKey));
    const lower = lowerKey ? ParsableTickArray.parse(lowerKey, allMap.get(lowerKey.toBase58())) : null;
    const upper = upperKey ? ParsableTickArray.parse(upperKey, allMap.get(upperKey.toBase58())) : null;
    if (!lower || !upper) continue;
    const tickLower = TickArrayUtil.getTickFromArray(lower, row.position.tickLowerIndex, row.pool.tickSpacing);
    const tickUpper = TickArrayUtil.getTickFromArray(upper, row.position.tickUpperIndex, row.pool.tickSpacing);
    const lowerSqrt = PriceMath.tickIndexToSqrtPriceX64(row.position.tickLowerIndex);
    const upperSqrt = PriceMath.tickIndexToSqrtPriceX64(row.position.tickUpperIndex);
    const amounts = PoolUtil.getTokenAmountsFromLiquidity(row.position.liquidity, row.pool.sqrtPrice, lowerSqrt, upperSqrt, false);
    const independent = independentAmounts(row.position.liquidity.toString(), row.pool.sqrtPrice.toString(), lowerSqrt.toString(), upperSqrt.toString());
    const infoA = await mintWithProgram(connection, row.pool.tokenMintA); const infoB = await mintWithProgram(connection, row.pool.tokenMintB);
    if (!infoA || !infoB) continue;
    const rewardMints = await Promise.all(row.pool.rewardInfos.slice(0, 3).map((reward) => PoolUtil.isRewardInitialized(reward) ? mintWithProgram(connection, reward.mint) : Promise.resolve(null)));
    const tokenContext = { ...NO_TOKEN_EXTENSION_CONTEXT, currentEpoch: epoch, tokenMintWithProgramA: infoA, tokenMintWithProgramB: infoB, rewardTokenMintsWithProgram: [rewardMints[0] || null, rewardMints[1] || null, rewardMints[2] || null] as [typeof infoA | null, typeof infoA | null, typeof infoA | null] };
    let feeA: bigint | null = null; let feeB: bigint | null = null; let feeStatus: 'observed' | 'unknown' = 'unknown';
    let rewards: Array<{ mint: string; raw: string; decimals: number }> = []; let rewardStatus: 'observed' | 'zero' | 'unknown' = 'unknown';
    try { const fees = collectFeesQuote({ whirlpool: row.pool, position: row.position, tickLower, tickUpper, tokenExtensionCtx: tokenContext }); feeA = BigInt(fees.feeOwedA.toString()); feeB = BigInt(fees.feeOwedB.toString()); feeStatus = 'observed'; } catch { /* fee quote remains explicitly unknown */ }
    try {
      const initializedRewards = row.pool.rewardInfos.filter((reward) => PoolUtil.isRewardInitialized(reward));
      const rewardQuote = collectRewardsQuote({ whirlpool: row.pool, position: row.position, tickLower, tickUpper, tokenExtensionCtx: tokenContext, timeStampInSeconds: new BN(String(blockTime || Math.floor(Date.now() / 1000))) });
      rewards = rewardQuote.rewardOwed.map((value, index) => value && row.pool.rewardInfos[index]?.mint ? { mint: row.pool.rewardInfos[index].mint.toBase58(), raw: value.toString(), decimals: rewardMints[index]?.decimals ?? 0 } : null).filter((value): value is { mint: string; raw: string; decimals: number } => Boolean(value));
      rewardStatus = initializedRewards.length ? 'observed' : 'zero';
    } catch { /* reward quote remains explicitly unknown */ }
    const priceA = await fetchTokenPrice(row.pool.tokenMintA.toBase58()); const priceB = await fetchTokenPrice(row.pool.tokenMintB.toBase58());
    const q128 = 1n << 128n; const impliedBPerA = Number(BigInt(row.pool.sqrtPrice.toString()) ** 2n) / Number(q128) * 10 ** (infoA.decimals - infoB.decimals);
    const finalPriceA = priceA ?? (priceB !== null && impliedBPerA > 0 ? priceB * impliedBPerA : null);
    const finalPriceB = priceB ?? (priceA !== null && impliedBPerA > 0 ? priceA / impliedBPerA : null);
    const feeAValue = feeA ?? 0n; const feeBValue = feeB ?? 0n;
    const rewardValues = await Promise.all(rewards.map(async (reward) => ({ ...reward, priceUsd: await fetchTokenPrice(reward.mint) })));
    const rewardValueUsd = rewardValues.every((reward) => reward.priceUsd !== null) ? rewardValues.reduce((sum, reward) => sum + ui(reward.raw, reward.decimals) * (reward.priceUsd || 0), 0) : null;
    const valueExcludingUnknownUsd = finalPriceA !== null && finalPriceB !== null ? (ui((BigInt(amounts.tokenA.toString()) + feeAValue).toString(), infoA.decimals) * finalPriceA + ui((BigInt(amounts.tokenB.toString()) + feeBValue).toString(), infoB.decimals) * finalPriceB + (rewardValueUsd || 0)) : null;
    const valueUsd = feeStatus === 'observed' && rewardStatus !== 'unknown' ? valueExcludingUnknownUsd : null;
    positions.push({ address: row.address.toBase58(), positionMint: row.positionMint.toBase58(), pool: row.poolAddress.toBase58(), poolIdentity: { address: row.poolAddress.toBase58(), tokenMintA: infoA.address.toBase58(), tokenMintB: infoB.address.toBase58() }, poolName: `${infoA.address.toBase58().slice(0, 4)} / ${infoB.address.toBase58().slice(0, 4)}`, poolSlot: slot, range: { lower: row.position.tickLowerIndex, upper: row.position.tickUpperIndex, current: row.pool.tickCurrentIndex, active: row.pool.tickCurrentIndex >= row.position.tickLowerIndex && row.pool.tickCurrentIndex < row.position.tickUpperIndex }, liquidityRaw: row.position.liquidity.toString(), tokenA: { mint: infoA.address.toBase58(), decimals: infoA.decimals, raw: amounts.tokenA.toString(), feeRaw: feeA?.toString() || null, feeStatus, priceUsd: finalPriceA }, tokenB: { mint: infoB.address.toBase58(), decimals: infoB.decimals, raw: amounts.tokenB.toString(), feeRaw: feeB?.toString() || null, feeStatus, priceUsd: finalPriceB }, rewards, rewardStatus, positionValueUsd: valueUsd, positionValueUsdExcludingUnknown: valueExcludingUnknownUsd, costBasis: { status: 'unknown-no-deposit-history', usd: null, requiredEvidence: 'finalized IncreaseLiquidity and fee/reward collection history' }, lpVsHold: { status: 'blocked-cost-basis-unknown', poolAddress: row.poolAddress.toBase58(), tokenMints: [infoA.address.toBase58(), infoB.address.toBase58()], reason: 'A same-mark LP-versus-hold result requires reconstructed opening deposits; current principal, fees and rewards remain separately observable.' }, migration: { status: 'quote-required', poolAddress: row.poolAddress.toBase58(), tokenMints: [infoA.address.toBase58(), infoB.address.toBase58()], note: 'Migration cost must use a size-specific quote for the actual underlying token transition.' }, independentCheck: { tokenARaw: independent.tokenARaw, tokenBRaw: independent.tokenBRaw, sdkTokenARaw: amounts.tokenA.toString(), sdkTokenBRaw: amounts.tokenB.toString(), match: independent.tokenARaw === amounts.tokenA.toString() && independent.tokenBRaw === amounts.tokenB.toString() }, source: { protocol: 'Orca Whirlpools', owner: ownerAddress, commitment: 'confirmed', slot } });
  }
  return { status: positions.length ? 'ok' as const : 'partial_decode' as const, owner: ownerAddress, observedSlot: slot, positions };
}
