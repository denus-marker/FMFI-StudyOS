# StudyOS guide

## Storage

Data lives in `~/Library/Application Support/FMFI-StudyOS` by default. To change it, copy `.env.example` to `.env` and set `DATA_DIR` to an absolute path outside the repository. Keep lecture files, private notes and backups out of Git.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| Port in use | Set `APP_PORT` in `.env` and restart. |
| AI unavailable | Start Ollama and run `ollama list`. Check the selected models in Settings. Reindex PDFs after changing the embedding model. |
| PDF import fails | Open the file locally, remove password protection and check the 100 MB and 1,000-page limits. |
| Scanned pages | Install Tesseract with the required language packs and reprocess the PDF. On macOS use `brew install tesseract tesseract-lang`. |
| Low disk space | Check free space on the data volume before importing PDFs, backing up or downloading models. |

## Development

React and TypeScript provide the interface. FastAPI serves the production build and the API under `/api/v1`. SQLite stores progress, notes and model output. A local worker processes PDFs and generation jobs. The API schema is available at `/api/v1/openapi.json`.

```sh
./scripts/dev.sh
(cd frontend && npx playwright install chromium)
./scripts/test.sh
```

Tests use temporary data and a simulated Ollama server. To exercise the real tutor with installed models, run `RUN_OLLAMA_INTEGRATION=1 .venv/bin/python -m pytest backend/tests/test_ollama_live.py`.

## Backups and exports

In Settings, download a ZIP containing the SQLite snapshot, saved settings, original PDFs and SHA-256 manifest. The archive is unencrypted. Keep a copy outside the data folder. Model weights, environment variables and earlier backups are excluded.

To restore, close other StudyOS tabs and wait for active jobs. Choose your own ZIP from the same schema version, verify the preview and confirm replacement. The 2 GiB limit applies to both the ZIP and its unpacked contents. Checksums detect corruption but do not authenticate the sender. A restore or reset first saves a recovery ZIP under `backups/`. Reset leaves those copies in place.

Separate exports are available for flashcards (CSV), notes (Markdown) and exams with answer keys (JSON).

## Review rules

New cards return in 1, 3, 7 or 14 days for Again, Hard, Good or Easy. Later reviews use 1 day, 1.2× (minimum 2), 2× (minimum 3) or 2.5× (minimum 7), rounded to the nearest day. Deadlines follow Bratislava local time.

Exams use 5, 10 or 15 questions. Choose up to 30 pages with extractable text. Long pages are shortened to fit the local model. Choice questions require the exact set of correct answers. Written responses use a rubric and can be rescored manually. The dashboard counts explicitly studied pages, submitted scores and recorded reviews.

Start the study timer from the menu and stop it before reloading or closing the app. Insights shows total recorded time, the last 30 sessions, answered questions and topics to revisit. A successful retry clears the previous mistake for that question.
