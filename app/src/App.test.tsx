import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@/i18n";
import { createFakeCore } from "@/api/fake";
import { App } from "@/App";

describe("application shell on the simulated core", () => {
  it("applies the stored preferences to the document", async () => {
    render(<App core={createFakeCore({ settings: { mode: "light", theme: "blueEyes" } })} />);
    expect(await screen.findByRole("link", { name: /Ma collection/ })).toBeInTheDocument();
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
    await user.click(within(themes).getByRole("button", { name: /Dragon Blanc/ }));
    expect(document.documentElement.dataset.theme).toBe("blueEyes");

    await user.click(screen.getByRole("button", { name: "English" }));
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");

    expect(await core.getSettings()).toMatchObject({ mode: "light", theme: "blueEyes", uiLanguage: "en" });
  });

  it("explains an unreachable core and offers to retry", async () => {
    render(<App core={createFakeCore({ scenario: "core-unavailable" })} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Impossible de joindre le cœur de ygo");
    expect(within(alert).getByRole("button", { name: "Réessayer" })).toBeEnabled();
  });
});
