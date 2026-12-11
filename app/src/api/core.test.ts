import { describe, expect, it } from "vitest";
import { CoreError, isAppError, toCoreError } from "@/api/core";

describe("toCoreError", () => {
  it("keeps the core's code, message and fields", () => {
    const fields = [{ path: "cards[0].quantity", code: "min" }];
    const error = toCoreError({ code: "VALIDATION", message: "Invalid card", fields });
    expect(error).toBeInstanceOf(CoreError);
    expect(error).toMatchObject({ code: "VALIDATION", message: "Invalid card", fields });
  });

  it("gives a refusal without fields an empty list, never undefined", () => {
    expect(toCoreError({ code: "NOT_FOUND", message: "Gone" }).fields).toEqual([]);
  });

  it("returns a CoreError unchanged", () => {
    const original = new CoreError({ code: "STALE_VERSION", message: "Changed", fields: [] });
    expect(toCoreError(original)).toBe(original);
  });

  it("turns anything else — an IPC failure, a panic, a bare string — into INTERNAL", () => {
    expect(toCoreError(new Error("ipc closed"))).toMatchObject({ code: "INTERNAL", message: "ipc closed" });
    expect(toCoreError("command panicked")).toMatchObject({ code: "INTERNAL", message: "command panicked" });
    expect(toCoreError(undefined)).toMatchObject({ code: "INTERNAL", fields: [] });
  });

  it("does not mistake a half-shaped object for a core refusal", () => {
    expect(isAppError({ code: "VALIDATION" })).toBe(false);
    expect(isAppError({ code: 3, message: "x" })).toBe(false);
    expect(isAppError(null)).toBe(false);
    expect(toCoreError({ code: "VALIDATION" }).code).toBe("INTERNAL");
  });
});
