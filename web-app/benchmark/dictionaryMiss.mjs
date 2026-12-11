// Truth-free proxy for pages without hand-checked truth: the share of Hindi words not found in the
// editor's dictionary (web-app/editor/public/dict/hi-words.txt). Plain NFC lookup; the editor's
// HindiSpeller also folds nukta variants, so this rate can read slightly higher than the editor's.
import { readFileSync } from "node:fs";
import path from "node:path";
import { here } from "./corpus.mjs";
import { hindiWords } from "./score.mjs";

export function loadDictionary(file = path.join(here, "../editor/public/dict/hi-words.txt")) {
  return new Set(
    readFileSync(file, "utf8")
      .split(/\r?\n/u)
      .map((line) => line.trim().normalize("NFC"))
      .filter(Boolean),
  );
}

/** { words, missed, rate } over the Hindi words of `text`. */
export function dictionaryMiss(text, dictionary) {
  const words = hindiWords(text);
  const missed = words.filter((word) => !dictionary.has(word)).length;
  return { words: words.length, missed, rate: words.length > 0 ? missed / words.length : 0 };
}
