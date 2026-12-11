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
