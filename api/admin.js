import fs from 'fs';
import path from 'path';
import { Redis } from '@upstash/redis';

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

const SETTINGS_KEY = 'zero_sub_vpn:settings';

function loadFallbackConfig() {
  const filePath = path.join(process.cwd(), 'configs.json');
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw);
}

function getAuthPassword(req) {
  const header = req.headers['x-admin-password'];
  return typeof header === 'string' ? header.trim() : '';
}

export default async function handler(req, res) {
  const expectedPassword = (
    process.env.SUB_SECRET ||
    process.env.ADMIN_PASSWORD ||
    ''
  ).trim();
  const providedPassword = getAuthPassword(req);

  if (!expectedPassword || providedPassword !== expectedPassword) {
    return res.status(401).json({ error: 'Неверный пароль администратора' });
  }

  try {
    if (req.method === 'GET') {
      let settings = await redis.get(SETTINGS_KEY);
      if (!settings) {
        settings = loadFallbackConfig();
      }
      return res.status(200).json(settings);
    }

    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;

      if (body.action === 'reset_devices' && body.key) {
        await redis.del(`zero_sub_vpn:devices:${String(body.key).trim()}`);
        return res.status(200).json({ ok: true, message: 'Устройства сброшены' });
      }

      const cleanSettings = {
        title: String(body.title || 'HalyavaVpn').trim(),
        description: String(body.description || '').trim(),
        channelUrl: String(body.channelUrl || 'https://t.me/HalyavaVpnz').trim(),
        updateInterval: Number(body.updateInterval) > 0 ? Number(body.updateInterval) : 6,
        expireDate: String(body.expireDate || '').trim(),
        trafficTotalGB: Number(body.trafficTotalGB) >= 0 ? Number(body.trafficTotalGB) : 0,
        trafficUsedGB: Number(body.trafficUsedGB) >= 0 ? Number(body.trafficUsedGB) : 0,
        maxDevices: Number(body.maxDevices) >= 0 ? Number(body.maxDevices) : 0,
        keys: Array.isArray(body.keys)
          ? body.keys.map((k) => String(k).trim()).filter(Boolean)
          : [],
        configs: Array.isArray(body.configs)
          ? body.configs.map((c) => String(c).trim()).filter((c) => c && !c.startsWith('#'))
          : [],
      };

      await redis.set(SETTINGS_KEY, cleanSettings);
      return res.status(200).json({ ok: true, settings: cleanSettings });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ error: 'Ошибка сервера: ' + err.message });
  }
}
