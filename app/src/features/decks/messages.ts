/** Deck problems and refused additions, worded from their fields. */
import type { TFunction } from "i18next";
import type { DeckIssue } from "@/bindings";
import type { AddRefusal, Zone } from "@/features/decks/rules";

/** A sentence for `issue`; `nameOf` names a card by passcode (its passcode when unknown). */
export function issueText(t: TFunction, issue: DeckIssue, nameOf: (passcode: number) => string): string {
  switch (issue.kind) {
    case "mainTooSmall":
      return t("decks.issue.mainTooSmall", { count: issue.count, min: issue.min });
    case "mainTooLarge":
    case "extraTooLarge":
    case "sideTooLarge":
      return t(`decks.issue.${issue.kind}`, { count: issue.count, max: issue.max });
    case "tooManyCopies":
      return t("decks.issue.tooManyCopies", {
        name: nameOf(issue.passcode),
        count: issue.count,
        max: issue.max,
      });
    default:
      return t(`decks.issue.${issue.kind}`, { name: nameOf(issue.passcode) });
  }
}

/** The short form for a list (sidebar, deck cards), where card names are not loaded. */
export function issueSummary(t: TFunction, issue: DeckIssue): string {
  switch (issue.kind) {
    case "mainTooSmall":
      return t("decks.issue.mainTooSmall", { count: issue.count, min: issue.min });
    case "mainTooLarge":
    case "extraTooLarge":
    case "sideTooLarge":
      return t(`decks.issue.${issue.kind}`, { count: issue.count, max: issue.max });
    default:
      return t(`decks.issue.${issue.kind}Card`);
  }
}

export function refusalText(t: TFunction, refusal: AddRefusal, name: string): string {
  switch (refusal.reason) {
    case "copies": {
      const where = (["main", "extra", "side"] as Zone[])
        .filter((zone) => refusal.counts[zone] > 0)
        .map((zone) => `${t(`decks.zoneShort.${zone}`)} ${refusal.counts[zone]}`)
        .join(" · ");
      return t("decks.refusal.copies", { name, count: refusal.counts.total, where, max: refusal.max });
    }
    case "notPlayable":
      return t("decks.refusal.notPlayable", { name });
    case "banned":
      return t("decks.refusal.banned", { name });
    case "zoneFull":
      return t("decks.refusal.zoneFull", { zone: t(`decks.zones.${refusal.zone}`), max: refusal.max });
    case "wrongZone":
      return t("decks.refusal.wrongZone");
  }
}
