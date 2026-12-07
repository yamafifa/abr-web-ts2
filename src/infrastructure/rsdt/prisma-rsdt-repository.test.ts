/**
 * 本物の SQLite を使うテスト。テストのたびに一時ファイルの DB を作って、数件だけ入れる
 * （data/abr.db は使わないので、CSV の取り込みをしていなくても動く）
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { EMPTY_CRITERIA } from "@/domain/rsdt/rsdt-repository";
import { createPrisma } from "@/infrastructure/prisma/client";
import { createTable, rowInserter, type CsvRow } from "@/infrastructure/sqlite/rsdt-table";
import { buildWhere, PrismaRsdtRepository } from "./prisma-rsdt-repository";

/** CSV の 1 行（指定しなかった列は、千代田区 内幸町一丁目 6-1 の値） */
const csvRow = (o: Partial<CsvRow> = {}): CsvRow => ({
  lg_code: "131016", machiaza_id: "0001001", blk_id: "006", rsdt_id: "001", rsdt2_id: "",
  city: "千代田区", ward: "", oaza_cho: "内幸町", chome: "一丁目", koaza: "", machiaza_dist: "",
  blk_num: "6", rsdt_num: "1", rsdt_num2: "", basic_rsdt_div: "0", rsdt_addr_flg: "1",
  rsdt_addr_mtd_code: "1", status_flg: "0", efct_date: "1947-04-17", ablt_date: "", src_code: "0", remarks: "",
  ...o,
});

const ROWS = [
  csvRow(),
  csvRow({ rsdt_id: "002", rsdt_num: "2" }),
  csvRow({ lg_code: "131121", machiaza_id: "0010003", city: "世田谷区", oaza_cho: "上北沢", chome: "３丁目", blk_num: "1" }),
  csvRow({ lg_code: "131121", machiaza_id: "0010003", blk_id: "010", city: "世田谷区", oaza_cho: "上北沢", chome: "３丁目", blk_num: "10" }),
  csvRow({ lg_code: "132098", machiaza_id: "0001000", city: "町田市", oaza_cho: "つくし野", chome: "", koaza: "パークヶ丘" }),
];

let dir: string;
let prisma: PrismaClient;
let repo: PrismaRsdtRepository;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "abr-web-ts2-"));
  const file = join(dir, "test.db");
  const db = new Database(file);
  createTable(db);
  rowInserter(db)(ROWS);
  db.close();
  prisma = createPrisma(`file:${file}`);
  repo = new PrismaRsdtRepository(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
  rmSync(dir, { recursive: true, force: true });
});

describe("PrismaRsdtRepository", () => {
  it("条件なしの件数は全件", async () => {
    expect(await repo.count(EMPTY_CRITERIA)).toBe(ROWS.length);
  });

  it("主キー順に読み、空の列は null、検索用の列（*_fold）は含めない", async () => {
    const rows = await repo.findMany(EMPTY_CRITERIA, 0, 2);
    expect(rows.map((r) => r.rsdtId)).toEqual(["001", "002"]);
    expect(rows[0]).toEqual({
      lgCode: "131016", machiazaId: "0001001", blkId: "006", rsdtId: "001", rsdt2Id: "",
      city: "千代田区", ward: null, oazaCho: "内幸町", chome: "一丁目", koaza: null, machiazaDist: null,
      blkNum: "6", rsdtNum: "1", rsdtNum2: null, basicRsdtDiv: "0", rsdtAddrFlg: "1",
      rsdtAddrMtdCode: "1", statusFlg: "0", efctDate: "1947-04-17", abltDate: null, srcCode: "0", remarks: null,
    });
  });

  it("offset と limit でずらして読める", async () => {
    const [second] = await repo.findMany(EMPTY_CRITERIA, 1, 1);
    expect(second.rsdtId).toBe("002");
  });

  it("「%」「_」は、ただの文字として探す（全件が出ない）", async () => {
    expect(await repo.count({ ...EMPTY_CRITERIA, town: "%" })).toBe(0);
    expect(await repo.count({ ...EMPTY_CRITERIA, town: "_" })).toBe(0);
  });

  it("全角と半角は同じ文字として探せる", async () => {
    const c = { ...EMPTY_CRITERIA, town: "上北沢" };
    expect(await repo.count({ ...c, chome: "３" })).toBe(2);
    expect(await repo.count({ ...c, chome: "3" })).toBe(2);
  });

  it("カタカナとひらがな、濁点・半濁点、小さい仮名、半角カナを同じ文字として探せる", async () => {
    for (const town of ["パークヶ丘", "はーくけ丘", "ﾊﾟｰｸ", "ツクシ"]) {
      expect(await repo.count({ ...EMPTY_CRITERIA, town })).toBe(1);
    }
  });

  it("市区町村は部分一致", async () => {
    expect(await repo.count({ ...EMPTY_CRITERIA, city: "田" })).toBe(5);
    expect(await repo.count({ ...EMPTY_CRITERIA, city: "町田" })).toBe(1);
  });

  it("blk_num は完全一致（「1」で 10 は出ない）。全角の数字でも探せる", async () => {
    const rows = await repo.findMany({ ...EMPTY_CRITERIA, town: "上北沢", blkNum: "1" }, 0, 100);
    expect(rows.map((r) => r.blkNum)).toEqual(["1"]);
    expect(await repo.count({ ...EMPTY_CRITERIA, blkNum: "１０" })).toBe(1);
  });
});

describe("buildWhere", () => {
  it("条件が無ければ WHERE 句なし", () => {
    expect(buildWhere(EMPTY_CRITERIA).sql).toBe("");
  });

  it("部分一致の条件は検索用の列を fold() した文字で探し、blk_num・rsdt_num は完全一致にする", () => {
    const where = buildWhere({ city: "ﾏﾁﾀﾞ", town: "", chome: "３", blkNum: "1", rsdtNum: "2" });
    expect(where.sql).toBe(
      'WHERE (instr("city_fold", ?) > 0 OR instr("ward_fold", ?) > 0) AND instr("chome_fold", ?) > 0 AND "blk_num" = ? AND "rsdt_num" = ?',
    );
    expect(where.values).toEqual(["まちた", "まちた", "3", "1", "2"]);
  });
});
