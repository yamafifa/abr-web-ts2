/**
 * abr-batch と同じ CSV（住居表示-住居マスター）から、SQLite のファイル（data/abr.db）を作る
 * 使い方: npm run db:import -- [CSVのパス] [--out 作るファイル] [--limit 件数]
 * 作るファイルがすでにあれば、うまく作れたときだけ入れ替える（失敗したら、前のファイルを残す）
 */
import { importCsv, parseImportArgs, removeWorkFile } from "../src/infrastructure/sqlite/import-csv";

try {
  const options = parseImportArgs(process.argv.slice(2));
  // Ctrl+C などで止められたら、作りかけのファイル（約 263 MB になる）を消してから終わる
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => {
      removeWorkFile(options.out);
      process.exit(1);
    });
  }
  const startedAt = Date.now();
  const count = await importCsv(options);
  console.log(`${count.toLocaleString()} 件を ${options.out} に入れました（${((Date.now() - startedAt) / 1000).toFixed(1)} 秒）`);
} catch (e) {
  console.error(`取り込みをやめました: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
