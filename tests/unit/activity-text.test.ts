import { describe, expect, it } from "vitest";
import { describeActivity } from "@/lib/activity-text";

describe("describeActivity", () => {
  it("maps known actions", () => {
    expect(describeActivity("deal.stage_changed", '{"from":"proposal","to":"won"}')).toEqual(["moved", " to Won"]);
    expect(describeActivity("task.moved", '{"to":"in_progress"}')).toEqual(["moved", " to In Progress"]);
    expect(describeActivity("comment.added", null)).toEqual(["commented on", ""]);
    expect(describeActivity("project.status_changed", '{"to":"on_hold"}')).toEqual(["changed the status of", ", to on hold"]);
    expect(describeActivity("member.role_changed", '{"from":"a","to":"b"}')[1]).toBe(", from a to b");
  });
  it("falls back to the raw verb and survives bad meta", () => {
    expect(describeActivity("foo.bar_baz", "{oops")).toEqual(["foo bar baz", ""]);
  });
});
