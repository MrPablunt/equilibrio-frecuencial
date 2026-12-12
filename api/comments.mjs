const TARGET = 'https://tbtmasteringbot-to59gno55ph.qoder.website/functions/v1/app/api/comments';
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
    const text = await upstream.text();
    res
      .status(upstream.status)
      .setHeader('content-type', upstream.headers.get('content-type') || 'application/json')
      .send(text);
  } catch {
    res.status(502).json({ error: 'upstream_unreachable' });
  }
}
