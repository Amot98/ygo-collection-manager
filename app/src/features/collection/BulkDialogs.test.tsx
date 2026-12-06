import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@/i18n";
import { createFakeCore } from "@/api/fake";
import { BulkEditDialog } from "@/features/collection/BulkDialogs";
import { renderWithCore } from "@/test/render";

async function setup() {
  const core = createFakeCore();
  const page = await core.searchCollection({ q: null, page: 0, pageSize: 2 });
  const spy = vi.spyOn(core, "bulkUpdateCards");
  renderWithCore(<BulkEditDialog rows={page.items} open onOpenChange={() => {}} />, core);
  return { core, rows: page.items, spy };
}

describe("« Modifier n exemplaires »", () => {
  it("sends only the fields that were filled in", async () => {
    const user = userEvent.setup();
    const { rows, spy } = await setup();
    const dialog = await screen.findByRole("dialog", { name: "Modifier 2 exemplaires" });
    const apply = within(dialog).getByRole("button", { name: /Appliquer/ });
    expect(apply).toBeDisabled();

    await user.type(within(dialog).getByRole("textbox", { name: "Commentaire" }), "Classeur B");
    await user.click(apply);

    expect(spy).toHaveBeenCalledWith({
      ids: rows.map((r) => r.id),
      comment: { op: "set", value: "Classeur B" },
      archetype: { op: "keep" },
      priceCents: { op: "keep" },
    });
  });

  it("can clear a text field on every selected copy", async () => {
    const user = userEvent.setup();
    const { spy } = await setup();
    const dialog = await screen.findByRole("dialog");
    const archetype = within(dialog).getByRole("radiogroup", { name: "Archétype" });
    await user.click(within(archetype).getByRole("radio", { name: "Vider" }));
    await user.click(within(dialog).getByRole("button", { name: /Appliquer/ }));
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ archetype: { op: "clear" }, comment: { op: "keep" } }),
    );
  });

  it("refuses a price that is not a number", async () => {
    const user = userEvent.setup();
    await setup();
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "Prix unitaire" }), "abc");
    expect(within(dialog).getByRole("button", { name: /Appliquer/ })).toBeDisabled();
  });
});
