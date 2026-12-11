# Ground truth for the Quality Index

One file per scored page, lines in reading order (columns top to bottom, left column first), checked
against a 200 dpi rendering (`pdftoppm -r 200`). Text is NFC. Words are kept exactly as printed,
misspellings included (`दिनॉक`, `प्रकिया`); `ॉ` is written as U+0949, not `ॅ` + `ा`. Seals, logos,
watermarks and signatures are left out.

Each file needs a second reader: 20 random words checked against the image, at most 1 wrong.
Until that check is recorded below, a file counts as first-pass truth.

| File | Drafted from | First pass | Date | Second check | Notes |
|---|---|---|---|---|---|
| 01_up_payscale-p1.txt | our PDF to Word | Claude | 2026-12-12 | pending | |
| 04_up_rti-p1.txt | our PDF to Word | Claude | 2026-12-12 | pending | KrutiDev |
| 15_bpsc_2-p1.txt | our PDF to Word | Claude | 2026-12-12 | pending | English answer key, no Hindi |
| 16_uk_ucc-p3.txt | our PDF to Word | Claude | 2026-12-12 | pending | KrutiDev |
| 23_hp_gazette-p3.txt | our PDF to Word | Claude | 2026-12-12 | pending | KrutiDev; the fourth sideways boundary word (पश्चिम column) is left out, unreadable at 200 dpi |
| 29_court_ahc-p1.txt | our PDF to Word | Claude | 2026-12-12 | pending | |
| 30_court_hcraj-p1.txt | image (draft missed whole lines) | Claude | 2026-12-12 | pending | |
| 32_court_sci-p1.txt | our PDF to Word | Claude | 2026-12-12 | pending | |
| 33_univ_du-p1.txt | our PDF to Word | Claude | 2026-12-12 | pending | KrutiDev |
| 37_bank_rbi-p1.txt | image (draft had wrong numbers) | Claude | 2026-12-12 | pending | |
