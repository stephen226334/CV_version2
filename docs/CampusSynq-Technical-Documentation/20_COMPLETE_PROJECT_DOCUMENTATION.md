# Campus Synq — Master Technical Reference
## 20_COMPLETE_PROJECT_DOCUMENTATION.md

---

### Master Table of Contents

1. [Executive Summary & System Purpose](#1-executive-summary--system-purpose)
2. [Project Objectives, Constraints & Scope Matrix](#2-project-objectives-constraints--scope-matrix)
3. [IDEs, AI Coding Agents & Toolchain](#3-ides-ai-coding-agents--toolchain)
4. [Technology Stack & Dependency Inventory](#4-technology-stack--dependency-inventory)
5. [System Architecture & Communication Flows](#5-system-architecture--communication-flows)
6. [Codebase Directory Structure](#6-codebase-directory-structure)
7. [Module-by-Module Functional Breakdown](#7-module-by-module-functional-breakdown)
8. [Role-Based Access Control (RBAC) Matrix](#8-role-based-access-control-rbac-matrix)
9. [Database Models, Schemas & Relationships](#9-database-models-schemas--relationships)
10. [REST API Specification Reference](#10-rest-api-specification-reference)
11. [Timetable Generation Engine Architecture](#11-timetable-generation-engine-architecture)
12. [Algorithms, CSP Solving & Heuristics](#12-algorithms-csp-solving--heuristics)
13. [Excel Import, Formula Recovery & Entity Matching](#13-excel-import-formula-recovery--entity-matching)
14. [Authentication, Authorization & Security Posture](#14-authentication-authorization--security-posture)
15. [Development Workflow & Operational Commands](#15-development-workflow--operational-commands)
16. [Installation, Configuration & Setup Guide](#16-installation-configuration--setup-guide)
17. [Testing, QA & Empirical Verification Evidence](#17-testing-qa--empirical-verification-evidence)
18. [Production Deployment, PM2, Nginx & Maintenance](#18-production-deployment-pm2-nginx--maintenance)
19. [Known Technical Limitations & Future Scope](#19-known-technical-limitations--future-scope)
20. [Cross-Reference Index to Specialized Documents](#20-cross-reference-index-to-specialized-documents)

---

### 1. Executive Summary & System Purpose

**Campus Synq** is an institutional academic administration, faculty coordination, and automated timetable generation platform engineered for higher education institutions. Designed specifically around the operational realities of collegiate Computer Science and Postgraduate (PG) departments, Campus Synq replaces fragile, manual spreadsheets with a unified, real-time, mathematically verified web application.

The core innovation of Campus Synq is its **Excel-Driven Constraint Satisfaction Problem (CSP) Timetable Engine**, capable of ingesting official departmental workload workbooks, resolving spreadsheet formula errors, matching course assignments against live database catalogs, and generating conflict-free multi-class schedules in seconds.

```mermaid
graph TD
    A[Department Administrator / Dean] -->|Uploads Official Workload Excel| B(Campus Synq Engine)
    B --> C{CSP Backtracking Solver & LCV}
    C -->|Zero Collisions Guaranteed| D[Multi-Class Conflict-Free Schedule]
    D --> E[Admin Management & Interactive Editor]
    D --> F[Dean / HOD Real-Time Live Status]
    D --> G[Faculty Portal & Print / Vector PDF Export]
    D --> H[Instant Substitution Reassignment]
```

---

### 2. Project Objectives, Constraints & Scope Matrix

#### Core Institutional Objectives
1. **Zero Scheduling Collisions**: Guarantee that no professor, classroom, laboratory, or class cohort is double-booked across the institution.
2. **Pedagogical Workload Balancing**: Distribute faculty workload evenly across working days, targeting 4 teaching sessions per faculty member per day (2 Morning / 2 Afternoon).
3. **Cognitive Fatigue Prevention**: Cap daily subject repetitions at $\le 2$ occurrences per class per day, while preventing identical subject sequences across consecutive days.
4. **Formula Error Resiliency**: Tolerate spreadsheet formula errors (such as Excel `#NAME?` calculation errors) without discarding academic records.
5. **Scoped Publishing Safety**: Enforce transactional isolation so publishing a schedule for one academic semester never mutates or drops unrelated historical or concurrent semesters.

#### Invariant Constraints Table
- **C-HARD-01**: Zero faculty double-booking.
- **C-HARD-02**: Zero classroom/laboratory double-booking.
- **C-HARD-03**: Zero class section double-booking.
- **C-HARD-04**: 2-period continuous laboratory session continuity (`findConsecutivePairs`).
- **C-HARD-05**: Venue type compatibility (Theory $\rightarrow$ Classroom, Practical $\rightarrow$ Lab).
- **C-HARD-06**: Saturday half-day restriction (P1–P3 only; max 3 periods).
- **C-HARD-07**: Daily faculty cap (max 4 teaching sessions per day for individual faculty).
- **C-HARD-08**: Daily subject repetition cap (max 2 occurrences per day per section).

---

### 3. IDEs, AI Coding Agents & Toolchain

The development and empirical verification of Campus Synq followed the **Get Shit Done (GSD)** methodology across verified tools:

- **Google Antigravity IDE (Antigravity 2.0)**: Primary agentic development environment utilizing sandbox-isolated terminal commands, reactive background tasks, and builtin skills (`.gemini/GEMINI.md`).
- **Visual Studio Code**: Manual source file inspection and configuration management.
- **AI Coding Models**: Google Gemini 2.5 Pro (`gemini-2.5-pro` with Thinking Mode) for complex CSP algorithmic design, and Google Gemini 2.5 Flash (`gemini-2.5-flash`) for rapid iteration and refactoring.
- **Subagent Personas (`.agents/agents/`)**: `gsd-planner`, `gsd-executor`, `gsd-researcher`, `gsd-verifier`, and `gsd-debugger`.
- **Core Engineering Skills (`.agents/skills/`)**: 12 skills including `codebase-mapper`, `empirical-validation`, `context-fetch`, and `debugger`.

---

### 4. Technology Stack & Dependency Inventory

#### Frontend Stack
- **Framework**: React 18.3.1 (Single Page Application).
- **Build Tool**: Vite 6.0.1 with `@vitejs/plugin-react` 4.3.4.
- **Routing**: React Router DOM 6.28.0 (client-side routing and protected route guards).
- **Icons**: Lucide React 0.468.0.
- **State Management**: React Context API (`AuthContext`, `ThemeContext`, `ToastContext`).
- **Styling**: Native CSS3 custom properties with responsive flex/grid layouts and `@media print` landscape formatting.

#### Backend Stack
- **Runtime**: Node.js `>=20.0.0` (CommonJS).
- **Web Framework**: Express.js 4.21.2.
- **Database ODM**: Mongoose 8.9.5.
- **Security & Crypto**: `jsonwebtoken` 9.0.2 (HS256) and `bcryptjs` 2.4.3 (10 salt rounds).
- **Spreadsheet Engine**: SheetJS `xlsx` 0.18.5.
- **Vector PDF Generator**: `pdfkit` 0.20.2.
- **File Uploads**: `multer` 2.5.0 (memory storage buffer).
- **Mail Service**: `nodemailer` 10.0.14 (SMTP).
- **Testing**: Node.js Native Test Runner (`node:test`, `node:assert/strict`) and `supertest` 7.0.0.

---

### 5. System Architecture & Communication Flows

Campus Synq implements a 5-tier architecture:

```mermaid
flowchart TD
    subgraph CLIENT["Client Tier (React 18 SPA)"]
        UI_A["Admin Interface"]
        UI_D["Dean Oversight"]
        UI_F["Faculty Portal"]
    end

    subgraph GATEWAY["Security & Gateway Tier"]
        CORS["CORS & Request Correlation"]
        SAN["NoSQL Sanitizer & Security Headers"]
        AUTH["authMiddleware (Bearer JWT)"]
        RBAC["roleMiddleware (RBAC)"]
    end

    subgraph API["API Controllers Tier"]
        C_AUTH["authController"]
        C_EXCEL["excelTimetableController"]
        C_GEN["timetableGeneratorController"]
        C_DEAN["deanController"]
        C_FAC["facultyPortalController"]
    end

    subgraph LOGIC["Domain Services Tier"]
        S_CSP["timetableGeneratorService (CSP Solver)"]
        S_PARSE["excelTimetableParser & Service"]
        S_LIVE["liveAcademicStatusService"]
        S_PDF["pdfkit Vector Engine"]
    end

    subgraph DATA["Persistence Tier (MongoDB)"]
        DB[("MongoDB 7.0+ (CSV2 Database)")]
    end

    CLIENT -->|HTTPS JSON| CORS --> SAN --> AUTH --> RBAC --> API --> LOGIC --> DATA
    LOGIC -.->|Server-Sent Events (SSE)| CLIENT
```

---

### 6. Codebase Directory Structure

```
c:\CS Version 2
├── backend/
│   ├── src/
│   │   ├── app.js                      # Express configuration & security middleware
│   │   ├── server.js                   # HTTP listener & process startup
│   │   ├── config/                     # db.js & env.js
│   │   ├── controllers/                # 16 REST API controllers
│   │   ├── middleware/                 # Auth, RBAC, NoSQL sanitizer, correlation
│   │   ├── models/                     # 15 Mongoose schemas
│   │   ├── routes/                     # 181 mounted REST routes
│   │   ├── services/                   # CSP solver, Excel parser, PDF generator
│   │   └── utils/                      # JWT, response formatters, seeds
│   └── tests/                          # 30 automated test suites (node --test)
├── frontend/
│   ├── src/
│   │   ├── App.jsx                     # Master route switchboard
│   │   ├── main.jsx                    # React virtual DOM bootstrap
│   │   ├── api/                        # HTTP client & error handler
│   │   ├── components/                 # Modals, layout wrappers, cards
│   │   ├── context/                    # Auth, Theme, Toast contexts
│   │   ├── pages/                      # 30+ routed UI pages
│   │   └── styles/                     # Global, Dean, and Faculty CSS
├── docs/                               # System documentation & reports
│   └── CampusSynq-Technical-Documentation/ # 20-file documentation suite
├── 1 DRAFT WORKLOAD.xlsx               # Official PG workload preset workbook
├── run.js                              # Unified master dual-server runner
└── .env.example                        # Safe environment template
```

---

### 7. Module-by-Module Functional Breakdown

1. **Authentication & Session Management**: Unified login, bcrypt password verification, signed JWT issuance, and role redirects.
2. **Admin Dashboard**: Executive statistics across semesters, class sections, faculty, venues, and published timetables.
3. **Academic Session & Semester Management**: Defines term scopes (`name`, `academicYear`) as the isolation boundary for schedules.
4. **Class Section & Batch Management**: Manages student cohorts (`MCA A`, `MSc CS`, etc.) bound to semesters.
5. **Subject Catalog Management**: Manages credits, types (`Theory` vs `Practical`), and required venues.
6. **Venues Infrastructure**: Manages Classrooms, Computer Labs, and Auditoriums with room numbers and capacities.
7. **Faculty Profile & Credential Management**: Staff records with automated temporary password generation and SMTP email dispatch.
8. **Period Master & Bell Timings**: Configures standardized periods (P1–P7) with start/end times and break intervals.
9. **Faculty Assignment Module**: Formal teaching allocations supporting single and combined cross-section courses.
10. **Excel Ingestion & Formula Parser**: Reads `.xlsx`/`.xls` workbooks, resolves `#NAME?` errors, and extracts requirements.
11. **Multi-Class CSP Timetable Generator**: Solves schedules simultaneously across all cohort sections without collisions.
12. **Interactive Slot Editor**: Visual timetable matrix permitting manual slot adjustments with real-time conflict checking.
13. **Timetable Conflict Validation Engine**: Audits candidate schedules against daily workload targets, repetition limits, and sequences.
14. **Scoped Publishing Engine**: Promotes draft schedules to live database, strictly scoping deletions to the published cohort.
15. **Dean/HOD Real-Time Oversight**: Real-time status widgets, active lectures, empty classroom locator, and quick search.
16. **Faculty Dashboard & PDFKit Export**: Personal agenda, browser print styling, and server-side vector PDF stream generation.
17. **Substitution Management & SSE**: Absence handling, candidate substitute teacher identification, approval workflow, and SSE broadcasts.

---

### 8. Role-Based Access Control (RBAC) Matrix

| Operational Capability | Admin (`ADMIN`) | Dean (`DEAN`) | Faculty (`FACULTY`) | HOD Faculty (`HOD_FACULTY`) |
|---|:---:|:---:|:---:|:---:|
| **Manage Institutional Master Data** | **Full (CRUD)** | Read-Only | Denied | Denied |
| **Upload Excel Workload Preset** | **Full** | **Full** | Denied | Denied |
| **Execute CSP Timetable Generator** | **Full** | **Full** | Denied | Denied |
| **Edit Draft Slots & Publish Schedule**| **Full** | **Full** | Denied | Denied |
| **Dean Live Status & Free Room Locator**| Read-Only | **Full** | Denied | Read-Only |
| **Approve / Reassign Substitutions** | Read-Only | **Full** | Denied | Denied |
| **View Personal Timetable & Export PDF**| Denied | Denied | **Own Profile** | **Own Profile** |
| **Initiate Substitution Request** | Denied | Denied | **Own Classes** | **Own Classes** |
| **Global Academic Smart Search** | **Allowed** | **Allowed** | **Allowed** | **Allowed** |

---

### 9. Database Models, Schemas & Relationships

```mermaid
erDiagram
    Semester ||--o{ ClassSection : "contains"
    Semester ||--o{ Subject : "curriculum"
    Semester ||--o{ TimetableEntry : "scopes"
    ClassSection ||--o{ TimetableEntry : "attends"
    Subject ||--o{ TimetableEntry : "taught"
    Faculty ||--o{ TimetableEntry : "instructs"
    Period ||--o{ TimetableEntry : "time slot"
    Classroom ||--o{ TimetableEntry : "venue (Theory)"
    Lab ||--o{ TimetableEntry : "venue (Practical)"
    TimetableEntry ||--o{ Substitution : "modified by"
    Faculty ||--o{ Substitution : "substitute"
```

The database consists of 15 Mongoose schemas enforcing compound unique indexes:
- `admins`: `{ email: 1 }` (unique).
- `semesters`: `{ name: 1, academicYear: 1 }` (unique).
- `classSections`: `{ name: 1, semester: 1 }` (unique).
- `subjects`: `{ code: 1 }` (unique).
- `faculties`: `{ facultyId: 1 }`, `{ officialEmail: 1 }`, `{ personalEmail: 1 }` (unique).
- `periods`: `{ periodNumber: 1 }` (unique).
- `timetableEntries`: Zero-collision indexes on `{ day, period, faculty }`, `{ day, period, roomId }`, and `{ day, period, section }`.

---

### 10. REST API Specification Reference

Campus Synq exposes 181 mounted endpoints under `/api/v1`:

- **Auth & Health**: `GET /health`, `POST /auth/login`, `POST /dean/login`, `GET /auth/me`, `POST /auth/logout`, `GET /search`.
- **Master Data**: Full CRUD under `/admin/semesters`, `/admin/class-sections`, `/admin/subjects`, `/admin/classrooms`, `/admin/labs`, `/admin/auditoriums`, `/admin/faculty`, `/admin/periods`.
- **Faculty Assignments**: `POST /admin/faculty-assignments/calculate-requirements`, `GET /capacity-summary`, CRUD endpoints.
- **Excel Timetable**: `POST /admin/excel-timetable/parse`, `GET /preset`, `GET /sample`, `GET /latest`, `GET /jobs/:id`, `PUT /jobs/:id/rows`, `POST /jobs/:id/generate`, `POST /jobs/:id/save-section`, `POST /jobs/:id/publish`.
- **Faculty Portal**: `GET /faculty/dashboard`, `GET /faculty/timetable/today`, `GET /faculty/timetable/weekly`, `GET /faculty/timetable/pdf` (A4 vector stream), `GET /available-substitutes`, `POST /substitution`, `GET /events` (SSE).
- **Dean Oversight**: `GET /dean/dashboard`, `GET /dean/live-status`, `GET /dean/free-rooms`, `GET /dean/quick-search`, `GET /dean/timetable`, `PUT /dean/substitutions/:id`, `GET /dean/events` (SSE).

---

### 11. Timetable Generation Engine Architecture

The scheduling engine executes a 3-phase pipeline:
1. **Spreadsheet Ingestion**: Ingests Excel buffers into memory, scans sheets, recovers from `#NAME?` formula errors, preserves faculty short codes (`AY`, `LI`, `MATHS/STAT`) as `PENDING_MAPPING`, and matches entities against live database records.
2. **CSP Backtracking Core**: Executes recursive backtracking with Minimum Remaining Values (MRV) variable ordering, forward checking, Least Constraining Value (LCV) heuristic scoring, practical laboratory pairing (`findConsecutivePairs`), and multi-class look-ahead verification.
3. **Review & Scoped Persistence**: Evaluates candidate schedules via `validateDraftSchedule()`, renders interactive class preview cards with conflict diagnostics, allows visual slot modification, and atomically publishes entries while isolating unrelated semesters.

---

### 12. Algorithms, CSP Solving & Heuristics

The university timetabling problem is mathematically modeled as a Constraint Satisfaction Problem $\langle X, D, C \rangle$:
- **MRV Variable Ordering**: Schedules heavily constrained practical laboratory pairs and shared cross-semester faculty first.
- **LCV Value Scoring (`scoreCandidate`)**:
  - *Rule 1 (Workload Target 4)*: Penalizes allocating $>2$ Morning or $>2$ Afternoon sessions; rewards achieving balanced 2/2 distribution; blocks assigning $>4$ sessions per day.
  - *Rule 2 (Subject Repetition)*: Prioritizes 1 occurrence per day; permits 2 occurrences when contact hours require it; blocks 3+ occurrences.
  - *Rule 3 (Varied Sequences)*: Penalizes placing subjects in identical period orders across weekdays and penalizes repeating 2-subject sequential patterns.
- **Complexity & Bounds**: Worst-case $O(d^n)$, reduced via forward checking to solve a 12-section postgraduate semester (330+ slots) in under **2 seconds** visiting fewer than $4,500$ nodes (search limit: $25,000$ nodes).
- **Explicit Clarification**: Genetic Algorithms and Simplex LP are not implemented in the current codebase; they represent proposed future roadmap items.

---

### 13. Excel Import, Formula Recovery & Entity Matching

- **Supported Formats**: `.xlsx` and `.xls` via SheetJS (`xlsx`).
- **Formula Error Recovery**: In `1 DRAFT WORKLOAD.xlsx`, Column B displays error `#NAME?` (error code 29). The parser reads the plain-text title from Column C/D (`Particulars` / `Course Name`), preserving the complete academic record.
- **Short-Form Code Preservation**: Staff initials (`AY`, `LI`, `MY`, `X3`, `MATHS/STAT`) are preserved collision-free without fabricating synthetic user accounts.
- **Fuzzy Catalog Matcher**:
  - `compactClassName`: Resolves abbreviations (`M.Sc.` $\rightarrow$ `msc`, `Computer Science` $\rightarrow$ `cs`).
  - `normalizePersonName`: Strips academic titles (`Dr.`, `Prof.`) and generic labels (`faculty`, `staff`) before exact and token-based surname matching.

---

### 14. Authentication, Authorization & Security Posture

- **Password Security**: Bcrypt hashing with 10 cryptographic salt rounds.
- **JWT Cryptography**: HMAC-SHA256 tokens (`HS256`) signed with `JWT_SECRET` and expiring in 7 days.
- **Gateway Defenses**:
  - Security HTTP headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `X-XSS-Protection`).
  - Server signature masking (`app.disable('x-powered-by')`).
  - Recursive NoSQL operator injection sanitizer (`noSqlSanitizer` stripping `$` and `.` keys).
  - 2MB body payload limits.
  - Request correlation tracking via `X-Request-Id`.
- **Scoped Data Export**: Faculty PDF export (`/api/v1/faculty/timetable/pdf`) is strictly bound to `req.user._id`, preventing unauthorized data access.

---

### 15. Development Workflow & Operational Commands

- **Master Dual Runner**: `node run.js` (or `run.bat` / `run.ps1`) verifies MongoDB on port 27017, boots Express (port 5000), boots Vite (port 5173), multiplexes ANSI color-coded logs, and launches the browser.
- **Backend Testing**: `npm --prefix backend test` (executes 30 test files via `node:test`).
- **Frontend Production Build**: `npm --prefix frontend run build` (compiles minified static bundle in `frontend/dist/` in ~10 seconds).

---

### 16. Installation, Configuration & Setup Guide

1. Clone or extract project to local directory (`c:\CS Version 2`).
2. Run `npm install` inside `backend/` and `frontend/`.
3. Copy `.env.example` to `backend/.env` and `frontend/.env`.
4. Ensure local MongoDB service is running on `mongodb://127.0.0.1:27017/CSV2`.
5. Run `node run.js` to initialize master data seeds and launch the application.

---

### 17. Testing, QA & Empirical Verification Evidence

The system is validated by **30 automated test suites** executed via Node's native test runner (`node --test`). In empirical verification:
- `backend/tests/advanced_timetable_constraints.test.js`: **10 / 10 PASS (394 ms)**.
- `backend/tests/official_workload_preset_full.test.js`: **10 / 10 PASS (3,349 ms)**.
- `backend/tests/excel_timetable_generator.test.js`: **15 / 15 PASS (1,476 ms)**.
- **Combined Master Suites**: **35 / 35 PASS (0 failures, 0 skipped)**.
- **Frontend Production Build**: `vite build` completed cleanly in 10.56 s with zero bundle or syntax errors.

---

### 18. Production Deployment, PM2, Nginx & Maintenance

- **Process Management**: Recommended deployment uses Node.js with PM2 in cluster mode (`pm2 start src/server.js -i max`).
- **Nginx Reverse Proxy**: Terminate SSL/TLS certificates (Let's Encrypt), serve static React assets from `frontend/dist/`, reverse proxy API requests to `http://127.0.0.1:5000/api/v1/`, and configure `proxy_buffering off` for Server-Sent Events (`/events`).
- **Database Backups**: Automated `mongodump --gzip` archives for self-hosted MongoDB or Continuous Cloud Point-in-Time Recovery on MongoDB Atlas.

---

### 19. Known Technical Limitations & Future Scope

- **Current Boundaries**:
  - Dedicated Student Portal UI is currently in planned scope (models and security roles implemented; dedicated student layout pending).
  - Faculty short codes (`AY`, `LI`, etc.) are preserved collision-free, with permanent account remapping performed via assignment tables.
  - Scheduling scope is optimized for the Department of Computer Science (PG & UG programs).
- **Future Roadmap Proposals (Proposals Only)**:
  - Mobile Progressive Web App (PWA) with push notifications for students and faculty.
  - Multi-Objective Genetic Algorithm (GA) metaheuristic optimizer for schedule compactness.
  - Cross-department federated campus venue scheduling.
  - Automated examination timetable scheduling engine.

---

### 20. Cross-Reference Index to Specialized Documents

For exhaustive technical deep dives, consult the 19 dedicated companion documents in this directory:

| Document Code | Document Title | Primary Focus Area |
|---|---|---|
| **01** | [01_PROJECT_OVERVIEW.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/01_PROJECT_OVERVIEW.md) | Executive summary, institutional mission, and high-level architecture. |
| **02** | [02_PROJECT_OBJECTIVES_AND_SCOPE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/02_PROJECT_OBJECTIVES_AND_SCOPE.md) | Business requirements, academic rules, and in-scope/out-of-scope matrix. |
| **03** | [03_IDE_AND_DEVELOPMENT_TOOLS.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/03_IDE_AND_DEVELOPMENT_TOOLS.md) | Antigravity IDE, VS Code, GSD agents, Gemini models, and tools table. |
| **04** | [04_TECHNOLOGY_STACK.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/04_TECHNOLOGY_STACK.md) | Full stack audit, versions, and package dependency manifests. |
| **05** | [05_SYSTEM_ARCHITECTURE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/05_SYSTEM_ARCHITECTURE.md) | Multi-tier architecture diagrams, request lifecycles, and data flows. |
| **06** | [06_PROJECT_DIRECTORY_STRUCTURE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/06_PROJECT_DIRECTORY_STRUCTURE.md) | Comprehensive file tree and responsibility mapping across the workspace. |
| **07** | [07_MODULE_WISE_DOCUMENTATION.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/07_MODULE_WISE_DOCUMENTATION.md) | Detailed functional analysis of all 17 system modules. |
| **08** | [08_USER_ROLES_AND_PERMISSIONS.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/08_USER_ROLES_AND_PERMISSIONS.md) | RBAC permissions matrix, JWT token shape, and route guards. |
| **09** | [09_DATABASE_SCHEMA_AND_RELATIONSHIPS.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/09_DATABASE_SCHEMA_AND_RELATIONSHIPS.md) | 15 Mongoose schemas, paths, indexes, and Mermaid ER diagram. |
| **10** | [10_API_REFERENCE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/10_API_REFERENCE.md) | Complete REST API specification across all 181 endpoints. |
| **11** | [11_TIMETABLE_GENERATION_ENGINE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/11_TIMETABLE_GENERATION_ENGINE.md) | Deep dive into the scheduling engine, constraints, and publishing. |
| **12** | [12_ALGORITHMS_AND_BUSINESS_LOGIC.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/12_ALGORITHMS_AND_BUSINESS_LOGIC.md) | CSP, Backtracking, MRV, LCV mathematical formulations and proofs. |
| **13** | [13_EXCEL_IMPORT_AND_PROCESSING.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/13_EXCEL_IMPORT_AND_PROCESSING.md) | Workbook ingestion, formula `#NAME?` resolution, and fuzzy matching. |
| **14** | [14_AUTHENTICATION_AND_SECURITY.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/14_AUTHENTICATION_AND_SECURITY.md) | JWT tokens, bcrypt, NoSQL sanitization, and security headers. |
| **15** | [15_DEVELOPMENT_WORKFLOW.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/15_DEVELOPMENT_WORKFLOW.md) | Engineering practices, GSD methodology, runner scripts, and state persistence. |
| **16** | [16_INSTALLATION_AND_CONFIGURATION.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/16_INSTALLATION_AND_CONFIGURATION.md) | Setup guide, prerequisites, environment templates, and seeders. |
| **17** | [17_TESTING_AND_QUALITY_ASSURANCE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/17_TESTING_AND_QUALITY_ASSURANCE.md) | Automated test inventory, assertion suites, and verification logs. |
| **18** | [18_DEPLOYMENT_AND_MAINTENANCE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/18_DEPLOYMENT_AND_MAINTENANCE.md) | Production VPS, PM2 clustering, Nginx SSL proxying, and backups. |
| **19** | [19_KNOWN_LIMITATIONS_AND_FUTURE_SCOPE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/19_KNOWN_LIMITATIONS_AND_FUTURE_SCOPE.md) | Technical boundaries, current debt, and proposed roadmap features. |
| **20** | [20_COMPLETE_PROJECT_DOCUMENTATION.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/20_COMPLETE_PROJECT_DOCUMENTATION.md) | Master consolidated single-volume technical reference. |

