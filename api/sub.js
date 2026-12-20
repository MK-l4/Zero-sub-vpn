import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const URI_PREFIXES = [
  'vless://',
  'vmess://',
  'trojan://',
  'hysteria2://',
  'hy2://',
  'ss://',
  'ssr://',
  'tuic://',
  'wireguard://',
];

function isLink(str) {
  if (typeof str !== 'string') return false;
  const s = str.trim();
  return URI_PREFIXES.some((p) => s.startsWith(p));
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

  const candidates = [
    path.join(process.cwd(), 'configs.json'),
    path.join(__dirname, '..', 'configs.json'),
    path.join(process.cwd(), 'config.json'),
  ];

  let rawText = null;
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        rawText = fs.readFileSync(filePath, 'utf-8').trim();
        break;
      }
    } catch {}
  }

  if (rawText === null) {
    res.status(500).setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('configs.json not found');
  }

  const profileTitle = 'ZERO VPN 🔥';
  const announceText = [
    '🔥ZERO VPN',
    '💬CHANNEL - BUNKER_KOTA',
    '⚙️Обновите если не работает',
  ].join('\n');
  const channelUrl = 'https://t.me/BUNKER_KOTA';
  const expireUnix = Math.floor(new Date('2030-01-01T23:59:59Z').getTime() / 1000);

  res.status(200);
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

  // 1. Если в configs.json просто вставлены ссылки (даже не в JSON-формате)
  const rawLines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (rawLines.length > 0 && rawLines.every(isLink)) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end(rawLines.join('\n'));
  }

  // 2. Иначе парсим как JSON
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (e) {
    res.status(500).setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end(`Invalid configs.json: ${e.message}`);
  }

  const payload =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Array.isArray(parsed.configs)
      ? parsed.configs
      : parsed;

  // Если внутри массив ссылок ["vless://...", "hy2://..."] — отдаём как текст по строкам
  if (Array.isArray(payload) && payload.length > 0 && payload.every(isLink)) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end(payload.map((s) => s.trim()).join('\n'));
  }

  // Во всех остальных случаях отдаём как JSON
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.end(JSON.stringify(payload, null, 2));
}
