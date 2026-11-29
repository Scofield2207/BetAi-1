// Lightweight in-memory mock for Supabase client used in dev when publishable key missing
const makeBuilder = (table, db) => {
  const state = { table, q: {} };
  const builder = {
    select() { return builder; },
    order() { return builder; },
    limit(n) { state.q.limit = n; return builder; },
    eq(k, v) { state.q.eq = { k, v }; return builder; },
    maybeSingle() { state.q.maybeSingle = true; return builder; },
    insert(records) {
      db[table] = db[table] || [];
      const toInsert = Array.isArray(records) ? records : [records];
      toInsert.forEach(r => {
        r.id = r.id || (Date.now() + Math.floor(Math.random() * 1000)).toString();
        db[table].push(r);
      });
      return Promise.resolve({ data: toInsert, error: null });
    },
    update(payload) {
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
      return Promise.resolve({ data: updated, error: null });
    },
    then(resolve) {
      let rows = (db[table] || []).slice().reverse();
      if (state.q.eq) rows = rows.filter(r => r[state.q.eq.k] == state.q.eq.v);
      if (state.q.limit) rows = rows.slice(0, state.q.limit);
      const single = state.q.maybeSingle ? (rows[0] || null) : rows;
      resolve({ data: single, error: null });
    }
  };
  return builder;
};

const db = {};
module.exports = {
  createClient() {
    return {
      from(table) { return makeBuilder(table, db); }
    };
  }
};
