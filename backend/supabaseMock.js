const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.BETAI_MOCK_DB_PATH || path.join(__dirname, 'mock-db.json');

function loadDb() {
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    return JSON.parse(raw || '{}');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

function saveDb(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
}

function createBuilder(table, db) {
  const state = { table, db, filters: [], operation: 'select' };
  const builder = {
    select() {
      if (state.operation !== 'select') state.returning = true;
      return builder;
    },
    order(column, options = {}) {
      state.order = { column, ascending: options.ascending !== false };
      return builder;
    },
    limit(count) {
      state.limit = count;
      return builder;
    },
    eq(column, value) {
      state.filters.push({ column, value });
      return builder;
    },
    maybeSingle() {
      state.single = true;
      return builder;
    },
    single() {
      state.single = true;
      return builder;
    },
    insert(records) {
      state.operation = 'insert';
      state.records = Array.isArray(records) ? records : [records];
      return builder;
    },
    update(payload) {
      state.operation = 'update';
      state.payload = payload;
      return builder;
    },
    delete() {
      state.operation = 'delete';
      return builder;
    },
    then(resolve, reject) {
      try {
        db[table] = db[table] || [];
        const matches = (row) => state.filters.every(({ column, value }) => row[column] === value || row[column] == value);
        let data;

        if (state.operation === 'insert') {
          const records = state.records;
          if (table === 'access_codes') {
            const existing = new Set(db[table].map((row) => row.code));
            const duplicate = records.find((row) => existing.has(row.code));
            if (duplicate) {
              return Promise.resolve({
                data: null,
                error: { code: '23505', message: 'Duplicate access code' }
              }).then(resolve, reject);
            }
          }
          records.forEach((record) => {
            record.id = record.id || `${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
            db[table].push(record);
          });
          data = records;
          saveDb(db);
        } else if (state.operation === 'update') {
          data = [];
          db[table] = db[table].map((row) => {
            if (!matches(row)) return row;
            const updated = { ...row, ...state.payload };
            data.push(updated);
            return updated;
          });
          saveDb(db);
        } else if (state.operation === 'delete') {
          data = db[table].filter(matches);
          db[table] = db[table].filter((row) => !matches(row));
          saveDb(db);
        } else {
          data = db[table].filter(matches);
          if (state.order) {
            const { column, ascending } = state.order;
            data.sort((a, b) => {
              const comparison = String(a[column] || '').localeCompare(String(b[column] || ''));
              return ascending ? comparison : -comparison;
            });
          }
          if (state.limit) data = data.slice(0, state.limit);
        }

        if (state.single) data = data[0] || null;
        return Promise.resolve({ data, error: null }).then(resolve, reject);
      } catch (error) {
        return Promise.resolve({ data: null, error }).then(resolve, reject);
      }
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
