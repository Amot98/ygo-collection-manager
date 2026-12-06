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
      "/release-notes/fr/1.0.0.md": "a",
      "/release-notes/fr/1.0.10.md": "c",
      "/release-notes/fr/1.0.2.md": "b",
      "/release-notes/fr/1.1.0.md": "not released yet",
      "/release-notes/fr/README.md": "not a version",
    };
    expect(releaseNotes("1.0.10", "fr", sources).map((n) => n.version)).toEqual(["1.0.10", "1.0.2", "1.0.0"]);
  });

  it("reads the interface's language, French when a translation is missing", () => {
    const sources = {
      "/release-notes/fr/1.0.0.md": "Première",
      "/release-notes/fr/1.0.1.md": "Corrections",
      "/release-notes/en/1.0.1.md": "Fixes",
    };
    const text = (language: string) =>
      releaseNotes("1.0.1", language, sources).map(
        (n) => n.blocks[0]?.kind === "paragraph" && n.blocks[0].text[0]?.text,
      );
    expect(text("en")).toEqual(["Fixes", "Première"]);
    expect(text("fr")).toEqual(["Corrections", "Première"]);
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

  it("bundles the notes in both languages", () => {
    const versions = (language: string) => releaseNotes("999.0.0", language).map((n) => n.version);
    expect(versions("fr").length).toBeGreaterThan(0);
    expect(versions("en")).toEqual(versions("fr"));
  });
});
