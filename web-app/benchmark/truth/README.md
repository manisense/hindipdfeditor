# Ground truth for the Quality Index

One file per scored page, lines in reading order (columns top to bottom, left column first), checked
against a 200 dpi rendering (`pdftoppm -r 200`). Text is NFC. Words are kept exactly as printed,
misspellings included (`दिनॉक`, `प्रकिया`); `ॉ` is written as U+0949, not `ॅ` + `ा`. Seals, logos,
watermarks, signatures, stamps and handwritten fill-ins (numbers, dates) are left out; the printed text
around a blank stays. Small calendar grids (digits only) on poster pages are left out too.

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
| 02_up_revenue-p1.txt | image | Claude | 2026-12-12 | pending | scan |
| 03_uppsc_cal-p1.txt | image (draft mostly garbage) | Claude | 2026-12-12 | pending | scan with invisible English layer; ruled table |
| 05_mp_1-p1.txt | image | Claude | 2026-12-12 | pending | scan |
| 06_mp_2-p5.txt | image | Claude | 2026-12-12 | pending | hybrid; draft OCR'd numbers wrong |
| 08_mp_4-p1.txt | image | Claude | 2026-12-12 | pending | scan |
| 10_rj_jda2-p1.txt | image | Claude | 2026-12-12 | pending | scan |
| 12_br_survey-p1.txt | image | Claude | 2026-12-12 | pending | scan |
| 13_br_sec-p1.txt | image | Claude | 2026-12-12 | pending | scan |
| 14_bpsc_1-p1.txt | image | Claude | 2026-12-12 | pending | scan; English name table |
| 18_uk_holiday-p1.txt | image (draft lost the table) | Claude | 2026-12-12 | pending | scan; ruled table |
| 24_hp_health-p1.txt | image (draft lost a table cell) | Claude | 2026-12-12 | pending | scan |
| 25_dist_ghazipur-p1.txt | image | Claude | 2026-12-12 | pending | rotated scan; English table |
| 27_dist_darbhanga-p1.txt | image | Claude | 2026-12-12 | pending | scan; ruled table |
| 28_dist_gbnagar-p1.txt | image (draft lost almost everything) | Claude | 2026-12-12 | pending | photographed poster; calendar grids left out |
| 36_univ_bhu-p1.txt | image | Claude | 2026-12-12 | pending | scanned form, Hindi + English |
| 38_bank_sbi_agm-p1.txt | image | Claude | 2026-12-12 | pending | digital (InDesign, Mangal); replaces the dead 38_bank_sbi; text layer splits words (स्टे ट) |
