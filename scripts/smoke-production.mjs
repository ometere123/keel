const base = process.env.PRODUCTION_URL;
if (!base) { console.log('Production smoke skipped: set PRODUCTION_URL to a deployed KEEL URL.'); process.exit(0); }
for (const path of ['/api/health', '/api/market']) {
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`);
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  console.log(`PRODUCTION PASS ${path}`);
}
