import { describe, expect, it } from "vitest";
import { cameFromMenu, FROM_MENU } from "./navigation";

describe("cameFromMenu", () => {
  it("knows a page opened from the menu", () => {
    expect(cameFromMenu({ state: FROM_MENU })).toBe(true);
  });

  it("takes any other way in, or none, as not from the menu", () => {
    expect(cameFromMenu({ state: null })).toBe(false);
    expect(cameFromMenu({ state: { fromList: true } })).toBe(false);
    expect(cameFromMenu({})).toBe(false);
  });
});
