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
const routes = ['/overview', '/markets', '/positions', '/decision-lab', '/execution', '/risk', '/activity', '/settings'];

async function visit(path, label) {
  const response = await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (!response || response.status() >= 400) throw new Error(`${path} returned ${response?.status()}`);
  await page.waitForTimeout(700);
  const title = await page.locator('h1, h2').first().textContent();
  if (!title?.trim()) throw new Error(`${path} has no visible page heading`);
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)) throw new Error(`${path} overflows horizontally`);
  if (page.url().includes('#')) throw new Error(`${path} used hash navigation`);
  if (label) await page.screenshot({ path: `${output}/${label}.png`, fullPage: true });
  console.log(`BROWSER PASS ${path} — ${title.trim()}`);
}

await page.setViewportSize({ width: 1440, height: 1000 });
await visit('/', 'keel-desktop');
await visit('/markets');
await page.locator('a[href="/decision-lab"]').first().click();
await page.waitForTimeout(900);
if (!page.url().endsWith('/decision-lab')) throw new Error('client navigation did not reach decision lab');
await page.goBack();
await page.waitForTimeout(700);
if (!page.url().endsWith('/markets')) throw new Error('back navigation did not restore markets');

await page.setViewportSize({ width: 1024, height: 900 });
await visit('/decision-lab', 'keel-tablet');

await page.setViewportSize({ width: 390, height: 844 });
await visit('/', 'keel-mobile');
await visit('/execution');

for (const route of routes) await visit(route);
await browser.close();
