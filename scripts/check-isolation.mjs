import { readFile } from 'node:fs/promises';

const files = ['apps/api/worker.ts', 'apps/web/app/api/quote/route.ts'];
const forbidden = [/sendTransaction/i, /sendRawTransaction/i, /privateKey/i, /secretKey/i, /seed phrase/i];
const failures = [];
for (const file of files) {
  const text = await readFile(file, 'utf8');
  for (const pattern of forbidden) if (pattern.test(text)) failures.push(`${file}: ${pattern}`);
}
if (process.env.ALLOW_MAINNET_SEND === 'true') failures.push('ALLOW_MAINNET_SEND must remain false in CI');
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log(`Isolation PASS — ${files.length} boundary files checked; no signing or submission primitives present.`);
