import fs from 'fs';
import path from 'path';

const toBase64 = (str) => 'base64:' + Buffer.from(str, 'utf8').toString('base64');

async function redisGetJson(redisUrl, redisToken, key) {
  const r = await fetch(`${redisUrl}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${redisToken}` },
    cache: 'no-store',
  });
  if (!r.ok) return null;
  const data = await r.json();
  if (!data || data.result == null) return null;
  if (typeof data.result === 'string') {
    try { return JSON.parse(data.result); } catch { return null; }
  }
  return data.result;
}

async function redisSetJson(redisUrl, redisToken, key, value) {
  await fetch(`${redisUrl}/set/${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${redisToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(value),
  });
}

function readLocalConfig() {
  try {
    const filePath = path.join(process.cwd(), 'config.json');
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  const { key, id, tg, format } = req.query || {};
  const lookup = key || id || '';
  const fallbackKey = process.env.SUB_SECRET || 'parol123';

  if (!lookup) {
    return res.status(400).json({
      error: 'Missing key',
      hint: 'Передайте ?key=ВАШ_КЛЮЧ в ссылке подписки',
    });
  }

  const redisUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  let panelData = null;
  let sub = null;

  if (redisUrl && redisToken) {
    try {
      panelData = await redisGetJson(redisUrl, redisToken, 'panel_data');
      if (panelData && Array.isArray(panelData.subs)) {
        sub = panelData.subs.find(
          (s) => s.key === lookup || s.id === lookup
        );
      }
    } catch (e) {
      console.error('Ошибка чтения panel_data из Redis:', e);
    }
  }

  const allowedByEnv = lookup === fallbackKey;
  if (!sub && !allowedByEnv) {
    return res.status(403).json({ error: 'Access denied' });
  }

  const subName = (sub && sub.name) || 'ZERO VPN';
  const isBanned = Boolean(sub && sub.banned);
  const maxDevices = Number(sub?.maxDevices ?? 10000);
  const expireDateStr = sub?.expireDate
    ? `${sub.expireDate}T23:59:59Z`
    : '2027-01-01T00:00:00Z';
  const limitBytes = Math.max(0, Number(sub?.trafficLimitGb ?? 0)) * 1024 * 1024 * 1024;
  const usedBytes = Math.max(0, Number(sub?.trafficUsedGb ?? 0)) * 1024 * 1024 * 1024;

  const deviceId =
    req.headers['x-hwid'] ||
    req.headers['hwid'] ||
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'unknown';

  const rawTg =
    tg ||
    req.headers['x-tg-user'] ||
    req.headers['x-telegram-username'] ||
    '';

  let devicesCount = 0;
  let isLimitExceeded = false;
  const keyScope = (sub && sub.key) || lookup;

  if (redisUrl && redisToken) {
    try {
      if (rawTg && panelData && sub) {
        const cleanTg = String(rawTg).trim();
        if (cleanTg) {
          const formattedTg = cleanTg.startsWith('@') ? cleanTg : `@${cleanTg}`;
          sub.connectedUsers = Array.isArray(sub.connectedUsers) ? sub.connectedUsers : [];
          if (!sub.connectedUsers.includes(formattedTg)) {
            sub.connectedUsers.push(formattedTg);
            await redisSetJson(redisUrl, redisToken, 'panel_data', panelData);
          }
        }
      }

      if (deviceId !== 'unknown' && maxDevices > 0) {
        const redisKey = `devices:${keyScope}`;
        const getRes = await fetch(`${redisUrl}/smembers/${encodeURIComponent(redisKey)}`, {
          headers: { Authorization: `Bearer ${redisToken}` },
          cache: 'no-store',
        });
        const data = await getRes.json();
        const devices = Array.isArray(data?.result) ? data.result : [];
        devicesCount = devices.length;

        if (!devices.includes(deviceId)) {
          if (devices.length >= maxDevices) {
            isLimitExceeded = true;
          } else {
            await fetch(
              `${redisUrl}/sadd/${encodeURIComponent(redisKey)}/${encodeURIComponent(deviceId)}`,
              { headers: { Authorization: `Bearer ${redisToken}` } }
            );
            devicesCount = devices.length + 1;
          }
        }
      }
    } catch (e) {
      console.error('Ошибка базы данных:', e);
    }
  }

  res.setHeader('Profile-Title', toBase64(subName));

  const template = isBanned
    ? '⛔️ ВЫ ЗАБАНЕНЫ\n💬 КАНАЛ - {channel}'
    : isLimitExceeded
      ? '⛔️ ЛИМИТ УСТРОЙСТВ ИСЧЕРПАН (МАКС: {max})\n💬 ПИШИТЕ В КАНАЛ - {channel}'
      : sub?.description && sub.description.trim()
        ? sub.description.trim()
        : '{name} ⚡️\n💬 КАНАЛ - {channel}\n🔄 ОБНОВИТЕ ПОДПИСКУ ЕСЛИ НЕ РАБОТАЕТ';

  const description = template
    .replaceAll('{name}', subName)
    .replaceAll('{max}', String(maxDevices))
    .replaceAll('{used}', String(devicesCount))
    .replaceAll('{channel}', 'BUNKER_KOTA');

  res.setHeader('Announce', toBase64(description));

  const expireTimestamp = Math.floor(new Date(expireDateStr).getTime() / 1000) || 0;
  res.setHeader(
    'Subscription-Userinfo',
    `upload=0; download=${Math.floor(usedBytes)}; total=${Math.floor(limitBytes)}; expire=${expireTimestamp}`
  );
  res.setHeader('Profile-Update-Interval', '6');
  res.setHeader('Profile-Web-Page-Url', 'https://t.me');

  if (isBanned) {
    const banVless = `vless://00000000-0000-0000-0000-000000000000@127.0.0.1:443?type=tcp&security=none#${encodeURIComponent('ты забанен')}`;
    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(200).json({
        outbounds: [
          {
            protocol: 'vless',
            tag: 'ты забанен',
            settings: {
              vnext: [{ address: '127.0.0.1', port: 443, users: [{ id: '00000000-0000-0000-0000-000000000000', encryption: 'none' }] }],
            },
          },
        ],
      });
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(200).send(Buffer.from(banVless).toString('base64'));
  }

  if (isLimitExceeded) {
    const errorVless = `vless://00000000-0000-0000-0000-000000000000@127.0.0.1:443?type=tcp&security=none#${encodeURIComponent(`⛔️ Лимит устройств (${maxDevices}/${maxDevices})`)}`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(200).send(Buffer.from(errorVless).toString('base64'));
  }

  if (sub && (format === 'json' || sub.mode === 'json') && sub.jsonConfig && sub.jsonConfig.trim()) {
    try {
      const parsed = JSON.parse(sub.jsonConfig);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(200).json(parsed);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON in panel' });
    }
  }

  if (sub && Array.isArray(sub.configs) && sub.configs.length > 0) {
    const lines = sub.configs
      .map((c) => {
        const raw = (c?.link || '').trim();
        if (!raw) return '';
        if (c?.customName && c.customName.trim()) {
          return `${raw.split('#')[0]}#${encodeURIComponent(c.customName.trim())}`;
        }
        return raw;
      })
      .filter(Boolean);

    if (lines.length > 0) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send(Buffer.from(lines.join('\n')).toString('base64'));
    }
  }

  const localConfig = readLocalConfig();
  if (localConfig) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).json(localConfig);
  }

  return res.status(404).json({ error: 'No configs found' });
}
