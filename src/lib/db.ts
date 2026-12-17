import fs from "node:fs";
import path from "node:path";
import initSqlJs, { type Database, type SqlValue } from "sql.js";

export type RowObject = Record<string, SqlValue>;

const globalForDb = globalThis as unknown as {
  __nammaOotaDbPromise?: Promise<Database>;
};

async function loadDatabase(): Promise<Database> {
  const wasmPath = path.join(
    process.cwd(),
    "node_modules",
    "sql.js",
    "dist",
    "sql-wasm.wasm"
  );
  const dbPath = path.join(process.cwd(), "data", "namma_oota.db");

  const SQL = await initSqlJs({
    locateFile: () => wasmPath,
  });

  const fileBuffer = fs.readFileSync(dbPath);
  return new SQL.Database(new Uint8Array(fileBuffer));
}

export async function getDb(): Promise<Database> {
  if (!globalForDb.__nammaOotaDbPromise) {
    globalForDb.__nammaOotaDbPromise = loadDatabase();
  }
  return globalForDb.__nammaOotaDbPromise;
}

export async function queryAll<T extends RowObject = RowObject>(
  sql: string,
  params: SqlValue[] = []
): Promise<T[]> {
  const db = await getDb();
  const stmt = db.prepare(sql);
  try {
    if (params.length > 0) {
      stmt.bind(params);
    }
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    return rows;
  } finally {
    stmt.free();
  }
}

export async function queryOne<T extends RowObject = RowObject>(
  sql: string,
  params: SqlValue[] = []
): Promise<T | null> {
  const rows = await queryAll<T>(sql, params);
  return rows[0] ?? null;
}

const FORBIDDEN_SQL_RE =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX)\b/i;

export async function executeSafeReadOnlySQL(rawSql: string): Promise<{
  sql: string;
  rows: RowObject[];
  columns: string[];
}> {
  const cleaned = rawSql.trim().replace(/;+\s*$/, "");
  if (!cleaned) {
    throw new Error("SQL query cannot be empty.");
  }
  if (cleaned.includes(";")) {
    throw new Error("Only a single SQL statement is allowed.");
  }
  if (!/^(SELECT|WITH)\b/i.test(cleaned)) {
    throw new Error("Only read-only SELECT or WITH queries are permitted.");
  }
  if (FORBIDDEN_SQL_RE.test(cleaned)) {
    throw new Error("Mutating or administrative SQL keywords are forbidden.");
  }

  const finalSql = /\bLIMIT\s+\d+/i.test(cleaned)
    ? cleaned
    : `${cleaned} LIMIT 200`;

  const rows = await queryAll(finalSql);
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  return { sql: finalSql, rows, columns };
}

export function formatINR(amount: number, decimals = 2): string {
  const isNeg = amount < 0;
  const abs = Math.abs(amount);
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(abs);
  return `${isNeg ? "-" : ""}₹${formatted}`;
}
