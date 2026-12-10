import { afterEach, describe, expect, it } from 'vitest';
import { fetchSimplePrices } from './intelligence';

describe('CoinGecko dependency ablation', () => {
  const previous = process.env.KEEL_ABLATION;
  afterEach(() => {
    if (previous === undefined) delete process.env.KEEL_ABLATION;
    else process.env.KEEL_ABLATION = previous;
  });

  it('fails closed server-side when CoinGecko is ablated', async () => {
    process.env.KEEL_ABLATION = 'coingecko';
    await expect(fetchSimplePrices(['solana'])).rejects.toThrow('CoinGecko dependency ablated');
  });
});
