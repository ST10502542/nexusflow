import { describe, expect, it } from "vitest";
import { checkUpload, formatBytes, MAX_UPLOAD_BYTES } from "@/lib/upload";

describe("client upload check", () => {
  it("accepts allowed types within the limit", () => {
    expect(checkUpload({ name: "Report.PDF", size: 100 })).toBeNull();
    expect(checkUpload({ name: "a.csv", size: MAX_UPLOAD_BYTES })).toBeNull();
  });
  it("rejects bad type, no extension, empty and oversize", () => {
    expect(checkUpload({ name: "x.exe", size: 1 })).not.toBeNull();
    expect(checkUpload({ name: "noext", size: 1 })).not.toBeNull();
    expect(checkUpload({ name: "a.txt", size: 0 })).not.toBeNull();
    expect(checkUpload({ name: "a.txt", size: MAX_UPLOAD_BYTES + 1 })).not.toBeNull();
  });
  it("formats sizes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
  });
});
