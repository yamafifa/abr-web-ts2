/**
 * abr-batch と同じ CSV（住居表示-住居マスター）から、SQLite のファイル（data/abr.db）を作る
 * 使い方: npm run db:import -- [CSVのパス] [--out 作るファイル] [--limit 件数]
 * 作るファイルがすでにあれば、作り直す
 */
import { createReadStream, existsSync, rmSync } from "node:fs";
import { parse } from "csv-parse";
import Database from "better-sqlite3";
import { createTable, rowInserter, type CsvRow } from "../src/infrastructure/sqlite/rsdt-table";

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--")) ?? "data/mt_rsdtdsp_rsdt_pref13.csv";
const out = opt("--out") ?? "data/abr.db";
const limit = Number(opt("--limit") ?? Infinity);

if (!existsSync(file)) {
  console.error(`CSV がありません: ${file}（npm run download で取ってくる）`);
  process.exit(1);
}

const startedAt = Date.now();
for (const f of [out, `${out}-journal`, `${out}-wal`, `${out}-shm`]) rmSync(f, { force: true });
const db = new Database(out);
// 作るだけなので、途中で止まったら作り直せばよい。速さを優先する
db.pragma("journal_mode = OFF");
db.pragma("synchronous = OFF");
createTable(db);
const insert = rowInserter(db);

let batch: CsvRow[] = [];
let count = 0;
for await (const row of createReadStream(file).pipe(parse({ columns: true })) as AsyncIterable<CsvRow>) {
  if (count >= limit) break;
  batch.push(row);
  count++;
  if (batch.length >= 10_000) {
    insert(batch);
    batch = [];
  }
}
if (batch.length > 0) insert(batch);
db.exec("VACUUM");
db.close();
console.log(`${count.toLocaleString()} 件を ${out} に入れました（${((Date.now() - startedAt) / 1000).toFixed(1)} 秒）`);
