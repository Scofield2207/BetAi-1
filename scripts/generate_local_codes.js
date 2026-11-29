const crypto = require('crypto');
const fetch = global.fetch || require('node-fetch');

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

async function createBatch(count, durationDays, planName) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    codes.push({ code: generateCode(), is_active: true, is_used: false, duration_days: durationDays, plan: planName, created_at: new Date().toISOString() });
  }

  const res = await fetch('http://localhost:5000/admin/create-codes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-key': 'admin_key' },
    body: JSON.stringify({ codes })
  });
  const json = await res.json();
  console.log('Created:', json);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.log('Usage: node generate_local_codes.js count durationDays planName');
    process.exit(1);
  }
  const [count, durationDays, planName] = args;
  await createBatch(Number(count), Number(durationDays), planName || 'standard');
}

main().catch(e => { console.error(e); process.exit(1); });
