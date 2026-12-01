const SITE = "https://hindipdfeditor.com";

function section(text, heading) {
  const start = text.indexOf(`\n${heading}\n`);
  if (start < 0) throw new Error(`llms file has no "${heading}" section`);
  const bodyStart = start + heading.length + 2;
  const next = text.indexOf("\n## ", bodyStart);
  return { bodyStart, end: next < 0 ? text.length : next };
}

/**
 * Refresh an llms.txt-style file without losing hand-written text.
 * Only the "## Guides" list is regenerated; "## Public entries" gains a line
 * for any route whose URL it lacks. Every other line is kept as written.
 */
export function refreshKnowledgeText(text, routes, articles) {
  const guides = section(text, "## Guides");
  const guideList = articles
    .map((a) => `- ${a.title}: ${SITE}/articles/${a.slug}/`)
    .join("\n");
  let out =
    text.slice(0, guides.bodyStart) + `\n${guideList}\n` + text.slice(guides.end);

  const entries = section(out, "## Public entries");
  const body = out.slice(entries.bodyStart, entries.end).replace(/\n+$/, "");
  const missing = routes
    .filter((r) => !body.includes(`${SITE}${r.path}`))
    .map((r) => `- ${r.title}: ${SITE}${r.path}`);
  if (missing.length === 0) return out;
  return (
    out.slice(0, entries.bodyStart) +
    `${body}\n${missing.join("\n")}\n` +
    out.slice(entries.end)
  );
}
