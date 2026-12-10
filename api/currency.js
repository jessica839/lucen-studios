const CONTINENTS = new Set(['AF', 'AN', 'AS', 'EU', 'NA', 'OC', 'SA']);

function currencyFor(headers = {}) {
  const country = String(headers['x-vercel-ip-country'] || '').toUpperCase();
  const continent = String(headers['x-vercel-ip-continent'] || '').toUpperCase();
  if (!country || !CONTINENTS.has(continent)) return 'CHF';
  if (country === 'CH') return 'CHF';
  if (continent === 'EU' || country === 'CY') return 'EUR';
  return 'USD';
}

async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  return res.status(200).json({ currency: currencyFor(req.headers) });
}

module.exports = handler;
module.exports.currencyFor = currencyFor;
