import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const assignmentPattern = /^(?:COINGECKO(?:_PRO)?|JUPITER|HELIUS)_API_KEY[ \t]*=[ \t]*(?!$|["']?["']?$|your_|<)\S+/im;
const secretPattern = /^PRIVY_APP_(?:SECRET|CLIENT_SECRET)[ \t]*=[ \t]*(?!$|["']?["']?$|your_|<)\S+/im;
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const candidates = tracked.filter((file) => !file.includes('node_modules/') && !file.startsWith('.next/') && !file.startsWith('dist-worker/'));
const findings = [];
for (const file of candidates) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { continue; }
  if (assignmentPattern.test(text) || secretPattern.test(text)) findings.push(file);
}

const commits = execFileSync('git', ['rev-list', '--all'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
for (const commit of commits) {
  for (const pattern of [assignmentPattern.source, secretPattern.source]) {
    try {
      execFileSync('git', ['grep', '-I', '-q', '-E', pattern, commit, '--'], { stdio: 'ignore' });
      findings.push(`history:${commit.slice(0, 12)}`);
    } catch { /* no match */ }
  }
}
if (findings.length) {
  console.error(`secret scan failed (${findings.length} redacted findings)`);
  process.exit(1);
}
console.log(`secret scan passed (${candidates.length} tracked files and ${commits.length} commits checked)`);
