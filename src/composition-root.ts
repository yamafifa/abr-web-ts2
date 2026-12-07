import { SearchRsdt } from "@/application/rsdt/search-rsdt";
import { prisma } from "@/infrastructure/prisma/client";
import { PrismaRsdtRepository } from "@/infrastructure/rsdt/prisma-rsdt-repository";

/**
 * 部品を組み立てる場所（composition root）
 * どのリポジトリを使うかを決めるのはここだけ。画面（app/）はここからユースケースを受け取る
 */
export const searchRsdt = new SearchRsdt(new PrismaRsdtRepository(prisma));
