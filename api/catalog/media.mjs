const TARGET = 'https://tbtmasteringbot-to59gno55ph.qoder.website/functions/v1/app/api/catalog/media';
const ORIGIN = 'https://tbtmasteringbot-to59gno55ph.qoder.website';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('allow', 'GET, POST');
    res.status(405).json({ error: 'method_not_allowed' });
    return;
  }
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  const init = {
    method: req.method,
    headers: { origin: ORIGIN, referer: ORIGIN + '/', 'content-type': 'application/json' },
  };
  if (req.method === 'POST') {
    init.body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {});
  }
  try {
    const upstream = await fetch(TARGET + (req.method === 'GET' ? query : ''), init);
    if (req.method === 'GET') {
      // El fragmento viaja como bytes: aqui no se convierte a texto ni a JSON.
      const bytes = Buffer.from(await upstream.arrayBuffer());
      res
        .status(upstream.status)
        .setHeader('content-type', upstream.headers.get('content-type') || 'application/octet-stream')
        .setHeader('cache-control', upstream.headers.get('cache-control') || 'no-store')
        .setHeader('x-content-type-options', 'nosniff')
        .send(bytes);
      return;
    }
    const text = await upstream.text();
    res
      .status(upstream.status)
      .setHeader('content-type', upstream.headers.get('content-type') || 'application/json')
      .send(text);
  } catch {
    res.status(502).json({ error: 'upstream_unreachable' });
  }
}
