import assert from "node:assert/strict";
import { test } from "node:test";
import { refreshKnowledgeText } from "./llms-files.mjs";

const current = `# Hindi PDF Editor

> Intro.

## Public entries

- Homepage: https://hindipdfeditor.com/
- PDF to JPG (hand-written note): https://hindipdfeditor.com/tools/pdf-to-jpg/

## Guides

- Old guide: https://hindipdfeditor.com/articles/old/

## Capabilities and limits

Hand-written capability text.

Privacy: https://hindipdfeditor.com/privacy/
`;

const routes = [
  { title: "PDF to JPG", path: "/tools/pdf-to-jpg/" },
  { title: "New Tool", path: "/tools/new-tool/" },
];
const articles = [{ title: "Fresh guide", slug: "fresh" }];

test("keeps hand-written text and replaces only the guide list", () => {
  const out = refreshKnowledgeText(current, routes, articles);
  assert.match(out, /Hand-written capability text\./);
  assert.match(out, /PDF to JPG \(hand-written note\)/);
  assert.match(out, /- Fresh guide: https:\/\/hindipdfeditor.com\/articles\/fresh\//);
  assert.doesNotMatch(out, /Old guide/);
  assert.match(out, /Privacy: https:\/\/hindipdfeditor.com\/privacy\//);
});

test("adds a public entry for a route that is missing, once", () => {
  const out = refreshKnowledgeText(current, routes, articles);
  assert.match(out, /- New Tool: https:\/\/hindipdfeditor.com\/tools\/new-tool\/\n\n## Guides/);
  assert.equal(out.match(/pdf-to-jpg/g).length, 1);
  assert.equal(refreshKnowledgeText(out, routes, articles), out);
});

test("fails loudly when a section it needs is missing", () => {
  assert.throws(() => refreshKnowledgeText("# Title\n", routes, articles), /## Guides/);
});
