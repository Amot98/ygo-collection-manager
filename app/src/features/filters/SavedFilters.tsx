import { Bookmark, Plus, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { FilterScope } from "@/bindings";
import { useDeleteSavedFilter, useSaveFilter, useSavedFilters } from "@/api/queries";
import { notifySuccess } from "@/api/notify";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { cn } from "@/lib/cn";

/** The filter state a saved filter stores: everything but the page. */
const stateOf = (search: Record<string, unknown>) => {
  const rest = { ...search };
  delete rest.page;
  return JSON.stringify(rest, Object.keys(rest).sort());
};

/**
 * Named filter states of a space: a chip reapplies one and is marked when it equals
 * the current state; saving asks for a name (same name replaces); deleting offers « Annuler ».
 */
export function SavedFilters({
  scope,
  search,
  onApply,
}: {
  scope: FilterScope;
  search: Record<string, unknown>;
  onApply: (state: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const saved = useSavedFilters(scope);
  const save = useSaveFilter();
  const remove = useDeleteSavedFilter();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const current = stateOf(search);

  const submit = () => {
    if (!name.trim()) return;
    save.mutate(
      { scope, name, state: current },
      {
        onSuccess: (filter) => {
          setNaming(false);
          setName("");
          notifySuccess(t("filters.savedToast", { name: filter.name }));
        },
      },
    );
  };

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h3 className="text-overline text-fg-secondary uppercase">{t("filters.saved")}</h3>
        <Button variant="text" size="sm" onClick={() => setNaming(true)}>
          <Plus aria-hidden className="size-4" />
          {t("filters.save")}
        </Button>
      </div>
      {saved.data?.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {saved.data.map((filter) => {
            const active = stateOf(JSON.parse(filter.state) as Record<string, unknown>) === current;
            return (
              <li
                key={filter.id}
                className={cn(
                  "inline-flex items-center rounded-full border",
                  active ? "border-primary/45 bg-primary/15 text-primary-text" : "border-border",
                )}
              >
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onApply(JSON.parse(filter.state) as Record<string, unknown>)}
                  className="inline-flex h-control-sm items-center gap-1.5 pr-1 pl-3 text-body-strong"
                >
                  <Bookmark aria-hidden className="size-3.5" />
                  {filter.name}
                </button>
                <button
                  type="button"
                  aria-label={t("filters.deleteSaved", { name: filter.name })}
                  onClick={() =>
                    remove.mutate(filter.id, {
                      onSuccess: (deleted) =>
                        notifySuccess(t("filters.deletedToast", { name: deleted.name }), {
                          action: {
                            label: t("toasts.undo"),
                            onClick: () =>
                              save.mutate({ scope: deleted.scope, name: deleted.name, state: deleted.state }),
                          },
                        }),
                    })
                  }
                  className="mr-1 rounded-full p-1 text-fg-secondary hover:bg-surface-hover hover:text-fg"
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-caption text-fg-secondary">{t("filters.noSaved")}</p>
      )}

      <Dialog open={naming} onOpenChange={setNaming}>
        <DialogContent
          width="sm"
          title={t("filters.saveTitle")}
          description={t("filters.overwriteHint")}
          footer={
            <>
              <Button variant="text" onClick={() => setNaming(false)}>
                {t("common.cancel")}
              </Button>
              <Button onClick={submit} loading={save.isPending} disabled={!name.trim()}>
                {t("common.save")}
              </Button>
            </>
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <Field label={t("filters.name")}>
              {({ id }) => (
                <Input
                  id={id}
                  autoFocus
                  maxLength={60}
                  placeholder={t("filters.namePlaceholder")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
