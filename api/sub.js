import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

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

  let foundPath = null;
  let rawText = null;
  const errors = [];

  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        rawText = fs.readFileSync(filePath, 'utf-8');
        foundPath = filePath;
        break;
      }
    } catch (e) {
      errors.push(`${filePath}: ${e.message}`);
    }
  }

  if (rawText === null) {
    let dirFiles = [];
    try {
      dirFiles = fs.readdirSync(process.cwd());
    } catch (e) {
      dirFiles = [`readdir error: ${e.message}`];
    }

    res.status(500).setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end(
      `Failed to read configs.json\n` +
      `cwd: ${process.cwd()}\n` +
      `files in cwd: ${dirFiles.join(', ')}\n` +
      `errors: ${errors.join(' | ')}`
    );
  }

  let parsedJson;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (e) {
    res.status(500).setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end(`Invalid JSON in ${foundPath}: ${e.message}`);
  }

  // Если внутри { "configs": [...] } — берём содержимое, иначе отдаём как есть
  const jsonPayload =
    parsedJson && typeof parsedJson === 'object' && !Array.isArray(parsedJson) && Array.isArray(parsedJson.configs)
      ? parsedJson.configs
      : parsedJson;

  const profileTitle = 'ZERO VPN 🔥';
  const announceText = [
    '🔥ZERO VPN',
    '💬CHANNEL - BUNKER_KOTA',
    '⚙️Обновите если не работает',
  ].join('\n');

  const channelUrl = 'https://t.me/BUNKER_KOTA';
  const expireUnix = Math.floor(new Date('2030-01-01T23:59:59Z').getTime() / 1000);

  res.status(200);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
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

  return res.end(JSON.stringify(jsonPayload, null, 2));
}
