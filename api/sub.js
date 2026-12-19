import fs from 'fs';
import path from 'path';

// Кодируем русский текст и эмодзи в Base64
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
    try {
      return JSON.parse(data.result);
    } catch {
      return null;
    }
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
  const fallbackKey = process.env.SUB_SECRET || 'parol123';

  const redisUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  // Загружаем подписки из панели (если Redis подключён)
  let panelData = null;
  let sub = null;

  if (redisUrl && redisToken) {
    try {
      panelData = await redisGetJson(redisUrl, redisToken, 'panel_data');
      if (panelData && Array.isArray(panelData.subs)) {
        sub = panelData.subs.find(
          (s) => (key && s.key === key) || (id && s.id === id)
        );
      }
    } catch (e) {
      console.error('Ошибка чтения panel_data из Redis:', e);
    }
  }

  // Проверка доступа: либо совпал ключ/id подписки из панели, либо env-ключ
  const allowedByEnv = key && key === fallbackKey;
  if (!sub && !allowedByEnv) {
    return res.status(403).json({ error: 'Access denied' });
  }

  // Настройки подписки (из панели или значения по умолчанию)
  const subName = (sub && sub.name) || 'ZERO VPN';
  const isBanned = Boolean(sub && sub.banned);
  const maxDevices = Number(sub?.maxDevices ?? 10000);
  const expireDateStr = sub?.expireDate
    ? `${sub.expireDate}T23:59:59Z`
    : '2027-01-01T00:00:00Z';
  const limitBytes = Math.max(0, Number(sub?.trafficLimitGb ?? 0)) * 1024 * 1024 * 1024;
  const usedBytes = Math.max(0, Number(sub?.trafficUsedGb ?? 0)) * 1024 * 1024 * 1024;

  // ID устройства (HWID из клиента или IP)
  const deviceId =
    req.headers['x-hwid'] ||
    req.headers['hwid'] ||
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'unknown';

  // TG-юзернейм (из ?tg=... или заголовков, если клиент передаёт)
  const rawTg =
    tg ||
    req.headers['x-tg-user'] ||
    req.headers['x-telegram-username'] ||
    '';

  let isLimitExceeded = false;
  const keyScope = (sub && sub.key) || key || 'default';

  if (redisUrl && redisToken) {
    try {
      // Фиксация TG-юзернейма в панели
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

      // Учёт устройств по лимиту
      if (deviceId !== 'unknown' && maxDevices > 0) {
        const redisKey = `devices:${keyScope}`;
        const getRes = await fetch(`${redisUrl}/smembers/${encodeURIComponent(redisKey)}`, {
          headers: { Authorization: `Bearer ${redisToken}` },
          cache: 'no-store',
        });
        const data = await getRes.json();
        const devices = Array.isArray(data?.result) ? data.result : [];

        if (!devices.includes(deviceId)) {
          if (devices.length >= maxDevices) {
            isLimitExceeded = true;
          } else {
            await fetch(
              `${redisUrl}/sadd/${encodeURIComponent(redisKey)}/${encodeURIComponent(deviceId)}`,
              { headers: { Authorization: `Bearer ${redisToken}` } }
            );
          }
        }
      }
    } catch (e) {
      console.error('Ошибка базы данных:', e);
    }
  }

  // Заголовки подписки
  res.setHeader('Profile-Title', toBase64(subName));

  const description = isBanned
    ? '⛔️ ВЫ ЗАБАНЕНЫ\n💬 КАНАЛ - BUNKER_KOTA'
    : isLimitExceeded
      ? `⛔️ ЛИМИТ УСТРОЙСТВ ИСЧЕРПАН (МАКС: ${maxDevices})\n💬 ПИШИТЕ В КАНАЛ - BUNKER_KOTA`
      : `${subName} ⚡️\n💬 КАНАЛ - BUNKER_KOTA\n🔄 ОБНОВИТЕ ПОДПИСКУ ЕСЛИ НЕ РАБОТАЕТ`;

  res.setHeader('Announce', toBase64(description));

  const expireTimestamp = Math.floor(new Date(expireDateStr).getTime() / 1000) || 0;
  res.setHeader(
    'Subscription-Userinfo',
    `upload=0; download=${Math.floor(usedBytes)}; total=${Math.floor(limitBytes)}; expire=${expireTimestamp}`
  );
  res.setHeader('Profile-Update-Interval', '6');
  res.setHeader('Profile-Web-Page-Url', 'https://t.me');

  // 1. БАН — отдаём VLESS с текстом «ты забанен»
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
              vnext: [
                {
                  address: '127.0.0.1',
                  port: 443,
                  users: [{ id: '00000000-0000-0000-0000-000000000000', encryption: 'none' }],
                },
              ],
            },
          },
        ],
      });
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(200).send(Buffer.from(banVless).toString('base64'));
  }

  // 2. ЛИМИТ УСТРОЙСТВ — отдаём заглушку
  if (isLimitExceeded) {
    const errorVless = `vless://00000000-0000-0000-0000-000000000000@127.0.0.1:443?type=tcp&security=none#${encodeURIComponent(`⛔️ Лимит устройств (${maxDevices}/${maxDevices})`)}`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(200).send(Buffer.from(errorVless).toString('base64'));
  }

  // 3. РЕЖИМ JSON из панели (для Happ / INCY)
  if (sub && (format === 'json' || sub.mode === 'json') && sub.jsonConfig && sub.jsonConfig.trim()) {
    try {
      const parsed = JSON.parse(sub.jsonConfig);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(200).json(parsed);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON in panel' });
    }
  }

  // 4. VLESS-КОНФИГИ из панели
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

  // 5. Фолбэк на локальный config.json
  const localConfig = readLocalConfig();
  if (localConfig) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).json(localConfig);
  }

  return res.status(404).json({ error: 'No configs found' });
}
