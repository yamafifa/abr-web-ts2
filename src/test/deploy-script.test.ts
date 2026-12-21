/** scripts/deploy.sh の「検索の結果が出るまで待つ」部分のテスト。curl と sleep をにせものに替えて、bash で動かす */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const script = readFileSync("scripts/deploy.sh", "utf8");
const MAIN_CALL = 'main "$@"; exit $?';

/** curl の代わりに動かす命令を渡して、wait_ready を動かす */
function waitReady(curl: string) {
  const functions = script.replace(MAIN_CALL, ""); // デプロイそのものは動かさない
  const test = `${functions}\nsleep() { :; }\ncurl() { ${curl}; }\nif wait_ready; then exit 0; else exit 1; fi`;
  return spawnSync("bash", ["-c", test], { encoding: "utf8" });
}

describe("deploy.sh の wait_ready", () => {
  it("最後の 1 行で main を呼ぶ（このテストは、その行を外して動かす）", () => {
    expect(script.trimEnd().endsWith(MAIN_CALL)).toBe(true);
  });

  it("検索の結果が出れば成功", () => {
    expect(waitReady('echo "<p>1–15 件目</p>"').status).toBe(0);
  });

  it("画面は返っても検索の結果が無ければ失敗にし、DB を確かめるよう伝える", () => {
    const r = waitReady('echo "<h1>住居の検索</h1>"');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("data/abr.db を読めているか");
  });

  it("応答が無ければ失敗", () => {
    const r = waitReady("return 7");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("アプリが応答しません");
  });

  it("目印の「件目」が、画面のコードにもある", () => {
    expect(script).toContain("grep -qF '件目'");
    // コメントではなく、表示する部分にあること
    expect(readFileSync("src/app/page.tsx", "utf8")).toMatch(/\{to\.toLocaleString\(\)\} 件目/);
  });
});
