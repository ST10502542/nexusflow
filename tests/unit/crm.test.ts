import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { activity, customer, deal, project } from "@/server/db/schema";
import { createCustomer, deleteCustomer, getCustomer, listCustomerOptions, listCustomers, updateCustomer } from "@/server/services/customers";
import { createDeal, deleteDeal, updateDeal } from "@/server/services/deals";
import { createProject } from "@/server/services/projects";
import { addMember, makeWorkspace } from "../helpers";

const code = (c: string) => expect.objectContaining({ code: c });
const NOW = new Date("2026-06-15T03:30:00Z"); // 2026-06-14 in New York
const acts = (ws: string, action: string) => db.select().from(activity).where(and(eq(activity.workspaceId, ws), eq(activity.action, action))).all();
const dealRow = (id: string) => db.select().from(deal).where(eq(deal.id, id)).get()!;
const setup = (tz = "UTC") => {
  const ws = makeWorkspace({ tz });
  return { ws, cid: createCustomer(ws.ctx, { name: "Initech" }).id };
};

describe("customers (AC-S8-1)", () => {
  it("creates with optional fields, logs customer.created, blank optionals become null", () => {
    const { ws } = setup();
    const { id } = createCustomer(ws.ctx, { name: "  Acme  ", contactEmail: "", contactName: "Bo", phone: null });
    const c = getCustomer(ws.ctx, id);
    expect(c).toMatchObject({ name: "Acme", contactEmail: null, contactName: "Bo", phone: null });
    expect(acts(ws.ctx.workspaceId, "customer.created").map((a) => a.itemName)).toContain("Acme");
  });
  it("validates name and email, creating nothing", () => {
    const ws = makeWorkspace();
    expect(() => createCustomer(ws.ctx, { name: "  " })).toThrowError(code("VALIDATION"));
    expect(() => createCustomer(ws.ctx, { name: "X", contactEmail: "nope" })).toThrowError(code("VALIDATION"));
    expect(listCustomers(ws.ctx)).toEqual([]);
  });
  it("update is a full replace", () => {
    const { ws, cid } = setup();
    updateCustomer(ws.ctx, { customerId: cid, name: "Initech 2", phone: "555" });
    updateCustomer(ws.ctx, { customerId: cid, name: "Initech 3" });
    expect(getCustomer(ws.ctx, cid)).toMatchObject({ name: "Initech 3", phone: null });
  });
});

describe("deals (AC-S8-2, S8-3)", () => {
  it("stores integer cents and defaults the stage to lead", () => {
    const { ws, cid } = setup();
    const { id } = createDeal(ws.ctx, { customerId: cid, title: "D", value: "1234.56" });
    expect(dealRow(id)).toMatchObject({ valueCents: 123456, stage: "lead", closeDate: null });
    expect(acts(ws.ctx.workspaceId, "deal.created")).toHaveLength(1);
  });
  it("rejects -1, abc, 1.234, blank and over 1,000,000,000; accepts 0 and the max", () => {
    const { ws, cid } = setup();
    for (const value of ["-1", "abc", "1.234", "", "1000000000.01", "1000000001"]) {
      expect(() => createDeal(ws.ctx, { customerId: cid, title: "D", value })).toThrowError(code("VALIDATION"));
    }
    expect(dealRow(createDeal(ws.ctx, { customerId: cid, title: "Z", value: "0" }).id).valueCents).toBe(0);
    expect(dealRow(createDeal(ws.ctx, { customerId: cid, title: "M", value: "1000000000" }).id).valueCents).toBe(100_000_000_000);
    expect(() => createDeal(ws.ctx, { customerId: cid, title: "", value: "1" })).toThrowError(code("VALIDATION"));
  });
  it("moving to won/lost with a blank close date sets today in the workspace timezone", () => {
    const { ws, cid } = setup("America/New_York");
    const { id } = createDeal(ws.ctx, { customerId: cid, title: "D", value: "10" });
    updateDeal(ws.ctx, { dealId: id, customerId: cid, title: "D", value: "10", stage: "won" }, NOW);
    expect(dealRow(id)).toMatchObject({ stage: "won", closeDate: "2026-06-14" });
    const lost = createDeal(ws.ctx, { customerId: cid, title: "L", value: "1", stage: "lost" }, NOW).id;
    expect(dealRow(lost).closeDate).toBe("2026-06-14");
    const explicit = createDeal(ws.ctx, { customerId: cid, title: "E", value: "1", stage: "won", closeDate: "2026-09-01" }, NOW).id;
    expect(dealRow(explicit).closeDate).toBe("2026-09-01");
  });
  it("logs stage changes only when the stage changes; omitted stage keeps current", () => {
    const { ws, cid } = setup();
    const { id } = createDeal(ws.ctx, { customerId: cid, title: "D", value: "10" });
    updateDeal(ws.ctx, { dealId: id, customerId: cid, title: "D2", value: "11" });
    expect(acts(ws.ctx.workspaceId, "deal.stage_changed")).toHaveLength(0);
    updateDeal(ws.ctx, { dealId: id, customerId: cid, title: "D2", value: "11", stage: "proposal" });
    const [log] = acts(ws.ctx.workspaceId, "deal.stage_changed");
    expect(JSON.parse(log.meta!)).toEqual({ from: "lead", to: "proposal" });
    updateDeal(ws.ctx, { dealId: id, customerId: cid, title: "D2", value: "11" });
    expect(dealRow(id).stage).toBe("proposal");
  });
  it("deleteDeal removes it", () => {
    const { ws, cid } = setup();
    const { id } = createDeal(ws.ctx, { customerId: cid, title: "D", value: "1" });
    deleteDeal(ws.ctx, { dealId: id });
    expect(db.select().from(deal).where(eq(deal.id, id)).get()).toBeUndefined();
  });
});

describe("customer list and detail (AC-S8-4, S8-5, S8-6)", () => {
  it("totals use only Won / open stages, count linked projects, and search by name", () => {
    const { ws, cid } = setup();
    const other = createCustomer(ws.ctx, { name: "Globex" }).id;
    for (const [stage, value] of [["won", "100"], ["won", "50.50"], ["lost", "999"], ["lead", "10"], ["proposal", "5"]] as const) {
      createDeal(ws.ctx, { customerId: cid, title: stage, value, stage });
    }
    createDeal(ws.ctx, { customerId: other, title: "g", value: "7", stage: "won" });
    createProject(ws.ctx, { name: "P1", customerId: cid });
    createProject(ws.ctx, { name: "P2", customerId: cid });
    const rows = listCustomers(ws.ctx);
    expect(rows.map((r) => r.name)).toEqual(["Globex", "Initech"]);
    expect(rows.find((r) => r.id === cid)).toMatchObject({ wonCents: 15050, pipelineCents: 1500, projectCount: 2 });
    expect(rows.find((r) => r.id === other)).toMatchObject({ wonCents: 700, pipelineCents: 0, projectCount: 0 });
    expect(listCustomers(ws.ctx, { q: "TECH" }).map((r) => r.name)).toEqual(["Initech"]);
    expect(listCustomers(ws.ctx, { q: "%" })).toEqual([]);
    const detail = getCustomer(ws.ctx, cid);
    expect(detail.deals).toHaveLength(5);
    expect(detail.projects.map((p) => p.name)).toEqual(["P1", "P2"]);
    expect(detail.wonCents).toBe(15050);
  });
  it("option list is id+name sorted, readable by a member", () => {
    const { ws } = setup();
    createCustomer(ws.ctx, { name: "alpha" });
    const member = addMember(ws, "member");
    expect(listCustomerOptions(member.ctx).map((c) => c.name)).toEqual(["alpha", "Initech"]);
    expect(Object.keys(listCustomerOptions(member.ctx)[0]).sort()).toEqual(["id", "name"]);
  });
  it("deleting a customer deletes its deals and nulls project.customerId, keeping the project", () => {
    const { ws, cid } = setup();
    const { id: did } = createDeal(ws.ctx, { customerId: cid, title: "D", value: "1" });
    const { id: pid } = createProject(ws.ctx, { name: "Keep", customerId: cid });
    deleteCustomer(ws.ctx, { customerId: cid });
    expect(db.select().from(deal).where(eq(deal.id, did)).get()).toBeUndefined();
    expect(db.select().from(customer).where(eq(customer.id, cid)).get()).toBeUndefined();
    expect(db.select().from(project).where(eq(project.id, pid)).get()?.customerId).toBeNull();
  });
});

describe("rbac (AC-S8-7)", () => {
  it("member cannot write customers or deals; manager can; data unchanged", () => {
    const { ws, cid } = setup();
    const { id: did } = createDeal(ws.ctx, { customerId: cid, title: "D", value: "5" });
    const member = addMember(ws, "member");
    const manager = addMember(ws, "manager");
    const input = { customerId: cid, title: "X", value: "9" };
    expect(() => createCustomer(member.ctx, { name: "N" })).toThrowError(code("FORBIDDEN"));
    expect(() => updateCustomer(member.ctx, { customerId: cid, name: "N" })).toThrowError(code("FORBIDDEN"));
    expect(() => deleteCustomer(member.ctx, { customerId: cid })).toThrowError(code("FORBIDDEN"));
    expect(() => createDeal(member.ctx, input)).toThrowError(code("FORBIDDEN"));
    expect(() => updateDeal(member.ctx, { ...input, dealId: did })).toThrowError(code("FORBIDDEN"));
    expect(() => deleteDeal(member.ctx, { dealId: did })).toThrowError(code("FORBIDDEN"));
    expect(dealRow(did).title).toBe("D");
    expect(getCustomer(member.ctx, cid).name).toBe("Initech"); // members can read
    expect(createDeal(manager.ctx, input).id).toBeTruthy();
    expect(() => deleteDeal(manager.ctx, { dealId: did })).not.toThrow();
  });
});

describe("tenant isolation", () => {
  it("another workspace's customer/deal ids give NOT_FOUND and nothing changes or leaks", () => {
    const a = setup();
    const b = setup();
    const { id: bDeal } = createDeal(b.ws.ctx, { customerId: b.cid, title: "Secret", value: "100", stage: "won" });
    const NF = code("NOT_FOUND");
    expect(() => getCustomer(a.ws.ctx, b.cid)).toThrowError(NF);
    expect(() => updateCustomer(a.ws.ctx, { customerId: b.cid, name: "Hacked" })).toThrowError(NF);
    expect(() => deleteCustomer(a.ws.ctx, { customerId: b.cid })).toThrowError(NF);
    expect(() => createDeal(a.ws.ctx, { customerId: b.cid, title: "x", value: "1" })).toThrowError(NF);
    expect(() => updateDeal(a.ws.ctx, { dealId: bDeal, customerId: a.cid, title: "x", value: "1" })).toThrowError(NF);
    expect(() => updateDeal(a.ws.ctx, { dealId: createDeal(a.ws.ctx, { customerId: a.cid, title: "m", value: "1" }).id, customerId: b.cid, title: "x", value: "1" })).toThrowError(NF);
    expect(() => deleteDeal(a.ws.ctx, { dealId: bDeal })).toThrowError(NF);
    expect(() => createProject(a.ws.ctx, { name: "P", customerId: b.cid })).toThrowError(NF);
    expect(dealRow(bDeal)).toMatchObject({ title: "Secret", valueCents: 10000 });
    expect(listCustomers(a.ws.ctx).every((c) => c.id !== b.cid)).toBe(true);
    expect(listCustomers(a.ws.ctx).reduce((n, c) => n + c.wonCents, 0)).toBe(0);
    expect(listCustomerOptions(a.ws.ctx).map((c) => c.id)).toEqual([a.cid]);
  });
});

describe("security (SLICE-6 hardening)", () => {
  it("money: odd and huge formats are rejected without overflow; stored cents stay exact integers", () => {
    const { ws, cid } = setup();
    for (const value of ["9".repeat(400), "1e3", "0x10", "１２", "1,000", "12.", ".5", "+5", "-0", "NaN", "Infinity", "1 000"]) {
      expect(() => createDeal(ws.ctx, { customerId: cid, title: "D", value })).toThrowError(code("VALIDATION"));
    }
    expect(() => createDeal(ws.ctx, { customerId: cid, title: "D", value: 5 as unknown as string })).toThrowError(code("VALIDATION"));
    const v = dealRow(createDeal(ws.ctx, { customerId: cid, title: "D", value: "999999999.99" }).id).valueCents;
    expect(v).toBe(99_999_999_999);
    expect(Number.isSafeInteger(v)).toBe(true);
  });
  it("mass assignment: extra fields (workspaceId, valueCents, id, createdAt) are ignored", () => {
    const a = setup();
    const b = setup();
    const extra = { workspaceId: b.ws.ctx.workspaceId, valueCents: -500, id: "forced-id", createdAt: new Date(0) };
    const { id } = createDeal(a.ws.ctx, { customerId: a.cid, title: "D", value: "1", ...extra } as never);
    expect(dealRow(id)).toMatchObject({ workspaceId: a.ws.ctx.workspaceId, valueCents: 100 });
    expect(id).not.toBe("forced-id");
    updateCustomer(a.ws.ctx, { customerId: a.cid, name: "N", ...extra } as never);
    expect(db.select().from(customer).where(eq(customer.id, a.cid)).get()?.workspaceId).toBe(a.ws.ctx.workspaceId);
  });
  it("search treats SQL/LIKE metacharacters literally", () => {
    const { ws } = setup();
    createCustomer(ws.ctx, { name: "O'Brien_50%" });
    for (const q of ["'", "_", "%", "' OR 1=1 --", "\\"]) {
      expect(listCustomers(ws.ctx, { q }).every((c) => c.name.includes(q))).toBe(true);
    }
    expect(listCustomers(ws.ctx, { q: "' OR 1=1 --" })).toEqual([]);
    expect(listCustomers(ws.ctx, { q: "_50%" }).map((c) => c.name)).toEqual(["O'Brien_50%"]);
  });
  it("contact email is length-capped", () => {
    const ws = makeWorkspace();
    expect(() => createCustomer(ws.ctx, { name: "X", contactEmail: `${"a".repeat(250)}@x.io` })).toThrowError(code("VALIDATION"));
  });
  it("deleteDeal returns the deleted row's own customerId (revalidation path never comes from the client)", () => {
    const { ws, cid } = setup();
    const { id } = createDeal(ws.ctx, { customerId: cid, title: "D", value: "1" });
    expect(deleteDeal(ws.ctx, { dealId: id, customerId: "../../anything" } as never)).toEqual({ customerId: cid });
  });
  it("re-opening a won deal with a blank close date clears it; open deals keep an explicit expected date", () => {
    const { ws, cid } = setup();
    const { id } = createDeal(ws.ctx, { customerId: cid, title: "D", value: "1", stage: "won" }, NOW);
    updateDeal(ws.ctx, { dealId: id, customerId: cid, title: "D", value: "1", stage: "lead" });
    expect(dealRow(id).closeDate).toBeNull();
    updateDeal(ws.ctx, { dealId: id, customerId: cid, title: "D", value: "1", stage: "lead", closeDate: "2026-12-31" });
    expect(dealRow(id).closeDate).toBe("2026-12-31");
    expect(() => updateDeal(ws.ctx, { dealId: id, customerId: cid, title: "D", value: "1", closeDate: "2026-02-30" })).toThrowError(code("VALIDATION"));
  });
});
