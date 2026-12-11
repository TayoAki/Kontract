# Kontract docs service

A small HTTP service that Kontract calls for work on documents:

- **PDF forms:** read a form's fields, fill them, or place text beside the printed labels of a form that has no fields.
- **OCR:** make scanned PDFs readable.
- **Packages:** combine PDFs, add page numbers and running headers, set the title.
- **Word:** convert a Word file to PDF, and read old Word (`.doc`), RTF and OpenDocument files as text.

It runs two open-source command-line tools, built from source at pinned commits:

- [PdfCraft](https://github.com/storytold/pdfcraft) by the ArtCraft team (MIT or Apache-2.0)
- [WordCraft](https://github.com/storytold/wordcraft) by the ArtCraft team (MIT or Apache-2.0)

OCR uses the ocrs text detection and recognition models by Robert Knight, trained on HierText and licensed [CC-BY-SA-4.0](https://creativecommons.org/licenses/by-sa/4.0/). The image downloads them at build time and checks their SHA-256.

Kontract works without this service. Forms are then listed but not filled, PDFs come from printing the page, and scans and old Word files are skipped. The ArtCraft names and logos are their trademarks; Kontract doesn't use them in its interface.

## API

Every call except `GET /health` needs `Authorization: Bearer <DOCS_SERVICE_KEY>`. Bodies are JSON, and files travel as base64.

| Call | Body | Returns |
|---|---|---|
| `GET /health` | none | `{ok, pdfcraft, wordcraft, ocr}` |
| `POST /pdf` | `{files: {name: base64}, steps: [{tool, args, out?}], outputs?: [name], timeout?}` | `{ok, report, files: {name: base64}, stderr}` |
| `POST /word` | `{file: {name, data}, op: "convert" \| "text", to?: "pdf", strict?}` | `{ok, file?, text?, strictFailed?, stderr}` |

`/pdf` runs the steps as one `pdfcraft-cli run --script` session in a fresh temporary folder (`--root`), so every file a step names must be one of the files sent, or one an earlier step wrote. Only a list of reading, filling, OCR and page-marking tools is allowed (`PDF_TOOLS` in `server.mjs`). Scripts, signing and printing are not.

Limits:
- **Request size:** 120 MB.
- **Files:** 16 per job.
- **Time:** 2 minutes per job, up to 5 when asked.
- **Concurrency:** 2 jobs at a time (`DOCS_MAX_JOBS`), with up to 16 waiting. A job gets 503 when the queue is full.

## Run it

```bash
docker build -t kontract-docs services/docs
```

```bash
docker run --rm -p 8080:8080 -e DOCS_SERVICE_KEY="$(openssl rand -hex 32)" kontract-docs
```

Without Docker, build the two tools with `cargo build --release` in each repository, put the OCR models in a `models` folder next to `pdfcraft-cli`, then run:

```bash
PDFCRAFT_CLI=/path/pdfcraft-cli WORDCRAFT_CLI=/path/wordcraft-cli DOCS_SERVICE_KEY=… node services/docs/server.mjs
```

On Railway it's its own service with **Root Directory** `services/docs`, built from this Dockerfile, with no public domain. Kontract reaches it at `http://<service>.railway.internal:8080` (`DOCS_SERVICE_URL`), and both services share `DOCS_SERVICE_KEY`. The server listens on `::`, because Railway's private network is IPv6.
