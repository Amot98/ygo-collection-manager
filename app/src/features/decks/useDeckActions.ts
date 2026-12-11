/**
 * What can be done to a saved deck from anywhere (the home grid, the sidebar, the builder):
 * duplicate it, delete it with « Annuler », rename it. Toasts say what happened.
 */
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { notifyError, notifySuccess } from "@/api/notify";
import { useCreateDeck, useDeleteDeck, useDuplicateDeck, useFetchDeck, useSaveDeck } from "@/api/queries";
import { clearDraft } from "@/features/decks/drafts";

export const NAME_MAX = 64;

export function useDeckActions() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const fetchDeck = useFetchDeck();
  const duplicate = useDuplicateDeck();
  const remove = useDeleteDeck();
  const create = useCreateDeck({ silent: true });
  const save = useSaveDeck();

  return {
    pending: duplicate.isPending || remove.isPending || save.isPending,
    duplicate: async (id: string, name: string) => {
      const copy = await duplicate.mutateAsync({
        id,
        name: t("decks.copyOf", { name }).slice(0, NAME_MAX),
      });
      notifySuccess(t("decks.toast.duplicated"), {
        description: copy.name,
        action: {
          label: t("decks.toast.open"),
          onClick: () => void navigate({ to: "/decks/$deckId", params: { deckId: copy.id } }),
        },
      });
      return copy;
    },
    /** Deletes the deck; the toast's « Annuler » creates it again from what was read before. */
    remove: async (id: string) => {
      const deck = await fetchDeck(id);
      await remove.mutateAsync(id);
      clearDraft(id);
      notifySuccess(t("decks.toast.deleted", { name: deck.name }), {
        action: {
          label: t("decks.toast.undo"),
          onClick: () =>
            void create
              .mutateAsync({
                name: deck.name,
                cover: deck.cover,
                main: deck.main,
                extra: deck.extra,
                side: deck.side,
              })
              .then((restored) =>
                notifySuccess(t("decks.toast.restored"), {
                  description: restored.name,
                  action: {
                    label: t("decks.toast.open"),
                    onClick: () => void navigate({ to: "/decks/$deckId", params: { deckId: restored.id } }),
                  },
                }),
              )
              .catch(notifyError),
        },
      });
    },
    rename: async (id: string, name: string) => {
      const deck = await fetchDeck(id);
      await save.mutateAsync({
        id,
        deck: { name, cover: deck.cover, main: deck.main, extra: deck.extra, side: deck.side },
      });
    },
  };
}
