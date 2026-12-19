import fs from 'fs';
import path from 'path';

// Кодируем русский текст и эмодзи в Base64
const toBase64 = (str) => 'base64:' + Buffer.from(str, 'utf8').toString('base64');

export default async function handler(req, res) {
  const { key } = req.query;
  const MY_KEY = process.env.SUB_SECRET || 'parol123';

  // Проверка пароля из ссылки (?key=parol123)
  if (key !== MY_KEY) {
    return res.status(403).json({ error: 'Access denied' });
  }

  // =================================================================
  // НАСТРОЙКИ ЛИМИТА И СРОКА (МЕНЯТЬ ЗДЕСЬ)
  // =================================================================
  const MAX_DEVICES = 10000; // <-- МАКСИМУМ УСТРОЙСТВ НА ОДИН КЛЮЧ
  const EXPIRE_DATE = '2027-01-01T00:00:00Z'; // <-- ДАТА ОКОНЧАНИЯ ПОДПИСКИ (ГГГГ-ММ-ДД)
  // =================================================================

  // Определяем ID устройства (берем HWID из заголовков приложения или IP-адрес)
  const deviceId =
    req.headers['x-hwid'] ||
    req.headers['hwid'] ||
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'unknown';

  // Проверяем и записываем устройство через Upstash Redis (если подключен на Vercel)
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  let isLimitExceeded = false;

  if (redisUrl && redisToken && deviceId !== 'unknown') {
    const redisKey = `devices:${key}`;
    try {
      // Получаем список уже привязанных устройств
      const getRes = await fetch(`${redisUrl}/smembers/${encodeURIComponent(redisKey)}`, {
        headers: { Authorization: `Bearer ${redisToken}` },
      });
      const data = await getRes.json();
      const devices = data.result || [];

      // Если устройства еще нет в списке
      if (!devices.includes(deviceId)) {
        if (devices.length >= MAX_DEVICES) {
          isLimitExceeded = true; // Лимит исчерпан!
        } else {
          // Добавляем новое устройство в базу
          await fetch(
            `${redisUrl}/sadd/${encodeURIComponent(redisKey)}/${encodeURIComponent(deviceId)}`,
            { headers: { Authorization: `Bearer ${redisToken}` } }
          );
        }
      }
    } catch (e) {
      console.error('Ошибка базы данных:', e);
    }
  }

  // 1. Название подписки
  res.setHeader('Profile-Title', toBase64('ZERO VPN'));

  // 2. Описание / Баннер объявления
  const description = isLimitExceeded
    ? `⛔️ ЛИМИТ УСТРОЙСТВ ИСЧЕРПАН (МАКС: ${MAX_DEVICES})\n💬 ПИШИТЕ В КАНАЛ - BUNKER_KOTA`
    : 'ZERO VPN ⚡️\n💬КАНАЛ - BUNKER_KOTA\n🔄ОБНОВИТЕ ПОДПИСКУ ЕСЛИ НЕ РАБОТАЕТ';
  res.setHeader('Announce', toBase64(description));

  // 3. Срок действия подписки
  const expireTimestamp = Math.floor(new Date(EXPIRE_DATE).getTime() / 1000);
  res.setHeader('Subscription-Userinfo', `upload=0; download=0; total=0; expire=${expireTimestamp}`);

  // 4. Автообновление каждые 6 часов и ссылка на Telegram
  res.setHeader('Profile-Update-Interval', '6');
  res.setHeader('Profile-Web-Page-Url', 'https://t.me');

  // ЕСЛИ ЛИМИТ ЗАПОЛНЕН — ОТДАЕМ VLESS-ЗАГЛУШКУ С ОШИБКОЙ
  if (isLimitExceeded) {
    const errorVless = `vless://00000000-0000-0000-0000-000000000000@127.0.0.1:443?type=tcp&security=none#${encodeURIComponent(`⛔️ Лимит устройств (${MAX_DEVICES}/${MAX_DEVICES}) | @BUNKER_KOTA`)}`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(200).send(Buffer.from(errorVless).toString('base64'));
  }

  // ЕСЛИ ВСЁ ОК — ЧИТАЕМ И ОТДАЕМ ВАШ config.json
  const filePath = path.join(process.cwd(), 'config.json');
  const config = JSON.parse(fs.readFileSync(filePath, 'utf8'));

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(200).json(config);
}
