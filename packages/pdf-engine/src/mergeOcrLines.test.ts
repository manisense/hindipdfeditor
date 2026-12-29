import { describe, expect, it } from "vitest";

import { isEnglishPage, isSureHindiWord, isUnreadableOcrLine, mergeOcrLines, mergeWordReadings } from "./mergeOcrLines";

const box = { x: 100, y: 100, width: 400, height: 20 };

it("prefers a confident English reading over Hindi OCR's invented Devanagari", () => {
  const merged = mergeOcrLines(
    [{ ...box, text: "#लताञ्नाल्तूडूर फिनां फिड", confidence: 31 }],
    [{ ...box, text: "I acknowledge that this saved question paper", confidence: 91 }],
  );
  expect(merged.map((l) => l.text)).toEqual(["I acknowledge that this saved question paper"]);
});

it("keeps a real Hindi line over the English model's garbage", () => {
  const merged = mergeOcrLines(
    [{ ...box, text: "कर्मचारी संवर्ग में नियमित", confidence: 93 }],
    [{ ...box, text: "eer Wa FA Ufa", confidence: 22 }],
  );
  expect(merged.map((l) => l.text)).toEqual(["कर्मचारी संवर्ग में नियमित"]);
});

it("keeps a doubtful Hindi line over English gibberish that is barely more confident", () => {
  // A scanned "पत्रांक: … दिनांक: …" line: Hindi OCR reports 0, English reads Hindi as letters at 4.
  const merged = mergeOcrLines(
    [{ ...box, text: "पत्रांक: वि.प्र.स./२०२६/४७ दिनांक: 2/7/2026", confidence: 0 }],
    [{ ...box, text: "Hi: fa.9.3. 2028/80 feria: 12/11/2026", confidence: 4 }],
  );
  expect(merged.map((l) => l.text)).toEqual(["पत्रांक: वि.प्र.स./२०२६/४७ दिनांक: 2/7/2026"]);
});

it("keeps a mixed Hindi and English line when English is sure of its English words only", () => {
  const merged = mergeOcrLines(
    [{ ...box, text: "नमूना दस्तावेज़ - केवल परीक्षण के लिए / Sample document", confidence: 55 }],
    [{ ...box, text: "gn zener for eer fe Sample document", confidence: 66, sureWordShare: 0.3 }],
  );
  expect(merged.map((l) => l.text)).toEqual(["नमूना दस्तावेज़ - केवल परीक्षण के लिए / Sample document"]);
});

it("keeps the Devanagari line when engines report no confidence", () => {
  const merged = mergeOcrLines([{ ...box, text: "विभाग/ Department" }], [{ ...box, text: "Department" }]);
  expect(merged.map((l) => l.text)).toEqual(["विभाग/ Department"]);
});

it('uses confident English readings for English words inside a Hindi line', () => {
  const w = (text: string, x: number, confidence: number) => ({ text, x, y: 10, width: 40, height: 12, confidence });
  const hindi = [w('कर्मचारी', 0, 91), w('का', 45, 93), w('नाम:', 70, 90), w('सीमा', 120, 35), w('शर्मा', 170, 30)];
  const latin = [w('Ae', 0, 20), w('Seema', 121, 92), w('Sharma', 171, 94)];
  expect(mergeWordReadings(hindi, latin)).toBe('कर्मचारी का नाम: Seema Sharma');
});

const word = (text: string, x: number, confidence: number) => ({ text, x, y: 100, width: 60, height: 20, confidence });

it("takes the English reading of numbers and dates the Hindi model mangles (scanned notice)", () => {
  const hindi = [word("नंबर", 0, 95), word("98765", 70, 91), word("43270", 140, 0), word("पर", 210, 96)];
  const latin = [word("eR", 0, 0), word("98765", 70, 94), word("43210", 140, 96), word("WR", 210, 70)];
  expect(mergeWordReadings(hindi, latin)).toBe("नंबर 98765 43210 पर");
});

it("keeps a Hindi word with Devanagari letters even when English gibberish is more confident", () => {
  // Scanned title: the Hindi model doubts "दस्तावेज़" (2); the English model reads it as "Taro" (36).
  const hindi = [word("दस्तावेज़", 0, 2), word("४५02:5/#00", 70, 2)];
  const latin = [word("Taro", 0, 36), word("WhatsApp", 70, 90)];
  expect(mergeWordReadings(hindi, latin)).toBe("दस्तावेज़ WhatsApp");
});

it("uses one English word once when two Hindi fragments cover it", () => {
  const hindi = [word("520[09(6", 0, 0), { ...word("00८08.", 40, 33), width: 30 }, word("णि", 120, 74)];
  const latin = [{ ...word("Sample", 0, 95), width: 70 }, word("document", 120, 95)];
  expect(mergeWordReadings(hindi, latin)).toBe("Sample document");
});

it("keeps a Hindi code with digits when English reads only its number (scanned HP order)", () => {
  const hindi = [word("संख्या:", 0, 90), { ...word("स्वास्थ्यं-सी-ए(3)6//2020", 70, 40), width: 200 }];
  const latin = [word("Gem:", 0, 10), { ...word("2020", 220, 92), width: 50 }];
  expect(mergeWordReadings(hindi, latin)).toBe("संख्या: स्वास्थ्यं-सी-ए(3)6//2020");
});

describe("isUnreadableOcrLine", () => {
  it("keeps a short piece of a row that reads as text as a whole, but not marks", () => {
    const piece = { text: "पटना, दिनांक", confidence: 48, sureWordShare: 0 };
    expect(isUnreadableOcrLine(piece)).toBe(true);
    expect(isUnreadableOcrLine({ ...piece, ofReadableRow: true })).toBe(false);
    expect(isUnreadableOcrLine({ ...piece, text: "1, 2,", ofReadableRow: true })).toBe(true);
  });

  it("drops lines read from photos and keeps real lines, even with a line confidence of 0", () => {
    // Readings from a recruitment notice's photo cover and a scanned school notice.
    const line = (text: string, confidence: number, sureWordShare?: number) => ({ text, confidence, sureWordShare });
    expect(isUnreadableOcrLine(line("(4: है का «४. =i) से सका र", 28, 0.125))).toBe(true);
    expect(isUnreadableOcrLine(line("pl 3 4 5 1 iar 5) = 2", 56, 0.4))).toBe(true);
    expect(isUnreadableOcrLine(line("ध्उ््े ड 3! रे”... अ्ट्टर", 5, 0.2))).toBe(true);
    expect(isUnreadableOcrLine(line("Ei Co LL BR", 26, 0))).toBe(true);
    expect(isUnreadableOcrLine(line("पत्रांक: वि.प्र.स./२०२६/४७ दिनांक: 12/11/2026", 0, 0.75))).toBe(false);
    expect(isUnreadableOcrLine(line("नमूता दस्तावेज़ - केवल परीक्षण के लिए / Sample document", 42, 0.57))).toBe(false);
    expect(isUnreadableOcrLine(line("(नमूता दस्तावेज़ - केवल परीक्षण के लिए / Sample document (डा only", 30, 0.3))).toBe(false);
    expect(isUnreadableOcrLine(line("DETAILED CENTRALISED EMPLOYMENT NOTIFICATION", 96, 1))).toBe(false);
    expect(isUnreadableOcrLine(line("Ea CC", 70, 0.2))).toBe(false);
    expect(isUnreadableOcrLine(line("कस", 10))).toBe(false);
  });
});

describe("isEnglishPage", () => {
  const english = Array.from({ length: 40 }, (_, i) => ({ ...word("Contractor", 100 + i * 70, 95) }));

  it("is true when the Hindi model only found junk in English print", () => {
    expect(isEnglishPage([word("चारो", 100, 40), word("ताप", 170, 90)], english)).toBe(true);
  });

  it("is false when sure Hindi words stand where English read nothing", () => {
    expect(isEnglishPage([{ ...word("कार्यालय", 100, 92), y: 400 }], english)).toBe(false);
  });

  it("is false for a page with few English words", () => {
    expect(isEnglishPage([], english.slice(0, 5))).toBe(false);
  });
});

it("knows a whole Hindi word read well from noise", () => {
  expect(isSureHindiWord({ text: "पटना,", confidence: 96 })).toBe(true);
  expect(isSureHindiWord({ text: "ताप", confidence: 90 })).toBe(false);
  expect(isSureHindiWord({ text: "दिनांक", confidence: 20 })).toBe(false);
  expect(isSureHindiWord({ text: "fies", confidence: 90 })).toBe(false);
});

it("does not let an item number read on its own replace the Hindi line after it", () => {
  const hindi = { x: 100, y: 100, width: 400, height: 20, text: "दन्त स्वास्थ्य सेवाएं, हिमाचल प्रदेश", confidence: 70 };
  const number = { x: 100, y: 98, width: 18, height: 24, text: "4.", confidence: 80 };
  expect(mergeOcrLines([hindi], [number]).map((line) => line.text)).toEqual([hindi.text]);
});
