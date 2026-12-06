export type SortKey<F extends string> = { field: F; direction: "asc" | "desc" };

/** Clicking a column header: it becomes the first key (or flips); with Shift it is appended. */
export function sortByColumn<F extends string>(
  current: SortKey<F>[],
  field: F,
  append: boolean,
): SortKey<F>[] {
  const existing = current.find((k) => k.field === field);
  const flipped: SortKey<F> = { field, direction: existing?.direction === "asc" ? "desc" : "asc" };
  if (append)
    return existing
      ? current.map((k) => (k.field === field ? flipped : k))
      : [...current, { field, direction: "asc" }];
  return [existing ? flipped : { field, direction: "asc" }];
}
