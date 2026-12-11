# FMFI StudyOS

StudyOS is a local workspace for turning lecture PDFs into notes, practice exams and flashcards. It runs on your computer and stores your work in SQLite. No account or API key is required.

## Run locally

Install Python 3.12 and Node.js 24 with npm. Then run these commands in a macOS or Linux terminal.

```sh
git clone https://github.com/denus-marker/FMFI-StudyOS.git
cd FMFI-StudyOS
./scripts/setup.sh
./scripts/start.sh
```

Open [localhost](http://127.0.0.1:8765) if the browser does not open automatically. Stop the server with Ctrl+C. Run setup again after pulling updates.

## Study a lecture

1. Create a subject and import a PDF. Mark pages as studied or save Markdown notes.
2. Select a page range to generate questions or flashcards. Open a citation to check the original page.
3. Review missed questions and due cards. Track deadlines on the dashboard and review study time in Insights.

The reader, planner, manual cards and saved multiple-choice exams work offline. Choose English, Slovak, Ukrainian or Russian during setup or in Settings. You can set the study language separately. Some server messages remain in Russian.

## Optional AI

Install [Ollama](https://ollama.com), start the local server and download the models once.

```sh
ollama pull qwen3:4b
ollama pull embeddinggemma
```

Check the models in Settings. AI feedback is advisory. Verify answers against the linked pages and adjust open-answer scores when needed.

See the [guide](docs/guide.md) for storage, troubleshooting and tests. [MIT license](LICENSE).
