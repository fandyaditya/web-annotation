import { describe, expect, it } from "vitest";
import { rgbToHex } from "./color";

describe("rgbToHex", () => {
  it("normalizes comma rgb colors", () => {
    expect(rgbToHex("rgb(18, 52, 86)")).toBe("#123456");
  });

  it("normalizes modern space rgb colors", () => {
    expect(rgbToHex("rgb(18 52 86 / 0.8)")).toBe("#123456");
  });

  it("normalizes oklab colors to hex", () => {
    expect(rgbToHex("oklab(0.793697 -0.189766 0.157952 / 0.1)")).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("keeps fully transparent colors readable", () => {
    expect(rgbToHex("oklab(0.793697 -0.189766 0.157952 / 0)")).toBe("transparent");
  });
});
