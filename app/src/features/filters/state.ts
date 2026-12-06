/** How a saved filter's state is written and read back. */

/** Object keys sorted at every depth, so two equal states serialise identically. */
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value !== null && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
        )
      : value;

/**
 * The filter state a saved filter stores: everything but the page. (An array replacer in
 * `JSON.stringify` would filter nested keys too: it once saved sort keys as `{}`.)
 */
export const stateOf = (search: Record<string, unknown>) => {
  const rest = { ...search };
  delete rest.page;
  return JSON.stringify(canonical(rest));
};

/** A stored state, or nothing when it is not a JSON object. */
export const readState = (state: string): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(state);
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};
