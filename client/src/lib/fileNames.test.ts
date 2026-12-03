import { readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** Every module path under src, without its extension. */
function modules(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return modules(path);
    return /\.(tsx?|mts)$/.test(name) ? [path.replace(/\.(tsx?|mts)$/, "")] : [];
  });
}

describe("file names", () => {
  // Windows (Daniel's server) does not tell «partForm» from «PartForm», so an
  // import of one may load the other and the build breaks there only.
  it("no two modules differ only in upper or lower case", () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const m of modules(resolve(__dirname, ".."))) {
      const other = seen.get(m.toLowerCase());
      if (other && other !== m) clashes.push(`${other} / ${m}`);
      seen.set(m.toLowerCase(), m);
    }
    expect(clashes).toEqual([]);
  });
});
