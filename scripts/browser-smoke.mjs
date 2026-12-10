import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const base = (process.env.BROWSER_BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const output = 'docs/screenshots';
fs.mkdirSync(output, { recursive: true });
const executablePath = process.env.CHROME_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const browser = await chromium.launch({ headless: true, executablePath, args: executablePath ? ['--no-sandbox'] : undefined });
const page = await browser.newPage();

async function visit(path, label) {
  const response = await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (!response || response.status() >= 400) throw new Error(`${path} returned ${response?.status()}`);
  await page.waitForTimeout(700);
  const title = await page.locator('h1, h2').first().textContent();
  if (!title?.trim()) throw new Error(`${path} has no visible page heading`);
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)) throw new Error(`${path} overflows horizontally`);
  if (label) await page.screenshot({ path: `${output}/${label}.png`, fullPage: true });
  console.log(`BROWSER PASS ${path} — ${title.trim()}`);
}

await page.setViewportSize({ width: 1440, height: 1000 });
await visit('/', 'keel-desktop');
for (const id of ['markets', 'positions', 'lab', 'execution', 'risk', 'activity']) {
  if (!(await page.locator(`#${id}`).count())) throw new Error(`section #${id} missing`);
}
await visit('/decision-lab'); // legacy route redirects to the lab section
if (!page.url().endsWith('/#lab')) throw new Error('legacy route did not redirect to the lab section');
await page.setViewportSize({ width: 1024, height: 900 });
await visit('/', 'keel-tablet');
await page.setViewportSize({ width: 390, height: 844 });
await visit('/', 'keel-mobile');
await browser.close();
