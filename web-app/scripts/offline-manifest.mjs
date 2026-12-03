// Offline list for the installed app (web ADR 0026). Built from dist/ at publish time and
// written into dist/sw.js, so the service worker knows every file it may keep and the content
// hash ("revision") of each: an unchanged file is not downloaded again after a deploy.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

/** Folders whose files the installed app may keep. */
const KEPT_FOLDERS = ["edit", "assets"];
/** Kept only once used: the device needs one of the two Tesseract cores, not both. */
const ON_USE_ONLY = [/^\/edit\/ocr\/core\//];
/** Served as a redirect to a tool page (retired editor URL), so never kept. */
const REDIRECTED = new Set(["/edit/index.html"]);
/** Pages and files kept on first launch, besides the editor folder. */
const SHELL_FILES = ["/manifest.webmanifest", "/assets/app-icon-192.png", "/assets/app-icon-512.png"];

function walk(directory) {
  return readdirSync(directory).flatMap((name) => {
    const full = path.join(directory, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const revisionOf = (file) => createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 12);

/** Same-origin /assets/ and /edit/ references in an HTML page or a style sheet. */
export function referencedFiles(text) {
  const found = new Set();
  for (const match of text.matchAll(/(?:src|href)=["'](\/(?:assets|edit)\/[^"'?#]+)/g)) found.add(match[1]);
  for (const match of text.matchAll(/url\(\s*["']?(\/(?:assets|edit)\/[^"')?#]+)/g)) found.add(match[1]);
  return [...found];
}

/**
 * The installed app's offline list.
 * @param {string} distDir the built site folder
 * @param {{ path: string }[]} routes tool routes from tool-routes.json
 * @returns {{ revisions: Record<string, string>, precache: string[] }} every file the app may
 *   keep with its revision, and the ones it downloads on first launch
 */
export function buildOfflineManifest(distDir, routes) {
  const revisions = {};
  const pages = ["/", "/hi/", "/share/", ...routes.map((route) => route.path)];
  for (const url of pages) {
    const file = path.join(distDir, url, "index.html");
    if (!existsSync(file)) throw new Error(`offline-manifest: missing page ${url}`);
    revisions[url] = revisionOf(file);
  }
  for (const folder of KEPT_FOLDERS) {
    for (const file of walk(path.join(distDir, folder))) {
      const url = "/" + path.relative(distDir, file).split(path.sep).join("/");
      if (!REDIRECTED.has(url)) revisions[url] = revisionOf(file);
    }
  }
  revisions["/manifest.webmanifest"] = revisionOf(path.join(distDir, "manifest.webmanifest"));

  const precache = new Set([...pages, ...SHELL_FILES]);
  for (const url of Object.keys(revisions)) {
    if (url.startsWith("/edit/") && !ON_USE_ONLY.some((pattern) => pattern.test(url))) precache.add(url);
  }
  // Files the pages and their style sheets load from /assets/ (logo, site CSS, fonts).
  const queue = pages.map((url) => path.join(distDir, url, "index.html"));
  for (let i = 0; i < queue.length; i++) {
    for (const url of referencedFiles(readFileSync(queue[i], "utf8"))) {
      if (!revisions[url]) continue;
      precache.add(url);
      const file = path.join(distDir, url);
      if (url.endsWith(".css") && !queue.includes(file)) queue.push(file);
    }
  }
  for (const url of precache) {
    if (!revisions[url]) throw new Error(`offline-manifest: ${url} is not in the build`);
  }
  return { revisions, precache: [...precache].sort() };
}

/** dist/sw.js with the offline list in place of its placeholder line. */
export function withOfflineManifest(swSource, manifest) {
  const marker = "const OFFLINE = null; // Filled in at publish time.";
  if (!swSource.includes(marker)) throw new Error("offline-manifest: sw.js has no OFFLINE placeholder");
  const version = createHash("sha256").update(JSON.stringify(manifest)).digest("hex").slice(0, 12);
  return swSource.replace(marker, `const OFFLINE = ${JSON.stringify({ version, ...manifest })};`);
}
