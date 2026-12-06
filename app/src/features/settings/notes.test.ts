import { describe, expect, it } from "vitest";
import { compareVersions, parseNote, releaseNotes } from "@/features/settings/notes";

describe("release notes", () => {
  it("compares versions numerically", () => {
    expect(compareVersions("1.0.10", "1.0.9")).toBeGreaterThan(0);
    expect(compareVersions("1.2.0", "2.0.0")).toBeLessThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
  });

  it("shows the installed version and older ones, newest first", () => {
    const sources = {
      "/release-notes/1.0.0.md": "a",
      "/release-notes/1.0.10.md": "c",
      "/release-notes/1.0.2.md": "b",
      "/release-notes/1.1.0.md": "not released yet",
      "/release-notes/README.md": "not a version",
    };
    expect(releaseNotes("1.0.10", sources).map((n) => n.version)).toEqual(["1.0.10", "1.0.2", "1.0.0"]);
  });

  it("reads headings, lists, paragraphs, bold and code", () => {
    const blocks = parseNote(
      [
        "<!-- a comment -->",
        "### Corrections",
        "- **Filtres** : le `tri`",
        "  continue ici",
        "- deux",
        "",
        "Fin",
        "du texte.",
      ].join("\n"),
    );
    expect(blocks).toEqual([
      { kind: "heading", text: [{ kind: "text", text: "Corrections" }] },
      {
        kind: "list",
        items: [
          [
            { kind: "strong", text: "Filtres" },
            { kind: "text", text: " : le " },
            { kind: "code", text: "tri" },
            { kind: "text", text: " continue ici" },
          ],
          [{ kind: "text", text: "deux" }],
        ],
      },
      { kind: "paragraph", text: [{ kind: "text", text: "Fin du texte." }] },
    ]);
  });

  it("has a note for every bundled version", () => {
    expect(releaseNotes("999.0.0").length).toBeGreaterThan(0);
  });
});
