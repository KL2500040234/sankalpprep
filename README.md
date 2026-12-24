# SankalpPrep — Government Exam Intelligence & Preparation Platform

Complete full-stack web application + installable PWA built for Indian government exam aspirants (`UPSC`, `APPSC`, `TGPSC`, `SSC`, `IBPS/SBI`, `RBI`, `RRB`, `NDA/CDS`, `EPFO`, `CTET/NET`).

## Included Modules
- **Automatic Current Affairs Coverage Selector** (`0–6m`, `6–12m`, `12–24m` 3-level planner per target exam)
- **320-Category Master News Taxonomy (A–Q)** organized into 17 expandable parent groups
- **Current Affairs Reader** (Summary, Why in News, Prelims Fact Box + Exam Trap, Mains Analysis, Static Linkage, Linked PYQ, Separate Event/Published/Updated dates, Bookmarks, Personal Notes, Print-ready PDF Capsules/Magazines)
- **Government Jobs & Eligibility Centre** (Vacancies, Category-wise Age Relaxation Calculator, Admit Cards, Answer Keys, Results, Exam Calendar)
- **Multi-Exam Syllabus Overlap Analyzer & Tracker** (compare 2+ exams side-by-side)
- **Study Library, Static GK & Searchable Government Schemes**
- **Mock Test Simulator** (countdown timer, question palette, negative marking, wrong-option explanations, auto-saved **My Mistakes Notebook**)
- **PYQ Bank & SM-2 Spaced Repetition Flashcards**
- **AI Exam Tutor & Mains Answer-Writing Workbench** (word counter, autosave, rubric keyword evaluator)
- **Multilingual UI & Content** (`EN` | `हि` | `తె`), Dark/Light Mode, Font-Size controls, Global Search (`/`)
- **Admin Control Panel** (source health monitor, manual Sync Now, news processing pipeline queue, error reports, audit log)
- **Cloud-Synced Backend** (`backend/server.py` — FastAPI + SQLite, PostgreSQL-ready) + **PWA Offline Support** (`manifest.json`, `sw.js`)

## Run Locally
```bash
pip install -r backend/requirements.txt
uvicorn backend.server:app --host 0.0.0.0 --port 8000
```

## Deploy to the Cloud
- **Render.com**: Push this folder to GitHub → *New → Blueprint* (uses `render.yaml`).
- **Docker / Railway / Fly.io / Google Cloud Run**: Uses the included `Dockerfile` and `docker-compose.yml` with persistent storage at `/app/data`.
