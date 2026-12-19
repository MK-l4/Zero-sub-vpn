export default function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const { password } = req.body || {};
  if (password === 'zeroNEW') {
    return res.status(200).json({ ok: true, token: 'zeroNEW_session_ok' });
  }
  return res.status(401).json({ ok: false, error: 'Неверный пароль' });
}
