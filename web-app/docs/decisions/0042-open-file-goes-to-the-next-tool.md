# 0042 — The open file goes along to the next tool

Date: 30 December 2026

## Decision

Each tool is its own page, so choosing another tool loads a new page and the open file, held only in memory, was lost. The row of tools now hands it over through the path shared files already use (ADR 0020): the file is stored in IndexedDB, the next tool is opened with `?shared=1`, and its `DropZone` takes the file and deletes it.

- `ToolShell` takes `filesForNextTool`. Each tool returns its finished PDF while that is current, otherwise the opened files.
- `canTakeFiles` decides which tools get the file. Others open empty, as does the Unicode ↔ KrutiDev converter, which would convert and download a file at once.
- If the browser cannot store the file, the tool opens empty, as before.
- Edit PDF with unexported edits: the browser still asks before leaving, and the next tool gets the PDF without those edits. When Edit gets back the exact file its kept draft was made on (same name and bytes), it restores the draft; otherwise the automatic opening would hide the restore prompt.

## Rejected

- Switching tools without a page load, keeping the file in memory: each tool page has its own built HTML and metadata, and OCR workers and the loaded PDF would have to be torn down by hand.
- Exporting unexported edits by itself on a switch: exports can take long and may need the user's check.
- Handing the file over from "All tools" and the home page: the visitor may want to start afresh. The /share/ page could serve this later.
