import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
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

function getDeviceId(req) {
  const hwid =
    req.headers['x-hwid'] ||
    req.headers['x-device-id'] ||
    req.headers['user-agent'] ||
    'unknown';
  return crypto.createHash('sha256').update(String(hwid)).digest('hex').slice(0, 16);
}

export default async function handler(req, res) {
  const key = typeof req.query.key === 'string' ? req.query.key.trim() : '';

  let settings;
  try {
    settings = (await redis.get(SETTINGS_KEY)) || loadFallbackConfig();
  } catch {
    settings = loadFallbackConfig();
  }

  const allowedKeys = new Set((settings.keys || []).map((k) => String(k).trim()).filter(Boolean));
  if (!key || !allowedKeys.has(key)) {
    res.status(401).setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('Invalid or missing subscription key');
  }

  // Проверка лимита устройств (если maxDevices > 0)
  const maxDevices = Number(settings.maxDevices) || 0;
  if (maxDevices > 0) {
    try {
      const deviceKey = `zero_sub_vpn:devices:${key}`;
      const deviceId = getDeviceId(req);
      const devices = (await redis.smembers(deviceKey)) || [];

      if (!devices.includes(deviceId) && devices.length >= maxDevices) {
        res.status(403).setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.end(`Device limit reached (${maxDevices})`);
      }

      if (!devices.includes(deviceId)) {
        await redis.sadd(deviceKey, deviceId);
      }
    } catch {
      // Если Redis временно недоступен, не блокируем подписку
    }
  }

  const title = settings.title || 'HalyavaVpn';
  const description = settings.description || '';
  const channelUrl = settings.channelUrl || 'https://t.me/HalyavaVpnz';
  const updateInterval = String(settings.updateInterval || 6);

  const GB = 1024 * 1024 * 1024;
  const totalBytes = Math.round((Number(settings.trafficTotalGB) || 0) * GB);
  const usedBytes = Math.round((Number(settings.trafficUsedGB) || 0) * GB);

  let expireUnix = 0;
  if (settings.expireDate) {
    const parsed = Math.floor(new Date(settings.expireDate + 'T23:59:59Z').getTime() / 1000);
    if (!Number.isNaN(parsed) && parsed > 0) expireUnix = parsed;
  }

  const payload = (settings.configs || []).join('\n');
  const encodedBody = Buffer.from(payload, 'utf-8').toString('base64');

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Profile-Title', `base64:${Buffer.from(title, 'utf-8').toString('base64')}`);
  if (description) {
    res.setHeader('Announce', `base64:${Buffer.from(description, 'utf-8').toString('base64')}`);
  }
  res.setHeader('Profile-Web-Page-Url', channelUrl);
  res.setHeader('Support-Url', channelUrl);
  res.setHeader('Profile-Update-Interval', updateInterval);
  res.setHeader(
    'Subscription-Userinfo',
    `upload=0; download=${usedBytes}; total=${totalBytes}; expire=${expireUnix}`
  );

  return res.status(200).end(encodedBody);
}
