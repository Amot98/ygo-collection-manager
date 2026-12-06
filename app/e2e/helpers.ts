import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Opens the web build on the simulated core, at a screen and in a scenario. */
export async function openApp(
  page: Page,
  { path = "/collection", scenario = "default" }: { path?: string; scenario?: string } = {},
) {
  await page.goto(`/?scenario=${scenario}&path=${encodeURIComponent(path)}`);
}

/** No serious or critical accessibility violation on what is shown. */
export async function expectAccessible(page: Page, context: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(
    serious,
    `${context}: ${serious.map((v) => `${v.id} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`).join("; ")}`,
  ).toEqual([]);
}

/** Answers the next path prompt (the web build's stand-in for the native file dialog). */
export function answerFileDialog(page: Page, path: string) {
  page.once("dialog", (dialog) => void dialog.accept(path));
}

/** Fills the card form for Magicien Sombre (LOB, Ultra Rare). */
export async function fillDarkMagician(page: Page) {
  const sheet = page.getByRole("dialog", { name: "Ajouter un exemplaire" });
  await sheet.getByLabel("Nom de la carte").fill("Magicien");
  await page.getByRole("option", { name: /^Magicien Sombre/ }).click();
  await sheet.getByLabel("Set / code d'impression").fill("LOB");
  await sheet
    .getByRole("radiogroup", { name: "Rareté" })
    .getByRole("radio", { name: /Ultra Rare/ })
    .click();
  return sheet;
}
