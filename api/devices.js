export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();

  const token = req.headers['x-auth-token'];
  if (token !== 'zeroNEW_session_ok') {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { key } = req.body || {};
  if (!key) {
    return res.status(400).json({ error: 'Missing key' });
  }

  const redisUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (!redisUrl || !redisToken) {
    return res.status(500).json({ error: 'Redis not configured' });
  }

  const redisKey = `devices:${key}`;
  const r = await fetch(`${redisUrl}/del/${encodeURIComponent(redisKey)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${redisToken}` },
  });

  if (!r.ok) {
    return res.status(500).json({ error: 'Failed to clear devices' });
  }

  return res.status(200).json({ ok: true, cleared: redisKey });
}
