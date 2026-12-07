import { defineConfig } from "vitest/config";

export default defineConfig({
  // tsconfig.json の "@/*" → "src/*" を、テストでも使えるようにする
  resolve: { tsconfigPaths: true },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
