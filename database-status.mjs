const engines = {
  "better-sqlite3": {
    name: "SQLite",
    tables: sqliteTables,
    version: "sqlite_version()",
    size: "select page_count * page_size as bytes from pragma_page_count(), pragma_page_size()",
  },
  pg: {
    name: "PostgreSQL",
    tables: (db) =>
      db.select(
        db.raw(`
      relname as name, case when reltuples >= 0 then round(reltuples) end as records,
      pg_table_size(oid) as dataset, pg_indexes_size(oid) as indexes
      from pg_class where relnamespace = current_schema()::regnamespace
      and relkind in ('r', 'p')`),
      ),
    version: "current_setting('server_version')",
    size: "select pg_database_size(current_database()) as bytes",
  },
  mysql2: {
    name: "MySQL",
    tables: (db) =>
      db.select(
        db.raw(`
      table_name as name, table_rows as records, data_length as dataset,
      index_length as indexes from information_schema.tables
      where table_schema = database() and table_type = 'BASE TABLE'`),
      ),
    version: "version()",
    size: "select sum(data_length + index_length) as bytes from information_schema.tables where table_schema = database()",
  },
};

async function sqliteTables(db) {
  const tables = await db("sqlite_schema")
    .select("name")
    .where({ type: "table" })
    .whereRaw("name not glob 'sqlite_*'");
  // dbstat is optional in SQLite builds. Keep counts available without it.
  const sizes = await db
    .raw(
      `
    select s.tbl_name as name,
      sum(case when s.type = 'table' then d.pgsize else 0 end) as dataset,
      sum(case when s.type = 'index' then d.pgsize else 0 end) as indexes
    from dbstat d join sqlite_schema s on s.name = d.name
    where d.aggregate = 1 group by s.tbl_name`,
    )
    .catch(() => []);
  const byName = new Map(sizes.map((row) => [row.name, row]));
  for (const table of tables) {
    Object.assign(table, byName.get(table.name));
    const count = await db(db.ref(table.name))
      .count({ records: "*" })
      .first()
      .catch(() => null);
    table.records = count?.records;
  }
  return tables;
}

function metric(value) {
  return value == null ? null : Number(value);
}

async function tableDetails(db, engine) {
  const rows = await engine.tables(db);
  return rows
    .map((row) => ({
      name: row.name,
      rows: metric(row.records),
      data: metric(row.dataset),
      indexes: metric(row.indexes),
    }))
    .sort(
      (a, b) =>
        b.data + b.indexes - (a.data + a.indexes) ||
        a.name.localeCompare(b.name),
    );
}

async function databaseSize(db) {
  const engine = engines[db.client.config.client];
  // Metadata permissions can be narrower than application read permissions.
  const size = await db
    .select("bytes")
    .from(db.raw("(" + engine.size + ") as storage"))
    .first()
    .catch(() => null);
  return metric(size?.bytes);
}

export async function databaseStatus(db) {
  const engine = engines[db.client.config.client];
  const start = performance.now();
  const [row] = await db.select(db.raw(engine.version + " as version"));
  const latency = Math.round((performance.now() - start) * 10) / 10;
  const bytes = await databaseSize(db);
  const migration = await db("knex_migrations")
    .orderBy("id", "desc")
    .first("name")
    .catch(() => null);
  const tables = await tableDetails(db, engine).catch(() => null);
  const pool = db.client.pool;
  const info = await db("imports").first();
  const duration =
    Number(info.durationMs) ||
    (!info.job && info.updated > info.started
      ? Number(info.updated) - Number(info.started)
      : 0);
  const sets = info.batch
    ? Number(
        (
          await db("rb_sets")
            .where({ batch: info.batch })
            .count({ n: "*" })
            .first()
        ).n,
      )
    : 0;
  const lastImport =
    duration > 0 && sets
      ? { duration, sets, updated: Number(info.updated) }
      : null;
  const sqlite =
    engine.name === "SQLite"
      ? await sqliteDetails(db, info).catch(() => null)
      : null;
  return {
    engine: engine.name,
    sqlite,
    lastImport,
    tables,
    version: row.version,
    latency,
    bytes,
    migration: migration?.name ?? null,
    used: pool.numUsed(),
    idle: pool.numFree(),
    max: pool.max,
    waiting: pool.numPendingAcquires(),
    checkedAt: Date.now(),
  };
}

async function sqliteDetails(db, info) {
  const [stats] = await db.raw(
    "SELECT page_size AS pageSize, freelist_count * page_size AS unused FROM pragma_page_size(), pragma_freelist_count()",
  );
  const [mode] = await db.raw("PRAGMA journal_mode");
  const plans = [];
  for (const [name, sql] of [
    [
      "Load inventory",
      "SELECT * FROM set_parts WHERE batch = ? AND set_num = ?",
    ],
    [
      "Find part usage",
      "SELECT set_num,is_spare,sum(quantity) FROM set_parts WHERE batch = ? AND part_num = ? GROUP BY set_num,is_spare",
    ],
    [
      "Find minifigures",
      "SELECT fig_num,quantity FROM set_minifigs WHERE batch = ? AND set_num = ?",
    ],
  ]) {
    const rows = await db.raw("EXPLAIN QUERY PLAN " + sql, [info.batch, ""]);
    plans.push({ name, steps: rows.map((r) => r.detail) });
  }
  return {
    ...stats,
    journal: mode.journal_mode,
    optimizedAt: metric(info.optimizedAt),
    plans,
  };
}
