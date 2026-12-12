import { useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Condition, Language } from "@/bindings";
import { useCollectionArchetypes, useCollectionSearch, useCollectionSets } from "@/api/queries";
import { FLAG } from "@/components/domain/assets";
import { FilterGroup, RangeField } from "@/components/domain/layout";
import { SearchField } from "@/components/layout/SearchField";
import { SearchSyntaxHint } from "@/components/layout/SearchSyntaxHint";
import { AssistantButton } from "@/features/assistant/Assistant";
import { COLLECTION_EXAMPLES } from "@/features/assistant/examples";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { PillGroup } from "@/components/ui/toggle-group";
import { CONDITION_DOT, CONDITIONS, LANGUAGES, FILTER_RARITIES, RARITY_CODE } from "@/domain/vocabulary";
import { SavedFilters } from "@/features/filters/SavedFilters";
import { FilterSidebar } from "@/features/filters/Sidebar";
import { useCollectionNavigation } from "@/features/collection/navigation";
import {
  COLLECTION_FILTER_KEYS,
  activeFilterCount,
  parseCollectionSearch,
  toCollectionQuery,
  withoutFilters,
  type CollectionSearch,
} from "@/features/collection/search";

import { cn } from "@/lib/cn";

export function CollectionSearchField() {
  const { t } = useTranslation();
  const search = useSearch({ from: "/collection" });
  const go = useCollectionNavigation();
  const results = useCollectionSearch(toCollectionQuery(search));
  const onSearch = useCallback((q: string) => go((s) => ({ ...s, q: q || undefined })), [go]);
  return (
    <div className="flex w-full min-w-0 items-center gap-2">
      <SearchField
        value={search.q ?? ""}
        onSearch={onSearch}
        placeholder={t("topbar.searchCollection")}
        busy={results.isFetching}
        historySpace="collection"
        hint={<SearchSyntaxHint />}
      />
      <AssistantButton
        value={search.ask}
        onAsk={(ask) => go((s) => ({ ...s, ask }))}
        examples={COLLECTION_EXAMPLES}
      />
    </div>
  );
}

export function CollectionSidebar() {
  const { t } = useTranslation();
  const search = useSearch({ from: "/collection" });
  const go = useCollectionNavigation();
  const sets = useCollectionSets();
  const archetypes = useCollectionArchetypes();
  const set = <K extends keyof CollectionSearch>(key: K, value: CollectionSearch[K]) =>
    go((s) => ({ ...s, [key]: Array.isArray(value) && value.length === 0 ? undefined : value }));

  return (
    <FilterSidebar
      count={activeFilterCount(search, COLLECTION_FILTER_KEYS)}
      onReset={() => go((s) => withoutFilters(s, COLLECTION_FILTER_KEYS))}
      saved={
        <SavedFilters
          scope="COLLECTION"
          search={search}
          parse={parseCollectionSearch}
          onApply={(state) => go(() => state)}
        />
      }
    >
      <FilterGroup title={t("filters.set")} count={search.set?.length ?? 0}>
        <Combobox
          multiple
          label={t("filters.set")}
          placeholder={t("filters.allSets")}
          empty={t("form.noSuggestion")}
          value={search.set ?? []}
          onChange={(value) => set("set", value)}
          options={(sets.data ?? []).map((s) => ({
            value: s.code,
            label: s.name ? `${s.code} · ${s.name}` : s.code,
          }))}
        />
      </FilterGroup>
      <FilterGroup title={t("filters.rarity")} count={search.rarity?.length ?? 0}>
        <Combobox
          multiple
          label={t("filters.rarity")}
          placeholder={t("filters.allRarities")}
          empty={t("form.noSuggestion")}
          value={search.rarity ?? []}
          onChange={(value) => set("rarity", value)}
          options={FILTER_RARITIES.map((r) => ({
            value: r,
            label: t(`rarities.${r}`),
            hint: RARITY_CODE[r],
          }))}
        />
      </FilterGroup>
      <FilterGroup title={t("filters.language")} count={search.language?.length ?? 0}>
        <PillGroup<Language>
          label={t("filters.language")}
          value={(search.language ?? []) as Language[]}
          onValueChange={(value) => set("language", value)}
          options={LANGUAGES.map((l) => ({
            value: l,
            title: t(`languages.${l}`),
            label: (
              <>
                <img src={FLAG[l]} alt="" className="h-2.75 w-4 rounded-xs" />
                {l}
              </>
            ),
          }))}
        />
      </FilterGroup>
      <FilterGroup title={t("filters.condition")} count={search.condition?.length ?? 0}>
        <PillGroup<Condition>
          label={t("filters.condition")}
          value={(search.condition ?? []) as Condition[]}
          onValueChange={(value) => set("condition", value)}
          options={CONDITIONS.map((c) => ({
            value: c,
            title: t(`conditions.${c}`),
            label: (
              <>
                <span aria-hidden className={cn("size-2 rounded-full", CONDITION_DOT[c])} />
                {c}
              </>
            ),
          }))}
        />
      </FilterGroup>
      <FilterGroup title={t("filters.edition")} count={search.firstEdition ? 1 : 0}>
        <label className="flex items-center justify-between gap-2 text-body">
          {t("filters.firstEditionOnly")}
          <Switch
            checked={search.firstEdition ?? false}
            onCheckedChange={(checked) => set("firstEdition", checked || undefined)}
          />
        </label>
      </FilterGroup>
      <FilterGroup title={t("filters.archetype")} count={search.archetype?.length ?? 0}>
        <Combobox
          multiple
          label={t("filters.archetype")}
          placeholder={t("filters.allArchetypes")}
          empty={t("form.noSuggestion")}
          value={search.archetype ?? []}
          onChange={(value) => set("archetype", value)}
          options={(archetypes.data ?? []).map((a) => ({ value: a, label: a }))}
        />
      </FilterGroup>
      <FilterGroup
        title={t("filters.quantityAndPrice")}
        count={
          [search.minQuantity, search.maxQuantity, search.minPrice, search.maxPrice].filter((v) => v != null)
            .length
        }
      >
        <div className="flex flex-col gap-3">
          <RangeField
            label={t("filters.quantity")}
            min={search.minQuantity ?? null}
            max={search.maxQuantity ?? null}
            onChange={(min, max) =>
              go((s) => ({ ...s, minQuantity: min ?? undefined, maxQuantity: max ?? undefined }))
            }
          />
          <RangeField
            label={t("filters.price")}
            unit={t("common.euro")}
            step={0.01}
            min={search.minPrice ?? null}
            max={search.maxPrice ?? null}
            onChange={(min, max) =>
              go((s) => ({ ...s, minPrice: min ?? undefined, maxPrice: max ?? undefined }))
            }
          />
        </div>
      </FilterGroup>
      <FilterGroup title={t("filters.comment")} count={search.comment ? 1 : 0}>
        <CommentFilter
          value={search.comment ?? ""}
          onChange={(comment) => set("comment", comment || undefined)}
        />
      </FilterGroup>
    </FilterSidebar>
  );
}

/** Applied 400 ms after the last keystroke. */
function CommentFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState(value);
  const [previous, setPrevious] = useState(value);
  if (previous !== value) {
    setPrevious(value);
    setText(value);
  }
  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => onChange(text), 400);
    return () => clearTimeout(timer);
  }, [text, value, onChange]);
  return (
    <Input
      aria-label={t("filters.comment")}
      placeholder={t("filters.commentPlaceholder")}
      value={text}
      onChange={(e) => setText(e.target.value)}
    />
  );
}
