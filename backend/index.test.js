const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'betai-admin-test-'));
const databasePath = path.join(testDirectory, 'mock-db.json');
fs.writeFileSync(databasePath, JSON.stringify({ access_codes: [], code_activations: [] }));

process.env.BETAI_MOCK_DB_PATH = databasePath;
process.env.ADMIN_KEY = 'test-admin-secret-with-at-least-32-bytes';
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const app = require('./index');
const server = app.listen(0);

function request(method, route, body, token) {
  const payload = body ? JSON.stringify(body) : '';
  const headers = { 'Content-Type': 'application/json', Connection: 'close' };
  if (payload) headers['Content-Length'] = Buffer.byteLength(payload);
  if (token) headers.Authorization = `Bearer ${token}`;

  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: server.address().port,
      path: route,
      method,
      headers
    }, (res) => {
      let responseBody = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { responseBody += chunk; });
      res.on('end', () => resolve({
        status: res.statusCode,
        body: JSON.parse(responseBody)
      }));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(testDirectory, { recursive: true, force: true });
});

test('admin login seeds 400 unique usable codes once and each code activates on one device', async () => {
  const health = await request('GET', '/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');

  const rejectedLogin = await request('POST', '/admin/login', { password: 'wrong-password' });
  assert.equal(rejectedLogin.status, 401);

  const login = await request('POST', '/admin/login', { password: 'test-admin-secret-with-at-least-32-bytes' });
  assert.equal(login.status, 200);
  assert.ok(login.body.token);

  const unauthorized = await request('POST', '/admin/ensure-default-codes', {});
  assert.equal(unauthorized.status, 401);

  const [seeded, concurrentSeed] = await Promise.all([
    request('POST', '/admin/ensure-default-codes', {}, login.body.token),
    request('POST', '/admin/ensure-default-codes', {}, login.body.token)
  ]);
  assert.equal(seeded.status, 200);
  assert.equal(concurrentSeed.status, 200);
  assert.equal(seeded.body.created, 400);
  assert.equal(seeded.body.data.length, 400);
  assert.equal(concurrentSeed.body.data.length, 400);
  assert.equal(new Set(seeded.body.data.map((code) => code.code)).size, 400);
  assert.ok(seeded.body.data.every((code) => /^[A-HJ-NP-Z2-9]{8}$/.test(code.code)));
  assert.ok(seeded.body.data.every((code) => code.is_active && !code.is_used && code.duration_days === 90));

  const secondLogin = await request('POST', '/admin/ensure-default-codes', {}, login.body.token);
  assert.equal(secondLogin.body.created, 0);
  assert.equal(secondLogin.body.data.length, 400);

  const code = seeded.body.data[0].code;
  const activation = {
    code,
    deviceId: 'device-test-123',
    userId: 'de305d54-75b4-431b-adb2-eb6b9e546014'
  };
  const firstUse = await request('POST', '/activate-code', activation);
  assert.equal(firstUse.status, 200);
  assert.equal(firstUse.body.success, true);

  const sameDevice = await request('POST', '/activate-code', activation);
  assert.equal(sameDevice.status, 200);
  assert.equal(sameDevice.body.expiresAt, firstUse.body.expiresAt);

  const otherDevice = await request('POST', '/activate-code', {
    ...activation,
    deviceId: 'another-device'
  });
  assert.equal(otherDevice.status, 403);
});
