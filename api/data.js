import { Redis } from '@upstash/redis';

let memoryStore = { subs: [] };

function getRedis() {
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    return Redis.fromEnv();
  }
  return null;
}

export default async function handler(req, res) {
  const token = req.headers['x-auth-token'];
  if (token !== 'zeroNEW_session_ok') {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const redis = getRedis();

  if (req.method === 'GET') {
    const data = redis ? (await redis.get('panel_data')) || { subs: [] } : memoryStore;
    return res.status(200).json(data);
  }

  if (req.method === 'POST') {
    const payload = req.body || { subs: [] };
    if (redis) {
      await redis.set('panel_data', payload);
    } else {
      memoryStore = payload;
    }
    return res.status(200).json({ ok: true });
  }

  return res.status(405).end();
}
