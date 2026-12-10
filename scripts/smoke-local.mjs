const base = process.env.SMOKE_URL || 'http://127.0.0.1:3000';
for (const path of ['/api/health', '/api/market', '/api/quote']) {
  const response = await fetch(`${base}${path}`);
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  const body = await response.json();
  if (!body) throw new Error(`${path} returned no JSON`);
  console.log(`SMOKE PASS ${path}`);
}
