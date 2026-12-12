// Downloads the public corpus into .cache/corpus/ and checks each file's SHA-256 against corpus.json.
//   node web-app/benchmark/fetch-corpus.mjs            # download missing files, verify all
//   node web-app/benchmark/fetch-corpus.mjs --pin      # print the hashes of downloaded files (first run only)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cacheDir, entryPath, loadCorpus, sha256File } from "./corpus.mjs";

const pin = process.argv.includes("--pin");
const publicFiles = new Map();
for (const entry of loadCorpus()) if (entry.set === "public") publicFiles.set(entry.id, entry);
mkdirSync(path.join(cacheDir, "corpus"), { recursive: true });

/**
 * Downloads `url` to `file`; true when the result is a PDF. Falls back to curl because some
 * government servers send incomplete certificate chains that Node's fetch rejects.
 */
async function download(url, file) {
  try {
    // Some government and bank servers answer 404 to requests without a browser User-Agent.
    const response = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(60000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; corpus-fetch)" },
    });
    if (response.ok) writeFileSync(file, new Uint8Array(await response.arrayBuffer()));
  } catch {
    try {
      execFileSync("curl", ["-sSfL", "--max-time", "90", "-o", file, url]);
    } catch {
      return false;
    }
  }
  if (!existsSync(file)) return false;
  // Dead links often answer 200 with an HTML error page.
  if (readFileSync(file).subarray(0, 5).toString("latin1") !== "%PDF-") {
    rmSync(file);
    return false;
  }
  return true;
}

let failed = 0;
for (const entry of publicFiles.values()) {
  const file = entryPath(entry);
  if (!existsSync(file) && !(await download(entry.url, file))) {
    console.log(`DEAD ${entry.id} ${entry.url}`);
    failed += 1;
    continue;
  }
  const actual = sha256File(file);
  if (pin) console.log(`${entry.id} ${actual}`);
  else if (actual !== entry.sha256) {
    console.log(`CHANGED ${entry.id}: expected ${entry.sha256}, got ${actual}`);
    failed += 1;
  } else console.log(`OK ${entry.id}`);
}
process.exitCode = failed > 0 && !pin ? 1 : 0;
