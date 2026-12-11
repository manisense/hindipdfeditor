// Pure aggregation and baseline comparison for the Quality Index.
const HIGHER_IS_BETTER = ["hindiRecall", "englishRecall", "numberRecall", "readingOrder"];
const LOWER_IS_BETTER = ["dictionaryMissRate"];

function measures(rows) {
  const mean = (field) => rows.reduce((sum, r) => sum + r[field], 0) / rows.length;
  return {
    pages: rows.length,
    hindiRecall: mean("hindiRecall"),
    englishRecall: mean("englishRecall"),
    numberRecall: mean("numberRecall"),
    readingOrder: mean("readingOrder"),
    dictionaryMissRate: mean("dictionaryMissRate"),
    // NaN when any row has no time (outputs collected by hand from other tools).
    secondsPerPage: mean("seconds"),
  };
}

/** Means per tool, overall and per category. */
export function summarize(rows) {
  const summary = {};
  for (const tool of new Set(rows.map((r) => r.tool))) {
    const mine = rows.filter((r) => r.tool === tool);
    const byCategory = {};
    for (const category of new Set(mine.map((r) => r.category))) {
      byCategory[category] = measures(mine.filter((r) => r.category === category));
    }
    summary[tool] = { overall: measures(mine), byCategory };
  }
  return summary;
}

const pct = (value) => `${(value * 100).toFixed(1)}%`;

/** Regressions of `current` against `baseline`, beyond `tolerance` (a fraction, 0.005 = half a point). */
export function compare(current, baseline, tolerance = 0.005) {
  const messages = [];
  for (const [tool, base] of Object.entries(baseline)) {
    const now = current[tool];
    if (!now) continue;
    const scopes = [
      ["overall", base.overall, now.overall],
      ...Object.entries(base.byCategory).map(([category, m]) => [category, m, now.byCategory[category]]),
    ];
    for (const [scope, before, after] of scopes) {
      if (!after) continue;
      for (const field of HIGHER_IS_BETTER) {
        if (after[field] < before[field] - tolerance) messages.push(`${tool} ${scope} ${field} ${pct(before[field])} → ${pct(after[field])}`);
      }
      for (const field of LOWER_IS_BETTER) {
        if (after[field] > before[field] + tolerance) messages.push(`${tool} ${scope} ${field} ${pct(before[field])} → ${pct(after[field])}`);
      }
    }
  }
  return messages;
}
