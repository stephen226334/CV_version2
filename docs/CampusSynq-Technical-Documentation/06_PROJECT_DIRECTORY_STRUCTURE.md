# Campus Synq — Project Directory Structure
## 06_PROJECT_DIRECTORY_STRUCTURE.md

---

### 1. Workspace Tree Overview

The Campus Synq codebase is organized as a unified monorepo-style workspace rooted at `C:\CS Version 2`. It contains independent sub-packages for the backend and frontend, an automated test suite, specification documents, agentic engineering files, and comprehensive documentation.

```
C:\CS Version 2
├── .agent/                         # GSD agent automation workflows
│   └── workflows/                  # Reusable task execution commands
├── .agents/                        # Specialized AI subagent roles and skills
│   ├── agents/                     # GSD agent personas (planner, executor, etc.)
│   └── skills/                     # 12 engineering skills (codebase-mapper, etc.)
├── .gemini/                        # Gemini configuration and Antigravity integration
├── .gsd/                           # Get Shit Done (GSD) project specification & state
│   ├── ARCHITECTURE.md             # High-level system architecture spec
│   ├── ROADMAP.md                  # Milestone & phase delivery schedule
│   ├── SPEC.md                     # Technical requirements specification
│   ├── STACK.md                    # Core technical stack constraints
│   ├── STATE.md                    # Real-time project execution memory
│   ├── examples/                   # Multi-wave workflow references
│   └── templates/                  # Task, phase, and summary templates
├── adapters/                       # LLM-specific adapter instructions (Claude, Gemini, GPT)
├── backend/                        # Express.js REST API & Persistence Tier
│   ├── package.json                # Backend dependency manifest
│   ├── src/
│   │   ├── app.js                  # Express application setup, security, & routing
│   │   ├── server.js               # HTTP listener & process startup
│   │   ├── config/                 # Database connection & environment configuration
│   │   ├── controllers/            # 16 REST API route controllers
│   │   ├── middleware/             # Security, auth, error handling, correlation
│   │   ├── models/                 # 15 Mongoose MongoDB schemas
│   │   ├── routes/                 # REST endpoint routing definitions
│   │   ├── scripts/                # Data migration and seed utilities
│   │   ├── services/               # CSP engine, Excel processor, live status, PDF
│   │   ├── utils/                  # JWT, response formatters, seed data, timetable sort
│   │   └── validators/             # Express-validator schema rules
│   └── tests/                      # 30 automated test suites (node --test)
├── docs/                           # System reports and technical documentation
│   ├── CampusSynq-Technical-Documentation/ # Comprehensive 20-file documentation suite
│   ├── screenshots/                # Application UI verification captures
│   └── *.md                        # Historical stage delivery reports
├── frontend/                       # React 18 / Vite 6 SPA Client Tier
│   ├── package.json                # Frontend dependency manifest
│   ├── vite.config.js              # Vite bundler configuration
│   ├── index.html                  # HTML5 entry point
│   └── src/
│       ├── App.jsx                 # Master React component & route switchboard
│       ├── main.jsx                # React DOM mounting
│       ├── index.css               # Global theme and reset styles
│       ├── api/                    # HTTP client, Dean API, Faculty API, error handlers
│       ├── components/             # Reusable UI widgets (cards, modals, layouts)
│       ├── context/                # React Contexts (Auth, Theme, Toast)
│       ├── hooks/                  # Custom hooks (useRealtimeEvents)
│       ├── pages/                  # 30+ routed UI views (Admin, Dean, Faculty)
│       ├── styles/                 # Role-specific CSS sheets (dean.css, faculty.css)
│       └── utils/                  # Academic formatters and timetable sorting
├── 1 DRAFT WORKLOAD.xlsx           # Official institutional PG workload preset workbook
├── .env.example                    # Safe template for environment variables
├── package.json                    # Workspace root manifest (concurrent scripts)
├── run.bat                         # Windows batch launcher
├── run.js                          # Unified master Node.js dual-server runner
├── run.ps1                         # PowerShell runner script
├── STAGE_3_RELEASE_REPORT.md       # Stage 3 delivery verification report
└── VERSION                         # Semantic version indicator (1.6.0)
```

---

### 2. Root Directory Files

| File / Folder | Purpose and Functional Responsibility |
|---|---|
| **`package.json`** | Root NPM manifest configuring unified commands: `npm start`, `npm run dev`, `npm test`, `npm run build`. Contains `playwright-core` for headless UI audits. |
| **`run.js`** | Unified dual-process runner that checks MongoDB socket connectivity on port 27017, spawns Express on port 5000 and Vite on port 5173, multiplexes logs with ANSI colors, and launches the default browser. |
| **`run.bat` / `run.ps1`** | Convenient Windows shell shortcuts to trigger `node run.js`. |
| **`.env.example`** | Safe environment template specifying `PORT`, `MONGODB_URI`, `JWT_SECRET`, `CLIENT_URL`, and SMTP options with placeholder values. |
| **`1 DRAFT WORKLOAD.xlsx`** | Institutional Excel preset for the Department of Computer Science (PG) representing the real-world workload for EVEN SEM 2025-26. |
| **`VERSION`** | Specifies the current milestone release version (`1.6.0`). |
| **`PROJECT_RULES.md`** | Canonical engineering instructions establishing context hygiene, plan-first development, and empirical proof requirements. |

---

### 3. Backend Architecture (`backend/`)

#### A. Configuration & Entry Points (`backend/src/`)
- **`server.js`**: Initializes the database connection and binds Express to the designated port (default: 5000). Handles `SIGINT` and `SIGTERM` for graceful shutdown.
- **`app.js`**: Configures Express middleware, security headers, NoSQL injection sanitizers, CORS policies, logging, health check (`/api/v1/health`), and mounts `/api/v1` routes.
- **`config/db.js`**: Manages the Mongoose connection lifecycle, handles reconnect attempts, and logs MongoDB lifecycle events.
- **`config/env.js`**: Validates required environment variables and sets defaults for port, origins, and JWT expiry.

#### B. Controllers (`backend/src/controllers/`)
- **`authController.js`**: Handles admin and faculty login, user registration (`signup`), current session profile (`/me`), and logout.
- **`excelTimetableController.js`**: Ingests Excel workbooks, previews extracted rows, triggers CSP generation, handles slot editing, and publishes schedules.
- **`timetableGeneratorController.js`**: Core controller for configuring generation sessions, running multi-class solvers, validating drafts, and saving schedules.
- **`facultyPortalController.js`**: Powers the Faculty Dashboard, daily/weekly class views, substitute teacher availability, and PDFKit export.
- **`deanController.js`**: Powers the Dean Oversight Dashboard, live active lecture status, free room discovery, quick search, and substitution assignments.
- **`adminDashboardController.js`**: Aggregates statistical metrics for the Admin Dashboard (total classes, faculty count, venue utilization).
- **Master Data Controllers**: Individual CRUD controllers for `semesterController.js`, `classSectionController.js`, `subjectController.js`, `classroomController.js`, `labController.js`, `auditoriumController.js`, `facultyController.js`, `periodController.js`, and `classTimingConfigController.js`.

#### C. Domain Services (`backend/src/services/`)
- **`timetableGeneratorService.js`**: The flagship scheduling algorithm module. Implements CSP recursive backtracking, MRV, LCV candidate scoring, period continuity checks, look-ahead verification, and conflict detection.
- **`excelTimetableParser.js`**: Reads uploaded buffer using SheetJS, identifies header rows, tolerates `#NAME?` formula errors, and extracts raw course requirements.
- **`excelTimetableService.js`**: Harmonizes parsed Excel rows with MongoDB catalogs, handles ambiguous matches, generates multi-class schedules, and executes scoped publishing.
- **`liveAcademicStatusService.js`**: Evaluates the live institutional state based on current day and time to determine active lectures, occupied rooms, and busy faculty.
- **`emailService.js`**: Sends system-generated account credentials and notifications using Nodemailer.

#### D. Database Models (`backend/src/models/`)
Contains 15 Mongoose schemas defining all collections: `Admin`, `Auditorium`, `Classroom`, `ClassSection`, `ClassTimingConfig`, `ExcelTimetableJob`, `Faculty`, `FacultyAssignment`, `Lab`, `Period`, `Semester`, `Subject`, `Substitution`, `TimetableEntry`, and `TimetableGenerationSession`.

#### E. Middleware & Utilities
- **`middleware/authMiddleware.js`**: Validates JWT Bearer tokens and loads the user entity.
- **`middleware/roleMiddleware.js`**: Enforces Role-Based Access Control (RBAC).
- **`middleware/securityMiddleware.js`**: Strips malicious NoSQL operator injections and sets protective HTTP headers.
- **`middleware/requestCorrelation.js`**: Attaches an `X-Request-Id` to every request for trace observability.
- **`utils/jwt.js`**: Signs and verifies JSON Web Tokens.
- **`utils/eventEmitter.js`**: In-memory pub/sub event bus powering Server-Sent Events (SSE).

---

### 4. Frontend Architecture (`frontend/`)

#### A. Entry & Layouts
- **`src/main.jsx`**: Bootstraps the React virtual DOM tree.
- **`src/App.jsx`**: Master routing switchboard managing public auth routes and role-protected routes (`/admin/*`, `/dean/*`, `/faculty/*`).
- **`src/components/layout/AdminLayout.jsx`**: Admin dashboard layout with purple sidebar navigation and header.
- **`src/components/layout/DeanLayout.jsx`**: Dean oversight layout with real-time status indicators and quick-search bar.
- **`src/components/layout/FacultyLayout.jsx`**: Streamlined faculty layout optimized for personal schedules and timetable printing.

#### B. Key Pages (`frontend/src/pages/`)
- **`timetable/GenerateTimetablePage.jsx`**: The primary Excel-driven timetable workstation. Features drag-and-drop file upload, worksheet selection, catalog matching preview, CSP generation trigger, multi-card class preview, slot editor modal, and publish workflow.
- **`faculty/FacultyWeeklyPage.jsx` & `FacultyTimetablePage.jsx`**: Interactive weekly schedule matrix for faculty with one-click native browser printing and "Download PDF" button.
- **`dean/DeanDashboardPage.jsx` & `DeanCurrentStatusPage.jsx`**: Real-time intelligence dashboard displaying live active lectures, venue status, and quick search.
- **`academic/ConfigureClassSubjectsPage.jsx`**: Class timing and subject credit configuration interface.

#### C. API & Context Tier
- **`src/api/client.js`**: Centralized HTTP client handling token injection, base URLs, and standardized error extraction.
- **`src/context/AuthContext.jsx`**: Authentication state provider storing user identity, roles, and token lifecycle methods.
- **`src/context/ToastContext.jsx`**: Toast alert dispatch engine.

---

### 5. Automated Test Suites (`backend/tests/`)

The `backend/tests/` directory contains 30 automated test files executed with Node's native test runner (`node --test`):
- **`advanced_timetable_constraints.test.js`**: Validates the 4-session daily workload target, subject repetition caps, continuous lab periods, pattern detection, and authenticated PDF export.
- **`official_workload_preset_full.test.js`**: End-to-end verification of `1 DRAFT WORKLOAD.xlsx`, formula resolution, catalog matching, 12-section conflict-free schedule generation, and scoped publishing.
- **`excel_timetable_generator.test.js`**: Master test suite for Excel parsing, ambiguous mapping resolution, slot editing, conflict detection, and Dean portal integration.
- **`dean_portal.test.js` & `faculty_portal.test.js`**: RBAC, security boundaries, and live status endpoints.

