import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@/i18n";
import { createFakeCore } from "@/api/fake";
import { App } from "@/App";

describe("application shell on the simulated core", () => {
  it("applies the stored preferences to the document", async () => {
    render(<App core={createFakeCore({ settings: { mode: "light", theme: "blueEyes" } })} />);
    expect(await screen.findByRole("link", { name: /^Collection\s*\d/ })).toBeInTheDocument();
    expect(document.documentElement.dataset.mode).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("blueEyes");
  });

  it("changes mode, theme and language at once from the preferences", async () => {
    const user = userEvent.setup();
    const core = createFakeCore();
    render(<App core={core} initialPath="/settings/preferences" />);

    await user.click(await screen.findByRole("button", { name: "Clair" }));
    expect(document.documentElement.dataset.mode).toBe("light");

    const themes = screen.getByRole("group", { name: "Thème" });
    await user.click(within(themes).getByRole("button", { name: "Dragon Blanc aux Yeux Bleus" }));
    expect(document.documentElement.dataset.theme).toBe("blueEyes");

    await user.click(screen.getByRole("button", { name: "English" }));
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");

    expect(await core.getSettings()).toMatchObject({ mode: "light", theme: "blueEyes", uiLanguage: "en" });
  });

  it("applies a custom theme from rules derived from its four colours", async () => {
    const [sample] = (await createFakeCore().listThemes()).themes;
    render(<App core={createFakeCore({ settings: { theme: sample?.id } })} />);
    expect(await screen.findByRole("link", { name: /^Collection\s*\d/ })).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe(sample?.id);
    const rules = document.getElementById("ygo-custom-themes")?.textContent ?? "";
    expect(rules).toContain(`[data-theme="${sample?.id}"][data-theme][data-mode="dark"]`);
    expect(rules).toContain(`[data-theme="${sample?.id}"][data-theme][data-mode="light"]`);
    expect(rules).toContain("--ygo-accent: #F2D25C;");
  });

  it("falls back on Magicien Sombre, once and saying so, when the active theme is gone", async () => {
    const core = createFakeCore({ scenario: "missing-theme" });
    render(<App core={core} />);
    expect(
      await screen.findByText(/Le thème choisi est introuvable, retour à Magicien Sombre/),
    ).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe("darkMagician");
    expect(await core.getSettings()).toMatchObject({ theme: "darkMagician" });
  });

  it("keeps the built-in themes when the custom ones cannot be read", async () => {
    render(
      <App core={createFakeCore({ scenario: "themes-unavailable" })} initialPath="/settings/preferences" />,
    );
    expect(await screen.findByText("Thèmes personnalisés indisponibles")).toBeInTheDocument();
    const themes = screen.getByRole("group", { name: "Thème" });
    expect(within(themes).getByRole("button", { name: "Magicien Sombre" })).toBeInTheDocument();
  });

  it("explains an unreachable core and offers to retry", async () => {
    render(<App core={createFakeCore({ scenario: "core-unavailable" })} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Impossible de joindre le cœur de ygo");
    expect(within(alert).getByRole("button", { name: "Réessayer" })).toBeEnabled();
  });
});
