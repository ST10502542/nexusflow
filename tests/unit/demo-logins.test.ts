import { describe, expect, it } from "vitest";
import { DEMO_LOGINS, DEMO_PASSWORD } from "@/lib/demo-logins";
import * as seed from "@/server/seed/data";

describe("demo-logins", () => {
  it("matches the seeded people", () => {
    expect(DEMO_PASSWORD).toBe(seed.DEMO_PASSWORD);
    for (const l of DEMO_LOGINS) {
      expect(seed.PEOPLE.find((p) => p.email === l.email)).toMatchObject({ name: l.name, role: l.role });
    }
  });
});
