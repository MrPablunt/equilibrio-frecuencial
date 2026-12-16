// Backend falso con la forma de PostgREST: cadena de filtros y resultado awaitable.
export function fakeDb(tableNames = []) {
  const tables = Object.fromEntries(tableNames.map((name) => [name, []]));
  let writes = 0;
  const query = (table) => {
    const state = { table, filters: [], cols: null, ordered: null, lim: null, op: 'select', payload: null };
    const run = () => {
      let list = tables[state.table];
      for (const [col, value] of state.filters) list = list.filter((row) => row[col] === value);
      if (state.op === 'delete') {
        tables[state.table] = tables[state.table].filter((row) => !state.filters.every(([col, value]) => row[col] === value));
        const gone = list;
        writes += 1;
        return gone;
      }
      if (state.op === 'insert') {
        const created = state.payload.map((row) => ({ ...row }));
        tables[state.table] = [...created, ...tables[state.table]];
        writes += 1;
        return created;
      }
      if (state.op === 'update') {
        for (const row of list) Object.assign(row, state.payload);
        writes += 1;
        return list;
      }
      if (state.ordered) {
        const [key, asc] = state.ordered;
        list = [...list].sort((a, b) => (asc ? 1 : -1) * String(a[key]).localeCompare(String(b[key])));
      }
      if (state.lim) list = list.slice(0, state.lim);
      const cols = state.cols ? state.cols.split(',').map((col) => col.trim()) : null;
      return list.map((row) => (cols ? Object.fromEntries(cols.filter((col) => col in row).map((col) => [col, row[col]])) : { ...row }));
    };
    const chain = {
      select(cols) { state.cols = cols; return chain; },
      eq(col, value) { state.filters.push([col, value]); return chain; },
      order(key, opts) { state.ordered = [key, opts?.ascending !== false]; return chain; },
      limit(n) { state.lim = n; return chain; },
      insert(rows) { state.op = 'insert'; state.payload = rows; return chain; },
      update(values) { state.op = 'update'; state.payload = values; return chain; },
      delete() { state.op = 'delete'; return chain; },
      then(resolve) { resolve({ data: run(), error: null }); },
    };
    return chain;
  };
  return {
    from: (table) => query(table),
    tables,
    get writes() {
      return writes;
    },
  };
}

export class BackendError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export function makeCaller(handler, base) {
  return async function call(path, init = {}) {
    const request = new Request(`${base}${path}`, {
      method: init.method ?? 'GET',
      headers: init.body ? { 'content-type': 'application/json' } : undefined,
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    try {
      const response = await handler({ request, user: init.user ?? null });
      const type = response.headers.get('content-type') ?? '';
      const payload = type.includes('json') ? await response.json() : await response.arrayBuffer();
      return { status: response.status, headers: response.headers, body: payload };
    } catch (error) {
      if (error instanceof BackendError) {
        return { status: error.status, body: { ok: false, error: error.message }, headers: new Headers() };
      }
      throw error;
    }
  };
}
