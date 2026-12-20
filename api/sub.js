import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function extractConfigString(item) {
  if (typeof item === 'string') {
    return item.trim();
  }
  if (!item || typeof item !== 'object') {
    return '';
  }

  const candidate =
    item.link ??
    item.url ??
    item.uri ??
    item.config ??
    item.value ??
    item.proxy ??
    item.raw ??
    '';

  if (typeof candidate === 'string' && candidate.trim()) {
    return candidate.trim();
  }

  return '';
}

function normalizeConfigsList(data) {
  const list = Array.isArray(data)
    ? data
    : data && Array.isArray(data.configs)
      ? data.configs
      : null;

  if (!list) return null;

  return list
    .map(extractConfigString)
    .filter((line) => line && !line.startsWith('#'));
}

function readConfigsFromDisk() {
  const candidates = [
    path.join(process.cwd(), 'configs.json'),
    path.join(__dirname, '..', 'configs.json'),
    path.join(process.cwd(), 'config.json'),
    path.join(process.cwd(), 'config.txt'),
  ];

  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, 'utf-8').trim();
      if (!raw) continue;

      if (filePath.endsWith('.txt')) {
        return raw
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line && !line.startsWith('#'));
      }

      const parsed = JSON.parse(raw);
      const normalized = normalizeConfigsList(parsed);
      if (normalized) return normalized;
    } catch {
      // Пробуем следующий путь
    }
  }

  return null;
}

export default async function handler(req, res) {
  const key = typeof req.query.key === 'string' ? req.query.key.trim() : '';

  const envKeys = (process.env.SUB_KEYS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  if (envKeys.length > 0 && (!key || !envKeys.includes(key))) {
    res.status(401).setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('Invalid or missing subscription key');
  }

  let cleanConfigs = readConfigsFromDisk();

  if (!cleanConfigs) {
    try {
      const mod = await import('../configs.json', { with: { type: 'json' } });
      cleanConfigs = normalizeConfigsList(mod.default);
    } catch {
      cleanConfigs = null;
    }
  }

  if (!cleanConfigs) {
    res.status(500).setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('Failed to read configs.json');
  }

  const profileTitle = 'ZERO VPN 🔥';
  const announceText = [
    '🔥ZERO VPN',
    '💬CHANNEL - BUNKER_KOTA',
    '⚙️Обновите если не работает',
  ].join('\n');

  const channelUrl = 'https://t.me/BUNKER_KOTA';
  const encodedBody = Buffer.from(cleanConfigs.join('\n'), 'utf-8').toString('base64');
  const expireUnix = Math.floor(new Date('2030-01-01T23:59:59Z').getTime() / 1000);

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Profile-Title', `base64:${Buffer.from(profileTitle, 'utf-8').toString('base64')}`);
  res.setHeader('Announce', `base64:${Buffer.from(announceText, 'utf-8').toString('base64')}`);
  res.setHeader('Profile-Web-Page-Url', channelUrl);
  res.setHeader('Support-Url', channelUrl);
  res.setHeader('Profile-Update-Interval', '6');
  res.setHeader(
    'Subscription-Userinfo',
    `upload=0; download=0; total=0; expire=${expireUnix}`
  );

  return res.status(200).end(encodedBody);
}
