import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { importCsv, parseImportArgs } from "./import-csv";
import { CSV_COLUMNS } from "./rsdt-table";

const HEADER = CSV_COLUMNS.join(",");
const line = (rsdtId: string) => `131016,0001001,006,${rsdtId},,千代田区,,内幸町,一丁目,,,6,1,,0,1,1,0,1947-04-17,,0,`;
const csv = (...ids: string[]) => [HEADER, ...ids.map(line)].join("\n") + "\n";

describe("parseImportArgs", () => {
  it("何も無ければ既定値", () => {
    expect(parseImportArgs([])).toEqual({ file: "data/mt_rsdtdsp_rsdt_pref13.csv", out: "data/abr.db", limit: Infinity });
  });

  it("「--名前 値」と「--名前=値」のどちらでも、どの順でも読む", () => {
    const expected = { file: "a.csv", out: "b.db", limit: 10 };
    expect(parseImportArgs(["a.csv", "--out", "b.db", "--limit", "10"])).toEqual(expected);
    expect(parseImportArgs(["--limit=10", "--out=b.db", "a.csv"])).toEqual(expected);
  });

  it.each([
    ["知らない名前", ["--ouput", "b.db"]],
    ["--out の値が無い", ["--out"]],
    ["--out の値の代わりに次のオプション", ["--out", "--limit", "10"]],
    ["--out が空", ["--out="]],
    ["--limit の値が無い", ["--limit"]],
    ["--limit が数字でない", ["--limit", "abc"]],
    ["--limit が 0", ["--limit", "0"]],
    ["--limit が負", ["--limit=-1"]],
    ["--limit が小数", ["--limit", "1.5"]],
    ["CSV が 2 つ", ["a.csv", "b.csv"]],
    ["--out が CSV と同じ", ["a.csv", "--out", "./a.csv"]],
  ])("%s ときはエラー", (_, args) => {
    expect(() => parseImportArgs(args)).toThrow();
  });
});

describe("importCsv", () => {
  let dir: string;
  let file: string;
  let out: string;
  const count = () => {
    const db = new Database(out, { readonly: true });
    try {
      return db.prepare("SELECT count(*) FROM mt_rsdtdsp_rsdt").pluck().get();
    } finally {
      db.close();
    }
  };

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "abr-web-ts2-import-"));
    file = join(dir, "in.csv");
    out = join(dir, "abr.db");
    writeFileSync(file, csv("001", "002", "003"));
    await importCsv({ file, out, limit: Infinity });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("うまくいったら入れ替え、作業用のファイルを残さない", async () => {
    expect(count()).toBe(3);
    writeFileSync(file, csv("001", "002", "003", "004"));
    expect(await importCsv({ file, out, limit: Infinity })).toBe(4);
    expect(count()).toBe(4);
    expect(readdirSync(dir).sort()).toEqual(["abr.db", "in.csv"]);
  });

  it("limit の件数だけ入れる", async () => {
    expect(await importCsv({ file, out, limit: 2 })).toBe(2);
    expect(count()).toBe(2);
  });

  it.each([
    ["見出しだけ", HEADER + "\n"],
    ["空のファイル", ""],
    ["列の足りない", "lg_code,city\n131016,千代田区\n"],
    ["行の途中で切れた", csv("001", "002") + "131016,0001001,0"],
    ["主キーが重なった", csv("001", "001")],
  ])("%s CSV はエラーにして、前の DB を残す", async (_, body) => {
    writeFileSync(file, body);
    await expect(importCsv({ file, out, limit: Infinity })).rejects.toThrow();
    expect(count()).toBe(3);
    expect(readdirSync(dir).sort()).toEqual(["abr.db", "in.csv"]);
  });

  it("CSV が無い・読めないときも、前の DB を残す", async () => {
    await expect(importCsv({ file: join(dir, "none.csv"), out, limit: Infinity })).rejects.toThrow("CSV がありません");
    await expect(importCsv({ file: dir, out, limit: Infinity })).rejects.toThrow("EISDIR");
    expect(existsSync(out)).toBe(true);
    expect(count()).toBe(3);
  });
});
