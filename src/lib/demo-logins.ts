/** Public demo credentials, kept tiny so the login bundle does not pull in the whole seed. tests/unit/demo-logins.test.ts keeps it in sync with seed/data.ts. */
export const DEMO_PASSWORD = "demo1234";
export const DEMO_LOGINS = [
  { email: "owner@acme.test", name: "Olivia Park", role: "owner" },
  { email: "admin@acme.test", name: "Adam Reyes", role: "admin" },
  { email: "manager@acme.test", name: "Maya Chen", role: "manager" },
  { email: "member@acme.test", name: "Leo Martins", role: "member" },
] as const;
