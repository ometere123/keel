import { ProxyAgent } from 'undici';

const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy;
const dispatcher = proxyUrl ? new ProxyAgent(proxyUrl) : undefined;

export function upstreamFetch(input: string, init: RequestInit = {}) {
  const options = dispatcher ? { ...init, dispatcher } : init;
  return fetch(input, options as RequestInit & { dispatcher?: ProxyAgent });
}
