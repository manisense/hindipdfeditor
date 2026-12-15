# 0030 — Edits use the PDF's own embedded font when it can draw them

Date: 15 December 2026. Status: accepted.

## Context

An edited line was drawn in a bundled look-alike of its typeface: Caladea for Cambria, Tinos for Times, Arimo for Arial, Carlito for Calibri. The widths match, but the letterforms and weight do not. On a Cambria letter the new words looked heavier and slightly different from the words around them, which is the first thing a reader notices.

Most PDFs embed the fonts they use, usually as a subset that holds only the glyphs the document needs. A subset often keeps cmap entries for characters it dropped, pointing at empty glyphs. Drawn as is, a typed letter outside the subset would come out blank.

## Decision

When a line of the PDF's text is replaced, the editor finds the font resource that drew most of the removed glyphs (the removal preview already walks them). If that resource is a TrueType program (a simple TrueType font, or Type0 over CIDFontType2, embedded as `FontFile2` or OpenType `FontFile3`), the program is read from the opened file and checked:

- Only characters whose glyph has an outline count, plus spaces. They become the face's `unicode-range`, so the browser draws everything else with the bundled family, letter by letter.
- The OS/2 `fsType` must allow editing: installable (0) or editable (bit 3). Restricted and "preview & print" fonts are refused and the bundled family is used.
- Devanagari is left out of the range. Subsets often drop the GSUB rules that conjuncts and matras need, and the bundled Noto and Hind fonts shape correctly.

The program is registered as a `FontFace` named `PdfOwn~<bundled family>~<hash of the program>`. The name carries its fallback, so the font stack, the weight list and the serif test all work from it, and a kept draft finds the same face when its PDF is reopened (the editor registers the fonts its restored edits name). The baseline stays where the bundled family put it, and the horizontal scale is recomputed so the original line keeps its width.

Export is unchanged: new words are rasterised (Plan A) with the same font stack as the editor, so they come out in the PDF's own font. The Plan B vector trial (ADR 0021) only embeds bundled fonts, so an edit in an own font stays on the Plan A path.

## Rejected

- Using the embedded font for every character it maps: letters missing from the subset would print blank.
- Writing the new words with the original font into the content stream: that is glyph injection for Latin text, and needs its own decision like ADR 0021.
- Using embedded Devanagari subsets for Hindi: too likely to be missing the shaping rules, with no error to show for it.
- Type1 and CFF programs (`FontFile`, `FontFile3` Type1C): browsers do not load bare Type1/CFF data as a `FontFace`; such lines keep the bundled family.

## Verification

Power Grid declaration (Cambria subset, 249 outlined glyphs, fsType 8): the edited line exports in Cambria, matching the neighbouring lines in weight. Typed letters the subset lacks (J, U, X, Z, z) come out in Caladea without a visible seam. A kept draft restores in Cambria. The Devanagari fixture uses Type3 fonts and is unchanged; its conjuncts, reph and matras shape as before.
