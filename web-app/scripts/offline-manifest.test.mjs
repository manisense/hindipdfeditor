import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { buildOfflineManifest, referencedFiles, withOfflineManifest } from "./offline-manifest.mjs";

function site(files) {
  const root = mkdtempSync(path.join(tmpdir(), "offline-"));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), body);
  }
  return root;
}

const page = '<link rel="stylesheet" href="/assets/site.css"><script src="/edit/assets/index-a1.js"></script>';
const files = {
  "index.html": page,
  "hi/index.html": page,
  "share/index.html": page,
  "tools/edit-hindi-pdf/index.html": page,
  "manifest.webmanifest": "{}",
  "assets/site.css": "@font-face{src:url(/assets/fonts/inter.woff2)}",
  "assets/fonts/inter.woff2": "font",
  "assets/app-icon-192.png": "png",
  "assets/app-icon-512.png": "png",
  "assets/play-store/shot.png": "big picture",
  "edit/index.html": page,
  "edit/assets/index-a1.js": "js",
  "edit/ocr/lang/hin.traineddata.gz": "hin",
  "edit/ocr/core/tesseract-core-lstm.wasm.js": "core",
};
const routes = [{ path: "/tools/edit-hindi-pdf/" }];

test("lists pages, the editor folder and what the pages load, but not files only some devices use", () => {
  const { revisions, precache } = buildOfflineManifest(site(files), routes);
  assert.deepEqual(precache, [
    "/",
    "/assets/app-icon-192.png",
    "/assets/app-icon-512.png",
    "/assets/fonts/inter.woff2",
    "/assets/site.css",
    "/edit/assets/index-a1.js",
    "/edit/ocr/lang/hin.traineddata.gz",
    "/hi/",
    "/manifest.webmanifest",
    "/share/",
    "/tools/edit-hindi-pdf/",
  ]);
  // Kept when used, with a revision, but not downloaded up front.
  assert.match(revisions["/edit/ocr/core/tesseract-core-lstm.wasm.js"], /^[0-9a-f]{12}$/);
  assert.ok(revisions["/assets/play-store/shot.png"]);
  // The retired editor URL redirects to a tool page, so it is never kept.
  assert.equal(revisions["/edit/index.html"], undefined);
});

test("a changed file gets a new revision and an unchanged one keeps its revision", () => {
  const before = buildOfflineManifest(site(files), routes).revisions;
  const after = buildOfflineManifest(site({ ...files, "edit/ocr/lang/hin.traineddata.gz": "hin v2" }), routes).revisions;
  assert.notEqual(after["/edit/ocr/lang/hin.traineddata.gz"], before["/edit/ocr/lang/hin.traineddata.gz"]);
  assert.equal(after["/edit/assets/index-a1.js"], before["/edit/assets/index-a1.js"]);
});

test("fails when a tool page is missing from the build", () => {
  assert.throws(() => buildOfflineManifest(site(files), [...routes, { path: "/tools/sign-pdf/" }]), /missing page \/tools\/sign-pdf\//);
});

test("finds same-origin files in HTML and CSS, ignoring other sites and query strings", () => {
  assert.deepEqual(
    referencedFiles('<img src="/assets/a.png?v=2"><link href="https://fonts.googleapis.com/x"> url("/edit/fonts/b.ttf")'),
    ["/assets/a.png", "/edit/fonts/b.ttf"],
  );
});

test("writes the list and a version into the service worker, and refuses a worker without the placeholder", () => {
  const manifest = { revisions: { "/": "abc" }, precache: ["/"] };
  const sw = withOfflineManifest("const OFFLINE = null; // Filled in at publish time.\nrest", manifest);
  const value = JSON.parse(sw.match(/const OFFLINE = (.*);/)[1]);
  assert.deepEqual(value.precache, ["/"]);
  assert.match(value.version, /^[0-9a-f]{12}$/);
  assert.throws(() => withOfflineManifest("no marker", manifest), /placeholder/);
});
