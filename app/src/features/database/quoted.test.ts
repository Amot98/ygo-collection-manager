import { describe, expect, it } from "vitest";
import { splitQuoted } from "@/features/database/quoted";

describe("splitQuoted", () => {
  it("finds each quoted name", () => {
    expect(splitQuoted('ajouter 1 monstre "K9" depuis votre Deck')).toEqual([
      { text: "ajouter 1 monstre " },
      { text: '"K9"', term: "K9" },
      { text: " depuis votre Deck" },
    ]);
  });

  it("reads a quoted name that has quotes of its own as one name", () => {
    expect(splitQuoted('effet de ""Une Affaire pour K9"" qu\'une fois').map((p) => p.term)).toEqual([
      undefined,
      "Une Affaire pour K9",
      undefined,
    ]);
  });

  it("finds several names, curly quotes too", () => {
    const terms = splitQuoted('monstres "Musique" exclus, “Melodious” et "1er Mouvement Solo"').flatMap(
      (p) => (p.term ? [p.term] : []),
    );
    expect(terms).toEqual(["Musique", "Melodious", "1er Mouvement Solo"]);
  });

  it("leaves text without a pair of quotes alone", () => {
    expect(splitQuoted("Aucune citation ici.")).toEqual([{ text: "Aucune citation ici." }]);
    expect(splitQuoted('Un seul " guillemet')).toEqual([{ text: 'Un seul " guillemet' }]);
    expect(splitQuoted('"" vide')).toEqual([{ text: '"" vide' }]);
  });
});
