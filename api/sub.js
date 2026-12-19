import fs from 'fs';
import path from 'path';

// Кодируем русский текст и эмодзи в Base64, чтобы они корректно отображались в приложениях
const toBase64 = (str) => 'base64:' + Buffer.from(str, 'utf8').toString('base64');

export default function handler(req, res) {
  const { key } = req.query;
  const MY_KEY = process.env.SUB_SECRET || 'parol123';

  // Проверка пароля из ссылки (?key=parol123)
  if (key !== MY_KEY) {
    return res.status(403).json({ error: 'Access denied' });
  }

  // Читаем список серверов из config.json
  const filePath = path.join(process.cwd(), 'config.json');
  const config = JSON.parse(fs.readFileSync(filePath, 'utf8'));

  // 1. Название подписки
  res.setHeader('Profile-Title', toBase64('ZERO VPN'));

  // 2. Описание / Баннер объявления в приложении
  const description = 'ZERO VPN ⚡️\n💬КАНАЛ - BUNKER_KOTA\n🔄ОБНОВИТЕ ПОДПИСКУ ЕСЛИ НЕ РАБОТАЕТ';
  res.setHeader('Announce', toBase64(description));

  // 3. Срок до 1 января 2036 года (2082758400) и бесконечный трафик (total=0)
  res.setHeader('Subscription-Userinfo', 'upload=0; download=0; total=0; expire=2082758400');

  // 4. Автообновление каждые 6 часов и ссылка на ваш Telegram-канал
  res.setHeader('Profile-Update-Interval', '6');
  res.setHeader('Profile-Web-Page-Url', 'https://t.me');

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(200).json(config);
}
