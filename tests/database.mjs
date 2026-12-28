// A small IndexedDB that lives in memory, so that the tests can use the real
// code that stores papers. Like the real one, it copies what goes in and out,
// runs one writing transaction after the other and undoes an aborted one.
const copy = (value) => {
  if (value instanceof Blob || typeof value !== "object" || value === null)
    return value;
  if (value instanceof Date) return new Date(value);
  if (Array.isArray(value)) return value.map(copy);
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, copy(v)]),
  );
};
const compare = (a, b) =>
  typeof a === typeof b
    ? a < b
      ? -1
      : a > b
        ? 1
        : 0
    : typeof a < typeof b
      ? -1
      : 1;

class Transaction {
  constructor(db, names, mode) {
    this.db = db;
    this.names = [names].flat();
    this.mode = mode;
    this.requests = [];
    this.error = null;
    this.state = "waiting";
  }
  objectStore(name) {
    if (!this.names.includes(name)) throw Error("NotFoundError " + name);
    const ask = (work) => {
      if (this.state === "done") throw Error("TransactionInactiveError");
      const request = { transaction: this };
      this.requests.push({ request, work });
      return request;
    };
    const table = () => this.db.stores.get(name),
      find = (key) => table().rows.get(key),
      // The copy is made at once. What changes after that is not stored.
      write = (original, key, fresh) => {
        const value = copy(original);
        return ask(() => {
          const { keyPath, rows } = table();
          this.db.wrote?.(name, value, key);
          if (keyPath) key = value[keyPath] ??= table().next++;
          if (fresh && rows.has(key)) throw Error("ConstraintError");
          rows.set(key, value);
          return key;
        });
      },
      sorted = () => [...table().rows].sort(([a], [b]) => compare(a, b));
    return {
      transaction: this,
      get: (key) => ask(() => copy(find(key))),
      getKey: (key) => ask(() => (table().rows.has(key) ? key : undefined)),
      getAll: () => ask(() => sorted().map(([, value]) => copy(value))),
      getAllKeys: () => ask(() => sorted().map(([key]) => key)),
      put: (value, key) => write(value, key),
      add: (value, key) => write(value, key, true),
      delete: (key) => ask(() => void table().rows.delete(key)),
      clear: () => ask(() => table().rows.clear()),
      openCursor: () => {
        const rows = sorted();
        const next = () => {
          const row = rows.shift();
          return row
            ? {
                key: row[0],
                value: copy(row[1]),
                continue: () => this.requests.push({ request, work: next }),
              }
            : null;
        };
        const request = ask(next);
        return request;
      },
    };
  }
  abort() {
    if (this.state === "done") throw Error("InvalidStateError");
    this.stopped = true;
  }
  async run() {
    this.state = "running";
    const before = new Map(
      this.names.map((name) => [name, new Map(this.db.stores.get(name).rows)]),
    );
    // A transaction stays open while the promises of its last answer still run.
    const more = async () =>
      this.requests.length ||
      (await new Promise((go) => setImmediate(go)), this.requests.length);
    while (!this.stopped && (await more())) {
      const { request, work } = this.requests.shift();
      await null;
      try {
        request.result = work();
      } catch (error) {
        this.error = request.error = error;
        request.onerror?.({ target: request });
        this.stopped = true;
        break;
      }
      try {
        request.onsuccess?.({ target: request });
      } catch (error) {
        this.error = error;
        this.stopped = true;
      }
      await null;
    }
    this.state = "done";
    if (this.stopped)
      for (const [name, rows] of before) this.db.stores.get(name).rows = rows;
    await null;
    if (this.stopped) this.onabort?.({ target: this });
    else this.oncomplete?.({ target: this });
  }
}
export function memory() {
  const databases = new Map();
  function connect(data) {
    return {
      ...data,
      stores: data.stores,
      get objectStoreNames() {
        return [...data.stores.keys()];
      },
      createObjectStore(name, { keyPath, autoIncrement } = {}) {
        data.stores.set(name, {
          rows: new Map(),
          keyPath,
          autoIncrement,
          next: 1,
        });
        return new Transaction(data, name, "readwrite").objectStore(name);
      },
      transaction(names, mode = "readonly") {
        const tx = new Transaction(data, names, mode);
        // Everything waits for its turn, which is stricter than the real one.
        data.line = data.line.then(() => tx.run());
        return tx;
      },
      close() {},
    };
  }
  return {
    databases,
    open(name, version = 1) {
      const request = {};
      queueMicrotask(async () => {
        let data = databases.get(name);
        const oldVersion = data?.version || 0;
        if (!data)
          databases.set(
            name,
            (data = { stores: new Map(), line: Promise.resolve() }),
          );
        request.result = connect(data);
        if (version > oldVersion) {
          data.version = version;
          request.onupgradeneeded?.({ oldVersion, target: request });
        }
        request.onsuccess?.({ target: request });
      });
      return request;
    },
  };
}
// The content of one store, as the database has it.
export const rows = (indexedDB, database, store) =>
  new Map(indexedDB.databases.get(database).stores.get(store).rows);
