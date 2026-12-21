import { closeSync, createReadStream, existsSync, fsyncSync, openSync, renameSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import Database from "better-sqlite3";
import { parse } from "csv-parse";
import { createTable, CSV_COLUMNS, rowInserter, type CsvRow } from "./rsdt-table";

export type ImportOptions = {
  /** 読む CSV */
  file: string;
  /** 作る SQLite のファイル */
  out: string;
  /** 入れる件数の上限（全部なら Infinity） */
  limit: number;
};

/** コマンドの引数を読む。知らない名前・値が無い・数字でない値はエラーにする（既定値のまま進んで DB を作り直さないように） */
export function parseImportArgs(args: string[]): ImportOptions {
  const { values, positionals } = parseArgs({
    args,
    options: { out: { type: "string" }, limit: { type: "string" } },
    allowPositionals: true,
  });
  if (positionals.length > 1) throw new Error(`CSV のパスは 1 つだけ指定してください: ${positionals.join(" ")}`);
  const file = positionals[0] ?? "data/mt_rsdtdsp_rsdt_pref13.csv";
  const out = values.out ?? "data/abr.db";
  if (file === "" || out === "") throw new Error("CSV のパスと --out を空にはできません");
  if (resolve(file) === resolve(out)) throw new Error(`--out が CSV と同じファイルです: ${out}`);
  if (values.limit !== undefined && !/^[1-9]\d*$/.test(values.limit)) {
    throw new Error(`--limit は 1 以上の整数にしてください: ${values.limit}`);
  }
  return { file, out, limit: Number(values.limit ?? Infinity) };
}

/** 作っている途中のファイル。同時に 2 つ動かしても混ざらないよう、プロセスの番号を付ける */
export const workFile = (out: string): string => `${out}.tmp-${process.pid}`;

const sidecars = (path: string): string[] => ["-journal", "-wal", "-shm"].map((s) => path + s);

export function removeWorkFile(out: string): void {
  const tmp = workFile(out);
  for (const f of [tmp, ...sidecars(tmp)]) rmSync(f, { force: true });
}

/**
 * CSV から SQLite のファイルを作り、入れた件数を返す
 * 別のファイルに作り、最後までうまくいったときだけ out と入れ替える。失敗したら、前の out はそのまま残る
 */
export async function importCsv({ file, out, limit }: ImportOptions): Promise<number> {
  if (!existsSync(file)) throw new Error(`CSV がありません: ${file}（取り方は docs/data.md）`);
  const tmp = workFile(out);
  removeWorkFile(out);
  try {
    const count = await writeDatabase(file, tmp, limit);
    if (count === 0) throw new Error(`CSV にデータの行がありません: ${file}`);
    syncToDisk(tmp);
    // 前の DB の途中の記録（-wal など）が残っていると、新しい DB に混ざるので消す
    for (const f of sidecars(out)) rmSync(f, { force: true });
    renameSync(tmp, out);
    return count;
  } finally {
    removeWorkFile(out);
  }
}

async function writeDatabase(file: string, path: string, limit: number): Promise<number> {
  const db = new Database(path);
  const source = createReadStream(file);
  try {
    // 途中で止まったら捨てるファイルなので、速さを優先する
    db.pragma("journal_mode = OFF");
    db.pragma("synchronous = OFF");
    createTable(db);
    const insert = rowInserter(db);

    const parser = parse({ columns: checkHeader });
    source.on("error", (e) => parser.destroy(e)); // pipe は、読む側のエラーを伝えない
    let batch: CsvRow[] = [];
    let count = 0;
    for await (const row of source.pipe(parser) as AsyncIterable<CsvRow>) {
      batch.push(row);
      count++;
      if (batch.length >= 10_000) {
        insert(batch);
        batch = [];
      }
      if (count >= limit) break;
    }
    if (batch.length > 0) insert(batch);
    db.exec("VACUUM");
    return count;
  } finally {
    source.destroy();
    db.close();
  }
}

/** 列が足りない CSV（別の CSV など）を、空の値のまま入れないように止める */
function checkHeader(header: string[]): string[] {
  const missing = CSV_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length > 0) throw new Error(`CSV に列がありません: ${missing.join(", ")}`);
  return header;
}

/** 入れ替える前に、中身をディスクに書き終える（synchronous = OFF で作ったため） */
function syncToDisk(path: string): void {
  const fd = openSync(path, "r+");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
