import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { Rsdt } from "@/domain/rsdt/rsdt";
import type { RsdtRepository, RsdtSearchCriteria } from "@/domain/rsdt/rsdt-repository";
import { fold } from "./fold";

type Db = Pick<PrismaClient, "$queryRaw">;

/** 画面に出す 22 列（検索用の列 *_fold は読まない）。列名はエンティティの名前にそろえる */
const SELECT_COLUMNS = Prisma.raw(
  [
    ["lg_code", "lgCode"], ["machiaza_id", "machiazaId"], ["blk_id", "blkId"], ["rsdt_id", "rsdtId"], ["rsdt2_id", "rsdt2Id"],
    ["city", "city"], ["ward", "ward"], ["oaza_cho", "oazaCho"], ["chome", "chome"], ["koaza", "koaza"],
    ["machiaza_dist", "machiazaDist"], ["blk_num", "blkNum"], ["rsdt_num", "rsdtNum"], ["rsdt_num2", "rsdtNum2"],
    ["basic_rsdt_div", "basicRsdtDiv"], ["rsdt_addr_flg", "rsdtAddrFlg"], ["rsdt_addr_mtd_code", "rsdtAddrMtdCode"],
    ["status_flg", "statusFlg"], ["efct_date", "efctDate"], ["ablt_date", "abltDate"], ["src_code", "srcCode"], ["remarks", "remarks"],
  ]
    .map(([column, name]) => `"${column}" AS "${name}"`)
    .join(", "),
);

const ORDER_BY_KEY = Prisma.raw(`"lg_code", "machiaza_id", "blk_id", "rsdt_id", "rsdt2_id"`);

/** 検索用の列に word が含まれるか。LIKE ではなく instr を使うので、「%」「_」もただの文字として探せる */
const contains = (column: string, word: string) => Prisma.sql`instr(${Prisma.raw(`"${column}"`)}, ${word}) > 0`;

/**
 * 検索条件を WHERE 句にする。部分一致は、検索用の列（*_fold）を、fold() でそろえた検索の文字で探す
 * インデックスが効かないので、全件を読む
 */
export function buildWhere(c: RsdtSearchCriteria): Prisma.Sql {
  const and: Prisma.Sql[] = [];
  if (c.city) {
    const city = fold(c.city);
    and.push(Prisma.sql`(${contains("city_fold", city)} OR ${contains("ward_fold", city)})`);
  }
  if (c.town) {
    const town = fold(c.town);
    and.push(Prisma.sql`(${contains("oaza_cho_fold", town)} OR ${contains("koaza_fold", town)})`);
  }
  if (c.chome) and.push(contains("chome_fold", fold(c.chome)));
  // blk_num・rsdt_num の値は半角数字なので、全角の数字で入力されても見つかるよう fold() だけかける
  if (c.blkNum) and.push(Prisma.sql`"blk_num" = ${fold(c.blkNum)}`);
  if (c.rsdtNum) and.push(Prisma.sql`"rsdt_num" = ${fold(c.rsdtNum)}`);
  return and.length ? Prisma.sql`WHERE ${Prisma.join(and, " AND ")}` : Prisma.empty;
}

export class PrismaRsdtRepository implements RsdtRepository {
  constructor(private readonly db: Db) {}

  async count(criteria: RsdtSearchCriteria): Promise<number> {
    const [{ n }] = await this.db.$queryRaw<{ n: number | bigint }[]>`
      SELECT COUNT(*) AS n FROM "mt_rsdtdsp_rsdt" ${buildWhere(criteria)}`;
    return Number(n);
  }

  findMany(criteria: RsdtSearchCriteria, offset: number, limit: number): Promise<Rsdt[]> {
    return this.db.$queryRaw<Rsdt[]>`
      SELECT ${SELECT_COLUMNS} FROM "mt_rsdtdsp_rsdt" ${buildWhere(criteria)}
      ORDER BY ${ORDER_BY_KEY} LIMIT ${limit} OFFSET ${offset}`;
  }
}
