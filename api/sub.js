import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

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
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.configs)) return parsed.configs;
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

  let rawConfigs = readConfigsFromDisk();

  // Резервный импорт на случай, если Vercel бандлит configs.json как модуль
  if (!rawConfigs) {
    try {
      const mod = await import('../configs.json', { with: { type: 'json' } });
      const data = mod.default;
      if (Array.isArray(data)) rawConfigs = data;
      else if (data && Array.isArray(data.configs)) rawConfigs = data.configs;
    } catch {
      rawConfigs = null;
    }
  }

  if (!rawConfigs) {
    res.status(500).setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('Failed to read configs.json');
  }

  const cleanConfigs = rawConfigs
    .map((line) => String(line).trim())
    .filter((line) => line && !line.startsWith('#'));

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
