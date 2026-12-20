import fs from 'fs';
import path from 'path';

export default async function handler(req, res) {
  const key = typeof req.query.key === 'string' ? req.query.key.trim() : '';

  // Читаем ключи из Environment Variables (SUB_KEYS через запятую)
  // Если SUB_KEYS не задана — пускаем с любым ключом, чтобы не ломать работу
  const envKeys = (process.env.SUB_KEYS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  if (envKeys.length > 0 && (!key || !envKeys.includes(key))) {
    res.status(401).setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end('Invalid or missing subscription key');
  }

  // Читаем configs.json из корня проекта
  const configsPath = path.join(process.cwd(), 'configs.json');
  let rawConfigs = [];

  try {
    const fileContent = fs.readFileSync(configsPath, 'utf-8');
    const parsed = JSON.parse(fileContent);

    if (Array.isArray(parsed)) {
      rawConfigs = parsed;
    } else if (parsed && Array.isArray(parsed.configs)) {
      rawConfigs = parsed.configs;
    }
  } catch (err) {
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

  // Дата окончания: 01.01.2030 23:59:59 UTC
  const expireUnix = Math.floor(new Date('2030-01-01T23:59:59Z').getTime() / 1000);

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Profile-Title', `base64:${Buffer.from(profileTitle, 'utf-8').toString('base64')}`);
  res.setHeader('Announce', `base64:${Buffer.from(announceText, 'utf-8').toString('base64')}`);
  res.setHeader('Profile-Web-Page-Url', channelUrl);
  res.setHeader('Support-Url', channelUrl);
  res.setHeader('Profile-Update-Interval', '6');
  // total=0 — безлимит трафика
  res.setHeader(
    'Subscription-Userinfo',
    `upload=0; download=0; total=0; expire=${expireUnix}`
  );

  return res.status(200).end(encodedBody);
}
