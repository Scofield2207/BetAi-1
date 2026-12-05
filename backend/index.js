require('dotenv').config();
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 5000;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ADMIN_KEY = process.env.ADMIN_KEY;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const IS_SUPABASE_CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_KEY);
const ADMIN_KEY_MIN_BYTES = 32;
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const DEFAULT_ACCESS_CODE_COUNT = 400;
const ACCESS_CODE_CHARACTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

if (!IS_SUPABASE_CONFIGURED) {
  console.warn('Warning: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set.');
}

let supabase;
if (IS_SUPABASE_CONFIGURED) {
  supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
} else if (!IS_PRODUCTION) {
  // Fallback to a local mock implementation so the backend can run without secrets
  try {
    const mock = require('./supabaseMock');
    supabase = mock.createClient();
    console.info('Using local Supabase mock (no SUPABASE_SERVICE_ROLE_KEY provided)');
  } catch (e) {
    console.warn('Supabase keys missing and mock not available');
    supabase = null;
  }
} else {
  console.error('Production backend requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
}

function ensureSupabase(req, res) {
  if (!supabase) {
    res.status(500).json({ success: false, message: 'Supabase not configured' });
    return false;
  }
  return true;
}

async function findCodeByCode(code) {
  const { data, error } = await supabase.from('access_codes').select('*').eq('code', code).maybeSingle();
  if (error) throw error;
  return data;
}

async function getLatestActivationForCode(codeId) {
  const { data, error } = await supabase.from('code_activations').select('*').eq('code_id', codeId).order('activated_at', { ascending: false }).limit(1);
  if (error) throw error;
  return (data && data[0]) || null;
}

async function insertActivation(record) {
  const { error } = await supabase.from('code_activations').insert([record]);
  if (error) throw error;
  return true;
}

function createAdminToken() {
  const expiresAt = Date.now() + ADMIN_SESSION_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ expiresAt })).toString('base64url');
  const signature = crypto.createHmac('sha256', ADMIN_KEY).update(payload).digest('base64url');
  return { token: `${payload}.${signature}`, expiresAt };
}

function isValidAdminToken(token) {
  if (!ADMIN_KEY || typeof token !== 'string') return false;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) return false;

  const expected = crypto.createHmac('sha256', ADMIN_KEY).update(payload).digest();
  let actual;
  try {
    actual = Buffer.from(signature, 'base64url');
  } catch {
    return false;
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return false;

  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Number.isFinite(session.expiresAt) && session.expiresAt > Date.now();
  } catch {
    return false;
  }
}

function generateAccessCode(existingCodes) {
  let code;
  do {
    code = Array.from({ length: 8 }, () => ACCESS_CODE_CHARACTERS[crypto.randomInt(ACCESS_CODE_CHARACTERS.length)]).join('');
  } while (existingCodes.has(code));
  existingCodes.add(code);
  return code;
}

function isAdminKeyConfigured() {
  return typeof ADMIN_KEY === 'string' && Buffer.byteLength(ADMIN_KEY) >= ADMIN_KEY_MIN_BYTES;
}

async function ensureDefaultAccessCodes() {
  const { data: existingRows, error: listError } = await supabase
    .from('access_codes')
    .select('code, is_active, is_used');
  if (listError) throw listError;

  const existingCodes = new Set((existingRows || []).map((row) => row.code));
  const availableCount = (existingRows || []).filter((row) => row.is_active && !row.is_used).length;
  const missingCount = Math.max(0, DEFAULT_ACCESS_CODE_COUNT - availableCount);
  const createdAt = new Date().toISOString();
  const prepared = Array.from({ length: missingCount }, () => ({
    code: generateAccessCode(existingCodes),
    plan: 'starter',
    duration_days: 90,
    features: [],
    is_active: true,
    is_used: false,
    created_at: createdAt,
  }));

  if (prepared.length) {
    const { error: insertError } = await supabase.from('access_codes').insert(prepared);
    if (insertError) throw insertError;
  }

  const { data, error } = await supabase.from('access_codes').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return { created: prepared.length, data };
}

async function insertAgentData(userId, payload) {
  const { error } = await supabase.from('agent_data').insert([{ user_id: userId, payload, created_at: new Date().toISOString() }]);
  if (error) throw error;
}

async function queryAgentData(userId, limit = 100) {
  const { data, error } = await supabase.from('agent_data').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(limit);
  if (error) throw error;
  return data;
}

const adminAuth = (req, res, next) => {
  if (!isAdminKeyConfigured()) return res.status(503).json({ success: false, message: 'Set ADMIN_KEY to a secret of at least 32 bytes.' });
  const authorization = req.headers.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (isValidAdminToken(token)) return next();
  return res.status(401).json({ success: false, message: 'Admin session expired. Please sign in again.' });
};

app.get('/health', (req, res) => {
  const ready = IS_PRODUCTION
    ? IS_SUPABASE_CONFIGURED && isAdminKeyConfigured()
    : Boolean(supabase);
  return res.status(ready ? 200 : 503).json({
    status: ready ? 'ok' : 'not_ready',
    database: IS_SUPABASE_CONFIGURED ? 'supabase' : (!IS_PRODUCTION && supabase ? 'local_mock' : 'unconfigured'),
    adminConfigured: isAdminKeyConfigured()
  });
});

app.post('/admin/login', (req, res) => {
  if (!isAdminKeyConfigured()) return res.status(503).json({ success: false, message: 'Set ADMIN_KEY to a secret of at least 32 bytes.' });
  const password = req.body?.password;
  if (typeof password !== 'string') return res.status(401).json({ success: false, message: 'Invalid admin password.' });

  const provided = Buffer.from(password);
  const expected = Buffer.from(ADMIN_KEY);
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return res.status(401).json({ success: false, message: 'Invalid admin password.' });
  }

  return res.json({ success: true, ...createAdminToken() });
});

app.post('/activate-code', async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  const { code, deviceId } = req.body;
  const userId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.body?.userId || '')
    ? req.body.userId
    : crypto.randomUUID();
  if (!code || !deviceId) return res.status(400).json({ success: false, message: 'code and deviceId required' });

  try {
    const normalizedCode = String(code).trim().toUpperCase();
    const license = await findCodeByCode(normalizedCode);
    if (!license) return res.status(404).json({ success: false, message: 'Code not found' });
    if (!license.is_active) return res.status(400).json({ success: false, message: 'Code inactive' });

    const latest = await getLatestActivationForCode(license.id);
    const now = Date.now();
    let currentActivation = latest;
    if ((!latest?.device_id || !latest?.expires_at) && license.device_id && license.expires_at) {
      currentActivation = { ...license, plan_activated: license.plan };
    }
    if (license.is_used) {
      if (currentActivation && currentActivation.device_id === deviceId && new Date(currentActivation.expires_at).getTime() > now) {
        return res.json({
          success: true,
          message: 'Code already active on this device',
          plan: currentActivation.plan_activated || license.plan,
          expiresAt: currentActivation.expires_at,
          userId
        });
      }
      if (currentActivation && new Date(currentActivation.expires_at).getTime() <= now) {
        return res.status(400).json({ success: false, message: 'Code expired' });
      }
      return res.status(403).json({ success: false, message: 'Code already used on another device' });
    }

    if (license.expires_at && new Date(license.expires_at).getTime() <= now) {
      return res.status(400).json({ success: false, message: 'Code expired' });
    }

    const durationDays = Number(license.duration_days) || 30;
    const activatedAt = new Date(now).toISOString();
    const newExpiry = new Date(now + durationDays * 24 * 60 * 60 * 1000).toISOString();
    const { data: claimedCode, error: claimError } = await supabase
      .from('access_codes')
      .update({
        is_used: true,
        used_by: userId,
        device_id: deviceId,
        activated_at: activatedAt,
        expires_at: newExpiry
      })
      .eq('id', license.id)
      .eq('is_used', false)
      .select('id')
      .maybeSingle();
    if (claimError) throw claimError;
    if (!claimedCode) return res.status(409).json({ success: false, message: 'Code already used' });

    try {
      await insertActivation({
        code_id: license.id,
        user_id: userId,
        device_id: deviceId,
        code_value: license.code,
        plan_activated: license.plan,
        activated_at: activatedAt,
        expires_at: newExpiry,
      });
    } catch (activationError) {
      const { error: rollbackError } = await supabase
        .from('access_codes')
        .update({ is_used: false, used_by: null, device_id: null, activated_at: null, expires_at: null })
        .eq('id', license.id)
        .eq('used_by', userId);
      if (rollbackError) console.error('activate-code rollback error', rollbackError);
      throw activationError;
    }

    return res.json({ success: true, message: 'Code activated', plan: license.plan, expiresAt: newExpiry, userId });
  } catch (err) {
    console.error('activate-code error', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.post('/check-auth', async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  const { code, deviceId } = req.body;
  if (!code || !deviceId) return res.status(400).json({ success: false, message: 'code and deviceId required' });

  try {
    const license = await findCodeByCode(code);
    if (!license) return res.status(404).json({ success: false });

    const latest = await getLatestActivationForCode(license.id);
    if (!latest) return res.json({ success: false });
    if (latest.device_id !== deviceId) return res.json({ success: false });
    if (new Date(latest.expires_at).getTime() < Date.now()) return res.json({ success: false });

    return res.json({ success: true, plan: latest.plan_activated, expiresAt: latest.expires_at });
  } catch (err) {
    console.error('check-auth error');
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.post('/api/resend_code', async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ success: false, message: 'userId required' });

  console.log('Resend code requested for user', userId);
  return res.json({ success: true });
});

let defaultCodeSeedPromise;

app.post('/admin/ensure-default-codes', adminAuth, async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  const operation = defaultCodeSeedPromise || (defaultCodeSeedPromise = ensureDefaultAccessCodes());
  try {
    const result = await operation;
    return res.json({ success: true, ...result });
  } catch (err) {
    console.error('ensure-default-codes error', err);
    return res.status(500).json({
      success: false,
      message: 'Could not prepare access codes. Check backend logs and apply the database schema migration.'
    });
  } finally {
    if (defaultCodeSeedPromise === operation) defaultCodeSeedPromise = null;
  }
});

app.post('/admin/create-codes', adminAuth, async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  const codes = req.body?.codes;
  if (!Array.isArray(codes)) return res.status(400).json({ success: false, message: 'codes array required' });

  try {
    const prepared = codes.map((c) => ({
      code: c.code,
      plan: c.plan || 'starter',
      duration_days: c.duration_days || 30,
      features: c.features || null,
      is_active: true,
      is_used: false,
      created_at: new Date().toISOString(),
    }));
    const { error } = await supabase.from('access_codes').insert(prepared);
    if (error) throw error;
    return res.json({ success: true, created: prepared.length });
  } catch (err) {
    console.error('create-codes error', err);
    return res.status(500).json({
      success: false,
      message: 'Code creation failed. Check the backend logs and apply the access_codes schema migration.'
    });
  }
});

app.get('/admin/list-codes', adminAuth, async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  try {
    const { data, error } = await supabase.from('access_codes').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ success: true, data });
  } catch (err) {
    console.error('list-codes error', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.post('/admin/list-codes', adminAuth, async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  try {
    const { data, error } = await supabase.from('access_codes').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ success: true, data });
  } catch (err) {
    console.error('list-codes error', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.post('/admin/delete-code', adminAuth, async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  const id = req.body?.id;
  if (!id) return res.status(400).json({ success: false, message: 'id required' });
  try {
    const { error } = await supabase.from('access_codes').delete().eq('id', id);
    if (error) throw error;
    return res.json({ success: true });
  } catch (err) {
    console.error('delete-code error', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.post('/admin/update-code', adminAuth, async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  const id = req.body?.id;
  const set = req.body?.set;
  if (!id || !set) return res.status(400).json({ success: false, message: 'id and set required' });
  try {
    const { error } = await supabase.from('access_codes').update(set).eq('id', id);
    if (error) throw error;
    return res.json({ success: true });
  } catch (err) {
    console.error('update-code error', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.get('/admin/api/requests', adminAuth, async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  try {
    const { data, error } = await supabase.from('code_activations').select('*').order('activated_at', { ascending: false }).limit(200);
    if (error) throw error;
    return res.json({ success: true, data });
  } catch (err) {
    console.error('admin requests error');
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.post('/admin/api/validate/:id', adminAuth, async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  const id = req.params.id;
  try {
    const { error } = await supabase.from('code_activations').update({ validated: true }).eq('id', id);
    if (error) throw error;
    return res.json({ success: true });
  } catch (err) {
    console.error('validate error');
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.post('/admin/api/reject/:id', adminAuth, async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  const id = req.params.id;
  try {
    const { error } = await supabase.from('code_activations').update({ validated: false, rejected: true }).eq('id', id);
    if (error) throw error;
    return res.json({ success: true });
  } catch (err) {
    console.error('reject error');
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.post('/agent/data', async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  const { userId, data } = req.body;
  if (!userId || data == null) return res.status(400).json({ success: false, message: 'userId and data required' });
  try {
    await insertAgentData(userId, data);
    return res.json({ success: true });
  } catch (err) {
    console.error('agent data error');
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.post('/agent/analyze', async (req, res) => {
  if (!ensureSupabase(req, res)) return;
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ success: false, message: 'userId required' });
  try {
    const data = await queryAgentData(userId, 100);
    const flatValues = data.map((row) => row.payload).flat();
    const numbers = flatValues.filter((value) => typeof value === 'number');
    const average = numbers.length ? numbers.reduce((sum, n) => sum + n, 0) / numbers.length : null;
    return res.json({ success: true, stats: { count: numbers.length, average } });
  } catch (err) {
    console.error('agent analyze error');
    return res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.get('/', (req, res) => {
  res.send('BetAI backend is running. Use API routes under /activate-code, /check-auth, /agent, /admin, etc.');
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`BetAI backend listening on port ${PORT}`);
  });
}

module.exports = app;
