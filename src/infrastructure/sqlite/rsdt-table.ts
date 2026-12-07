import { readFileSync } from "node:fs";
import { join } from "node:path";
import type Database from "better-sqlite3";
import { fold } from "@/infrastructure/rsdt/fold";

/** mt_rsdtdsp_rsdt の列（abr-batch の CSV と同じ名前・同じ並び） */
export const KEY_COLUMNS = ["lg_code", "machiaza_id", "blk_id", "rsdt_id", "rsdt2_id"] as const;
export const VALUE_COLUMNS = [
  "city", "ward", "oaza_cho", "chome", "koaza", "machiaza_dist", "blk_num", "rsdt_num",
  "rsdt_num2", "basic_rsdt_div", "rsdt_addr_flg", "rsdt_addr_mtd_code", "status_flg",
  "efct_date", "ablt_date", "src_code", "remarks",
] as const;
export const CSV_COLUMNS = [...KEY_COLUMNS, ...VALUE_COLUMNS] as const;
export type CsvRow = Record<(typeof CSV_COLUMNS)[number], string>;

/** 検索用の列（*_fold）と、元にする列 */
const FOLD_COLUMNS = { city_fold: "city", ward_fold: "ward", oaza_cho_fold: "oaza_cho", chome_fold: "chome", koaza_fold: "koaza" } as const;

/** NOT NULL の列（空文字のまま入れる）。それ以外は空文字を NULL にする（abr-batch の取り込みと同じ） */
const NOT_NULL = new Set<string>([...KEY_COLUMNS, "city"]);

/** テーブルを作る SQL（prisma/schema.prisma から npm run db:schema で作ったもの） */
export function createTable(db: Database.Database): void {
  db.exec(readFileSync(join(process.cwd(), "prisma/schema.sql"), "utf8"));
}

/** CSV の行をまとめて入れる関数を返す（1 回の呼び出しを 1 つのトランザクションにする） */
export function rowInserter(db: Database.Database): (rows: CsvRow[]) => void {
  const columns = [...CSV_COLUMNS, ...Object.keys(FOLD_COLUMNS)];
  const stmt = db.prepare(
    `INSERT INTO mt_rsdtdsp_rsdt (${columns.map((c) => `"${c}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
  );
  const insertMany = db.transaction((rows: CsvRow[]) => {
    for (const r of rows) {
      const values = CSV_COLUMNS.map((c) => {
        const v = r[c] ?? "";
        return v === "" && !NOT_NULL.has(c) ? null : v;
      });
      const folds = Object.values(FOLD_COLUMNS).map((c) => fold(r[c] ?? ""));
      stmt.run(...values, ...folds);
    }
  });
  return (rows) => insertMany(rows);
}
