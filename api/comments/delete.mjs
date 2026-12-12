const TARGET = 'https://tbtmasteringbot-to59gno55ph.qoder.website/functions/v1/app/api/comments/delete';
const ORIGIN = 'https://tbtmasteringbot-to59gno55ph.qoder.website';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('allow', 'POST');
    res.status(405).json({ error: 'method_not_allowed' });
    return;
  }
  const body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {});
  try {
    const upstream = await fetch(TARGET, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: ORIGIN,
        referer: ORIGIN + '/',
      },
      body,
    });
    const text = await upstream.text();
    res
      .status(upstream.status)
      .setHeader('content-type', upstream.headers.get('content-type') || 'application/json')
      .send(text);
  } catch {
    res.status(502).json({ error: 'upstream_unreachable' });
  }
}
