/**
 * The Database's exact-name search (`search_database`): the whole query in quotes, a quote in the
 * name doubled, as the core reads it (`"""Infernoble Arms - Durendal"""`).
 */
export function exactNameQuery(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

/** The name an exact-name query searches; `null` when the query is something else. */
export function parseExactName(q: string): string | null {
  if (q.length < 3 || !q.startsWith('"') || !q.endsWith('"')) return null;
  const inner = q.slice(1, -1);
  return inner.replaceAll('""', "").includes('"') ? null : inner.replaceAll('""', '"');
}
