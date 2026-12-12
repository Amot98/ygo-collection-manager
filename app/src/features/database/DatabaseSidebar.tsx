import { useSearch } from "@tanstack/react-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { Attribute, Frame } from "@/bindings";
import { useDatabaseArchetypes, useDatabaseSearch, useSets, useSettings } from "@/api/queries";
import { ATTRIBUTE_ICON } from "@/components/domain/assets";
import { FilterGroup, RangeField } from "@/components/domain/layout";
import { SearchField } from "@/components/layout/SearchField";
import { SearchSyntaxHint } from "@/components/layout/SearchSyntaxHint";
import { AssistantButton } from "@/features/assistant/Assistant";
import { DATABASE_EXAMPLES } from "@/features/assistant/examples";
import { Combobox } from "@/components/ui/combobox";
import { PillGroup, SegmentedGroup } from "@/components/ui/toggle-group";
import { ATTRIBUTES, FRAMES, FRAME_COLOR, FILTER_RARITIES, RARITY_CODE } from "@/domain/vocabulary";
import { SavedFilters } from "@/features/filters/SavedFilters";
import { FilterSidebar } from "@/features/filters/Sidebar";
import { useDatabaseNavigation } from "@/features/database/navigation";
import { activeFilterCount, withoutFilters } from "@/features/collection/search";
import {
  DATABASE_FILTER_KEYS,
  hasMonsterFrame,
  parseDatabaseSearch,
  typesForFrames,
  toDatabaseQuery,
  type DatabaseSearch,
} from "@/features/database/search";
import { cn } from "@/lib/cn";

const SUBTYPES = ["FLIP", "GEMINI", "SPIRIT", "TOON", "TUNER", "UNION"] as const;

export function DatabaseSearchField({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation();
  const search = useSearch({ from: "/database" });
  const lang = useSettings().data?.cardLanguage ?? "fr";
  const go = useDatabaseNavigation();
  const results = useDatabaseSearch(toDatabaseQuery(search, lang), !disabled);
  const onSearch = useCallback((q: string) => go((s) => ({ ...s, q: q || undefined })), [go]);
  return (
    <div className="flex w-full min-w-0 items-center gap-2">
      <SearchField
        value={search.q ?? ""}
        onSearch={onSearch}
        placeholder={disabled ? t("topbar.searchDisabled") : t("topbar.searchDatabase")}
        busy={results.isFetching}
        historySpace="database"
        hint={<SearchSyntaxHint exactName />}
        disabled={disabled}
      />
      <AssistantButton
        value={search.ask}
        onAsk={(ask) => go((s) => ({ ...s, ask }))}
        examples={DATABASE_EXAMPLES}
        disabled={disabled}
      />
    </div>
  );
}

export function DatabaseSidebar() {
  const { t } = useTranslation();
  const search = useSearch({ from: "/database" });
  const go = useDatabaseNavigation();
  const sets = useSets();
  const archetypes = useDatabaseArchetypes();
  const set = <K extends keyof DatabaseSearch>(key: K, value: DatabaseSearch[K]) =>
    go((s) => ({ ...s, [key]: Array.isArray(value) && value.length === 0 ? undefined : value }));
  const monsters = hasMonsterFrame(search);
  const types = typesForFrames(search.frame);

  return (
    <FilterSidebar
      count={activeFilterCount(search, DATABASE_FILTER_KEYS)}
      onReset={() => go((s) => withoutFilters(s, DATABASE_FILTER_KEYS))}
      saved={
        <SavedFilters
          scope="DATABASE"
          search={search}
          parse={parseDatabaseSearch}
          onApply={(state) => go(() => state)}
        />
      }
    >
      <FilterGroup title={t("filters.set")} count={search.set ? 1 : 0}>
        <Combobox
          label={t("filters.set")}
          placeholder={t("filters.allSets")}
          empty={t("form.noSuggestion")}
          value={search.set ? [search.set] : []}
          onChange={(value) =>
            // Rarity and possession only mean something within a set: they go with it.
            go((s) => ({
              ...s,
              set: value[0],
              ...(value[0] ? {} : { rarity: undefined, ownership: undefined }),
            }))
          }
          options={(sets.data ?? []).map((s) => ({
            value: s.code,
            label: `${s.code} · ${s.name}`,
            hint: s.releaseDate?.slice(0, 4),
          }))}
        />
      </FilterGroup>
      {search.set && (
        <>
          <FilterGroup
            title={t("filters.ownership")}
            count={search.ownership && search.ownership !== "any" ? 1 : 0}
          >
            <SegmentedGroup<"any" | "owned" | "missing">
              label={t("filters.ownership")}
              value={search.ownership ?? "any"}
              onValueChange={(ownership) => set("ownership", ownership === "any" ? undefined : ownership)}
              className="w-full"
              options={[
                { value: "any", label: t("filters.ownershipAny") },
                { value: "owned", label: t("filters.ownershipOwned") },
                { value: "missing", label: t("filters.ownershipMissing") },
              ]}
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
        </>
      )}
      <FilterGroup title={t("filters.banlist")} count={search.limit?.length ?? 0}>
        <PillGroup<string>
          label={t("filters.banlist")}
          value={(search.limit ?? []).map(String)}
          onValueChange={(value) => set("limit", value.map(Number))}
          options={["0", "1", "2"].map((l) => ({
            value: l,
            label: (
              <>
                <span
                  aria-hidden
                  className="inline-flex size-4 items-center justify-center rounded-full border border-current text-overline"
                >
                  {l}
                </span>
                {t(`limits.${l}`)}
              </>
            ),
          }))}
        />
      </FilterGroup>
      <FilterGroup title={t("filters.frame")} count={search.frame?.length ?? 0}>
        <PillGroup<Frame>
          label={t("filters.frame")}
          value={(search.frame ?? []) as Frame[]}
          onValueChange={(value) => set("frame", value)}
          options={FRAMES.map((f) => ({
            value: f,
            label: (
              <>
                <span aria-hidden className={cn("size-2 rounded-full", FRAME_COLOR[f])} />
                {t(`frames.${f}`)}
              </>
            ),
          }))}
        />
      </FilterGroup>
      {types.length > 0 && (
        <FilterGroup title={t("filters.type")} count={search.type?.length ?? 0}>
          <Combobox
            multiple
            label={t("filters.type")}
            placeholder={t("filters.allTypes")}
            empty={t("form.noSuggestion")}
            value={search.type ?? []}
            onChange={(value) => set("type", value)}
            options={types.map((type) => ({ value: type, label: t(`types.${type}`) }))}
          />
        </FilterGroup>
      )}
      {monsters && (
        <section className="my-3 flex flex-col rounded-md border border-border bg-surface-sunken px-3">
          <FilterGroup title={t("filters.attribute")} count={search.attribute?.length ?? 0}>
            <PillGroup<Attribute>
              label={t("filters.attribute")}
              value={(search.attribute ?? []) as Attribute[]}
              onValueChange={(value) => set("attribute", value)}
              options={ATTRIBUTES.map((a) => ({
                value: a,
                label: (
                  <>
                    <img src={ATTRIBUTE_ICON[a]} alt="" className="size-4" />
                    {t(`attributes.${a}`)}
                  </>
                ),
              }))}
            />
          </FilterGroup>
          <FilterGroup title={t("filters.ability")} count={search.subtype?.length ?? 0}>
            <PillGroup<string>
              label={t("filters.ability")}
              value={search.subtype ?? []}
              onValueChange={(value) => set("subtype", value)}
              options={SUBTYPES.map((s) => ({ value: s, label: t(`subtypes.${s}`) }))}
            />
          </FilterGroup>
          <FilterGroup
            title={t("filters.stats")}
            count={
              [
                search.minLevel,
                search.maxLevel,
                search.minAtk,
                search.maxAtk,
                search.minDef,
                search.maxDef,
              ].filter((v) => v != null).length
            }
          >
            <div className="flex flex-col gap-3 pb-1">
              <RangeField
                label={t("filters.level")}
                min={search.minLevel ?? null}
                max={search.maxLevel ?? null}
                onChange={(min, max) =>
                  go((s) => ({ ...s, minLevel: min ?? undefined, maxLevel: max ?? undefined }))
                }
              />
              <RangeField
                label={t("filters.atk")}
                min={search.minAtk ?? null}
                max={search.maxAtk ?? null}
                onChange={(min, max) =>
                  go((s) => ({ ...s, minAtk: min ?? undefined, maxAtk: max ?? undefined }))
                }
              />
              <RangeField
                label={t("filters.def")}
                min={search.minDef ?? null}
                max={search.maxDef ?? null}
                onChange={(min, max) =>
                  go((s) => ({ ...s, minDef: min ?? undefined, maxDef: max ?? undefined }))
                }
              />
            </div>
          </FilterGroup>
        </section>
      )}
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
    </FilterSidebar>
  );
}
