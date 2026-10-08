import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(process.cwd(), "src");
const ALLOWED = [
  `server${path.sep}db${path.sep}`,
  `server${path.sep}auth.ts`,
  `server${path.sep}context.ts`,
  `server${path.sep}seed${path.sep}`,
];

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
}

describe("tenant guard", () => {
  it('only allowed files import the raw db ("@/server/db")', () => {
    const offenders = walk(SRC).filter((f) => {
      const rel = path.relative(SRC, f);
      if (ALLOWED.some((a) => rel.startsWith(a))) return false;
      return /from\s+["']@\/server\/db["']/.test(fs.readFileSync(f, "utf8"));
    });
    expect(offenders).toEqual([]);
  });
});
