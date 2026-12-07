import "dotenv/config";
import { defineConfig } from "prisma/config";

// テーブルは npm run db:import で作る（prisma/schema.sql を使う）。マイグレーションはしない
export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: process.env["DATABASE_URL"] || "file:./data/abr.db",
  },
});
