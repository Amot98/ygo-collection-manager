import { cn } from "@/lib/cn";

describe("cn", () => {
  it("keeps a theme text size next to a text colour", () => {
    expect(cn("text-body-strong text-fg-secondary", "text-fg-disabled")).toBe(
      "text-body-strong text-fg-disabled",
    );
  });

  it("lets a later size or colour win", () => {
    expect(cn("text-body", "text-caption")).toBe("text-caption");
    expect(cn("bg-paper", "bg-primary/12")).toBe("bg-primary/12");
  });
});
