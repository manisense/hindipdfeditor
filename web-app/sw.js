// Hindi PDF Editor service worker (web ADRs 0020 and 0026). It does two things:
//
// 1. Receives files shared to the installed app (Android share sheet, Web Share Target) and
//    hands them to the /share/ page.
// 2. Lets the installed app work offline. The page asks for this only when it runs as an
//    installed app; a website visitor gets no offline copy. Requests always go to the network
//    first, so an online launch runs the current build; the kept copy is used only when the
//    network fails. Each kept file carries its content hash from the build, so after a deploy
//    only changed files are downloaded again and files the new build no longer has are dropped.
//
// The shared files are kept in IndexedDB under the names below until a tool opens them; keep
// them in step with editor/src/lib/sharedFiles.ts.
const DB_NAME = "hpe-shared-files";
const STORE = "shares";
const KEY = "latest";

// { version, revisions: { path: hash }, precache: [path] }, from scripts/offline-manifest.mjs.
const OFFLINE = null; // Filled in at publish time.
const OFFLINE_CACHE = "hpe-offline";
const REVISION_HEADER = "X-Offline-Revision";
const PARALLEL_DOWNLOADS = 4;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("message", (event) => {
  if (event.data?.type !== "keep-offline" || !OFFLINE) return;
  event.waitUntil(
    keepForOffline().then(
      (result) => event.source?.postMessage({ type: "offline-kept", ...result }),
      () => event.source?.postMessage({ type: "offline-kept", version: OFFLINE.version, failed: -1 }),
    ),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method === "POST" && url.pathname === "/share-target/") {
    event.respondWith(receiveShare(request));
    return;
  }
  if (!OFFLINE || request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.headers.has("Range")) return;
  if (!OFFLINE.revisions[url.pathname]) return;
  event.respondWith(networkFirst(event, request, url.pathname));
});

/** The network's answer, kept for offline use in the installed app; the kept copy if offline. */
async function networkFirst(event, request, path) {
  // Only the installed app has the cache (created by keepForOffline); never create it here.
  const installed = caches.has(OFFLINE_CACHE);
  try {
    const response = await fetch(request);
    if (keepable(response) && (await installed)) event.waitUntil(keep(path, response.clone()));
    return response;
  } catch (error) {
    const kept = await caches.match(path, { cacheName: OFFLINE_CACHE });
    if (kept) return kept;
    throw error;
  }
}

const keepable = (response) => response.ok && response.type === "basic" && !response.redirected;

async function keep(path, response) {
  const cache = await caches.open(OFFLINE_CACHE);
  await cache.put(path, await withRevision(response, OFFLINE.revisions[path]));
}

async function withRevision(response, revision) {
  const headers = new Headers(response.headers);
  headers.set(REVISION_HEADER, revision);
  return new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers });
}

let keeping = null;

/** Downloads the files the installed app needs offline that are missing or changed. */
function keepForOffline() {
  keeping ??= (async () => {
    const cache = await caches.open(OFFLINE_CACHE);
    const queue = [...OFFLINE.precache];
    let downloaded = 0;
    let failed = 0;
    const worker = async () => {
      for (let path = queue.shift(); path; path = queue.shift()) {
        const kept = await cache.match(path);
        if (kept?.headers.get(REVISION_HEADER) === OFFLINE.revisions[path]) continue;
        try {
          const response = await fetch(path, { cache: "no-cache" });
          if (!keepable(response)) throw new Error(`${path}: ${response.status}`);
          await cache.put(path, await withRevision(response, OFFLINE.revisions[path]));
          downloaded++;
        } catch {
          failed++;
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_DOWNLOADS }, worker));
    // Drop files the current build changed or no longer has (including ones kept on use).
    for (const request of await cache.keys()) {
      const path = new URL(request.url).pathname;
      const kept = await cache.match(request);
      if (kept?.headers.get(REVISION_HEADER) !== OFFLINE.revisions[path]) await cache.delete(request);
    }
    return { version: OFFLINE.version, files: OFFLINE.precache.length, downloaded, failed };
  })().finally(() => {
    keeping = null;
  });
  return keeping;
}

async function receiveShare(request) {
  try {
    const form = await request.formData();
    const files = form.getAll("file").filter((value) => value instanceof File && value.size > 0);
    await saveShare(files);
    return Response.redirect(`/share/?files=${files.length}`, 303);
  } catch {
    return Response.redirect("/share/?error=receive", 303);
  }
}

function saveShare(files) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({ savedAt: Date.now(), files }, KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}
