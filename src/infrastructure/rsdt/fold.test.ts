import { describe, expect, it } from "vitest";
import { fold } from "./fold";

describe("fold", () => {
  it("全角と半角、大文字と小文字をそろえる", () => {
    expect(fold("３丁目ＡＢ")).toBe("3丁目ab");
  });
  it("濁点・半濁点を消し、カタカナをひらがなにする（半角カナも）", () => {
    expect(fold("パーク")).toBe("はーく");
    expect(fold("ﾊﾟｰｸ")).toBe("はーく");
  });
  it("小さい仮名を大きい仮名にする", () => {
    expect(fold("ヶ丘")).toBe("け丘");
  });
  it("CJK 互換漢字はそのまま残す", () => {
    expect(fold("塚")).toBe("塚");
  });
});
