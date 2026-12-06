import { $, browser, expect } from "@wdio/globals";

/**
 * The phase-5 screens on the real core, through the interface only: first launch, catalogue
 * import from the local upstream stand-in, a search in the Database, a card added with the form.
 */
describe("the screens on the real application", () => {
  it("imports the catalogue from the welcome dialog and follows it on the Data tab", async () => {
    await $("[role=dialog]").$("button*=Importer le catalogue").click();
    await expect($("h1=Paramètres")).toBeDisplayed();
    const task = $("article[aria-label=Catalogue]");
    await task.waitForDisplayed();
    await browser.waitUntil(async () => (await task.getText()).includes("Terminé"), {
      timeout: 30_000,
      interval: 250,
    });
  });

  it("finds a card in the Database and adds it from the form", async () => {
    await $("a*=Database").click();
    await $("input[type=search]").setValue("magicien");
    const card = $("article[aria-labelledby^=card-46986414]");
    await card.waitForDisplayed({ timeout: 10_000 });
    await card.$("button=Ajouter").click();

    await expect($("input[placeholder='ex. LOB']")).toBeDisplayed();
    await $("input[placeholder='ex. LOB']").setValue("LOB");
    const sheet = $("[role=dialog][data-state=open]");
    await sheet.$("button*=Ultra Rare").click();
    await sheet.$("button=Ajouter").click();
    await expect($("li*=Carte ajoutée")).toBeDisplayed();
  });

  it("shows the copy in the collection with its total", async () => {
    await $("a*=Ma collection").click();
    await expect($("button*=Magicien Sombre")).toBeDisplayed();
    await expect($("a*=Ma collection")).toHaveText(expect.stringContaining("1 ex."));
  });
});
