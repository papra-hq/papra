---
'@papra/app': patch
---

Empty files (0 bytes) in ingestion folders are left untouched and imported once they contain data. This fixes scans from devices that create an empty file before taking a lot of time before writing the document.
