import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@/generated/prisma/client";

/** DATABASE_URL が無ければ、data/abr.db（npm run db:import で作るファイル）を読む */
export const DEFAULT_DATABASE_URL = "file:./data/abr.db";

export function createPrisma(url = process.env["DATABASE_URL"] || DEFAULT_DATABASE_URL): PrismaClient {
  // 画面からは読むだけなので、読み取り専用で開く（ファイルが無ければエラーにする）
  const adapter = new PrismaBetterSqlite3({ url, readonly: true, fileMustExist: true });
  return new PrismaClient({ adapter });
}

// 開発中はファイルを保存するたびにモジュールが読み直されるので、
// 接続が増え続けないよう globalThis に 1 つだけ持っておく
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
export const prisma = globalForPrisma.prisma ?? createPrisma();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
