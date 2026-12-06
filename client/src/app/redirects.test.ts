import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

describe("old-link redirects", () => {
  it("never send a screen that exists to another one", async () => {
    // A leftover «/finanzas → /dinero» hid the Finanzas screen (2026-12-06).
    const redirects = (await nextConfig.redirects?.()) ?? [];
    const shadowed = redirects
      .map((r) => r.source)
      .filter((source) => !source.includes(":"))
      .filter((source) => existsSync(join(__dirname, source, "page.tsx")));
    expect(shadowed).toEqual([]);
  });
});
