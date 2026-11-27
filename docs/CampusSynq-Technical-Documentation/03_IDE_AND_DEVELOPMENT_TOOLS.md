# Campus Synq — IDE and Development Tools Documentation
## 03_IDE_AND_DEVELOPMENT_TOOLS.md

---

### 1. Overview of the Development Ecosystem

The development, maintenance, and verification of **Campus Synq** was conducted using modern agentic software engineering practices. The project combines developer-led architectural design with automated AI coding agent execution following the **Get Shit Done (GSD)** methodology.

This document details all verified Integrated Development Environments (IDEs), AI agents, language models, build tools, testing harnesses, and database utilities used throughout the project lifecycle.

---

### 2. IDEs and Development Environments

```mermaid
graph TD
    subgraph IDE_TIER["Primary Development & Agentic Execution Environments"]
        A["Google Antigravity IDE / Antigravity 2.0"] -->|Agentic Execution & Tool Sandbox| W["Workspace: C:\\CS Version 2"]
        B["Visual Studio Code"] -->|Manual Source Editing & Config| W
        C["OpenCode / GSD Command Interface"] -->|Spec-Driven Planning & Verification| W
    end

    subgraph RUNTIME_TIER["Execution & Runtime Tools"]
        W --> D["Node.js (v20+) & npm"]
        W --> E["Vite 6 Development Server"]
        W --> F["Nodemon Backend Watcher"]
        W --> G["Local MongoDB (CSV2)"]
    end
```

#### A. Google Antigravity IDE (Antigravity 2.0)
- **Classification**: Verified Primary Agentic Coding Environment.
- **Evidence in Codebase**:
  - Root directory contains `.gemini/GEMINI.md` explicitly referencing: *"GSD Methodology adapted for Google Antigravity"* and *"Canonical rules: [PROJECT_RULES.md](../PROJECT_RULES.md)"*.
  - Execution runs inside the Antigravity Terminal Sandbox with standard and elevated permissions (`BypassSandbox: true` for network and native database socket operations).
  - Built-in skills located in `.gemini/antigravity/builtin/skills/` (including `agy-customizations`, `antigravity-guide`, `generative_ui`).
  - Active conversation artifacts maintained in `<appDataDir>\brain\<conversation-id>`.
- **Role in Project**:
  - Autonomous multi-step code generation and refactoring.
  - Running automated Node.js test runners (`node --test`) and capturing test results.
  - Background task management and reactive wakeups for long-running builds.

#### B. Visual Studio Code (VS Code)
- **Classification**: Verified Developer Workstation IDE.
- **Evidence in Codebase**:
  - Presence of standard JavaScript/JSX file formats, `.env.example` configurations, and npm package workspaces.
  - Cross-platform line endings and standard UTF-8 encoding across all files.
- **Role in Project**:
  - Manual source code inspection and architectural reviews.
  - Extension support for React syntax highlighting, ESLint, and CSS linting.
  - Terminal multiplexing for running backend and frontend dev servers concurrently.

#### C. OpenCode / GSD Framework
- **Classification**: Verified Specification-Driven Workflow Framework.
- **Evidence in Codebase**:
  - Dedicated `.gsd/` folder containing `ARCHITECTURE.md`, `ROADMAP.md`, `SPEC.md`, `STACK.md`, and `STATE.md`.
  - Directory `.agent/workflows/` containing automated command workflows (`add-phase.md`, `add-todo.md`, `audit-milestone.md`, `check-todos.md`).
  - File `GSD-STYLE.md` defining strict context engineering and memory persistence guidelines.
- **Role in Project**:
  - Enforcing the "Plan Before You Build" discipline.
  - Ensuring persistent state tracking across long-running development phases.
  - Mandating empirical proof before marking any task as complete.

---

### 3. AI Coding Agents and Language Models

#### A. Verified AI Models
- **Google Gemini 2.5 Pro (`gemini-2.5-pro`)**:
  - Employed for high-complexity architectural planning, deep constraint analysis, CSP algorithm design, and master test suite creation.
  - Uses extended reasoning ("Thinking Mode") to evaluate combinatorial search spaces in timetable scheduling.
- **Google Gemini 2.5 Flash (`gemini-2.5-flash`)**:
  - Employed for high-speed file edits, linting corrections, boilerplate generation, and rapid iteration.
- **Evidence in Codebase**:
  - `model_capabilities.yaml` explicitly registers speed tiers (`fast`, `standard`, `reasoning`) and capabilities (`thinking_mode`, `long_context`, `tools`).
  - `.gemini/GEMINI.md` provides explicit Gemini guidance: *"Flash for quick iterations and simple edits; Pro for complex planning and analysis"*.

#### B. Agent Roles and Architecture (`.agents/agents/`)

The project configuration defines 5 specialized agent roles:

| Agent Identifier | Definition File | Functional Responsibility |
|---|---|---|
| **`gsd-planner`** | `.agents/agents/gsd-planner.md` | Decomposes roadmap phases into atomic `PLAN.md` tasks with wave assignments and verification criteria. |
| **`gsd-executor`** | `.agents/agents/gsd-executor.md` | Executes atomic tasks with per-task commits, error recovery, and summary artifacts. |
| **`gsd-researcher`**| `.agents/agents/gsd-researcher.md`| Performs read-only discovery, codebase mapping, and technical validation without modifying source code. |
| **`gsd-verifier`** | `.agents/agents/gsd-verifier.md` | Independently validates implemented features against requirements using empirical evidence. |
| **`gsd-debugger`** | `.agents/agents/gsd-debugger.md` | Diagnoses failures with hypothesis-driven debugging applying the strict 3-strike failure rule. |

#### C. Skills Engine (`.agents/skills/`)
The AI agent operates with 12 specialized project skills:
1. `codebase-mapper`: Analyzes codebase structure, dependencies, and technical debt.
2. `context-compressor`: Maximizes token efficiency and memory retention.
3. `context-fetch`: Enforces search-first file retrieval before loading large files.
4. `context-health-monitor`: Monitors context complexity to prevent reasoning degradation.
5. `debugger`: Structured hypothesis testing and logging.
6. `empirical-validation`: Strictly mandates concrete test output before marking milestones complete.
7. `executor`: Protocol for plan execution and state management.
8. `plan-checker`: Pre-execution validation of task dependencies.
9. `planner`: Goal-backward dependency analysis and task breakdown.
10. `subagent-delegation`: Standard protocol for delegating subtasks to isolated subagents.
11. `token-budget`: Estimates and tracks token consumption.
12. `verifier`: Spec-compliance audit engine.

---

### 4. Development and Productivity Tools Inventory

The table below lists all verified development tools used in the creation and maintenance of Campus Synq:

| Tool | Category | Purpose | Where Used | Verified Evidence |
|---|---|---|---|---|
| **Node.js** (v20+) | Runtime Environment | JavaScript server runtime for backend API and build tools | Backend, scripts, tests | `backend/package.json`, `run.js` |
| **npm** | Package Manager | Dependency resolution and script execution | Root, backend, frontend | `package.json`, `package-lock.json` |
| **Vite** (v6.0.1) | Frontend Build Tool | Next-generation frontend bundler and dev server | Frontend application | `frontend/package.json`, `vite.config.js` |
| **Nodemon** (v3.1.9) | Dev Utility | Automatic backend process restart on file changes | Backend development | `backend/package.json` (`npm run dev`) |
| **MongoDB Community** | Database Engine | Document database server storing academic data | Database storage | Port 27017, `mongod.log`, `backend/src/config/db.js` |
| **Mongoose** (v8.9.5) | Object Data Modeling (ODM) | Schema definition, validation, and database queries | Backend models & services | `backend/package.json`, all models in `backend/src/models/` |
| **Node.js Test Runner** (`node --test`) | Testing Framework | Native, zero-dependency unit and integration test runner | Backend automated test suites | `backend/package.json` (`npm test`), 30 test files |
| **Supertest** (v7.0.0) | HTTP Test Library | Programmatic HTTP assertions against Express endpoints | API integration tests | `backend/tests/*.test.js` |
| **Playwright Core** (v1.64.0) | Browser Automation | Headless end-to-end browser testing and UI verification | QA and UI automation | Root `package.json` devDependencies |
| **SheetJS (xlsx)** (v0.18.5) | Spreadsheet Parser | Ingestion and generation of Excel workbooks | Excel timetable module | `backend/package.json`, `excelTimetableParser.js` |
| **PDFKit** (v0.20.2) | Document Generator | Server-side programmatic PDF rendering for timetables | Faculty PDF export | `backend/package.json`, `facultyPortalController.js` |
| **Lucide React** (v0.468.0) | UI Iconography | Vector icons for navigation, status badges, and actions | Frontend user interface | `frontend/package.json`, all UI pages |
| **PowerShell / CMD** | Terminal Shell | Command execution, automated scripts, and test triggers | Root runner scripts | `run.bat`, `run.ps1`, `run.js` |
| **Git** | Version Control | Distributed source tracking | Workspace (external) | Note: `.git` folder stripped in distribution |

---

### 5. Verified Development Execution Modes

1. **Unified Dual-Server Launcher (`run.js`)**:
   - Executes via `node run.js`, `run.bat`, or `npm start`.
   - Checks MongoDB availability on port `27017` using native socket probing (`net.Socket`).
   - Concurrently spawns the Express backend (`localhost:5000`) and Vite frontend (`localhost:5173`).
   - Automatically launches the default web browser upon port readiness.

2. **Isolated Backend Testing**:
   - Executed via `node --test backend/tests/<test_name>.test.js`.
   - Connects directly to local MongoDB `CSV2` database.
   - Tests run in under 4 seconds without external HTTP network calls.

3. **Production Static Compilation**:
   - Executed via `npm --prefix frontend run build`.
   - Compiles React JSX and modern CSS into minified HTML/CSS/JS bundles in `frontend/dist/` in ~10 seconds.

