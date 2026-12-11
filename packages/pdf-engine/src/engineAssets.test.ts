import { afterEach, expect, test } from "vitest";
import { ENGINE_ASSET_BASE_DEFAULT, engineAssetUrl, setEngineAssetBase } from "./engineAssets";

afterEach(() => setEngineAssetBase(ENGINE_ASSET_BASE_DEFAULT));

test("defaults to the website's /edit/ root", () => {
  expect(engineAssetUrl("fonts/NotoSansDevanagari-Variable.ttf")).toBe("/edit/fonts/NotoSansDevanagari-Variable.ttf");
});

test("a host can move the root, with or without a trailing slash", () => {
  setEngineAssetBase("file:///android_asset/engine");
  expect(engineAssetUrl("dict/hi-words.txt")).toBe("file:///android_asset/engine/dict/hi-words.txt");
  setEngineAssetBase("https://cdn.example/e/");
  expect(engineAssetUrl("/ocr/lang/hin.traineddata.gz")).toBe("https://cdn.example/e/ocr/lang/hin.traineddata.gz");
});
