const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'mock-db.json');

function loadDb() {
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    return JSON.parse(raw || '{}');
  } catch (e) {
    return {};
  }
}

function saveDb(db) {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
  } catch (e) {
    console.error('Failed to save mock DB', e);
  }
}

function createBuilder(table, db) {
  const state = { table, db, q: {} };

  const builder = {
    select() { return builder; },
    order() { return builder; },
    limit(n) { state.q.limit = n; return builder; },
    eq(k, v) { state.q.eq = { k, v }; return builder; },
    maybeSingle() { state.q.maybeSingle = true; return builder; },
    async insert(records) {
      db[table] = db[table] || [];
      const toInsert = Array.isArray(records) ? records : [records];
      toInsert.forEach(r => {
        r.id = r.id || (Date.now() + Math.floor(Math.random()*1000)).toString();
        db[table].push(r);
      });
      saveDb(db);
      return { data: toInsert, error: null };
    },
    async update(payload) {
      db[table] = db[table] || [];
      let updated = [];
      db[table] = db[table].map(row => {
        if (state.q.eq && row[state.q.eq.k] == state.q.eq.v) {
          const merged = Object.assign({}, row, payload);
          updated.push(merged);
          return merged;
        }
        return row;
      });
      saveDb(db);
      return { data: updated, error: null };
    },
    then(resolve) {
      const rows = (db[table] || []).slice().reverse();
      let result = rows;
      if (state.q.eq) result = result.filter(r => r[state.q.eq.k] == state.q.eq.v);
      if (state.q.limit) result = result.slice(0, state.q.limit);
      const single = state.q.maybeSingle ? (result[0] || null) : result;
      resolve({ data: single, error: null });
    }
  };
  return builder;
}

module.exports = {
  createClient() {
    const db = loadDb();
    return {
      from(table) {
        return createBuilder(table, db);
      }
    };
  }
};
