# Campus Synq — Development Workflow Documentation
## 15_DEVELOPMENT_WORKFLOW.md

---

### 1. Development Philosophy: The GSD Methodology

Campus Synq was developed and is maintained under the **Get Shit Done (GSD)** methodology—a disciplined, specification-driven, context-engineered software engineering practice.

```mermaid
graph LR
    PLAN["1. Plan Before Building\n(SPEC.md / ROADMAP.md)"] --> EXEC["2. Atomic Task Execution\n(One task at a time)"]
    EXEC --> TEST["3. Empirical Validation\n(node --test / automated suites)"]
    TEST --> STATE["4. State Persistence\n(STATE.md / Audit Logs)"]
    STATE --> VERIFY["5. Independent Verification\n(Zero 'trust me, it works')"]
```

#### Core Workflow Rules:
1. **Plan Before You Build**: No production code is modified without first establishing written specifications and verification criteria.
2. **State Is Sacred**: After each task or wave, the project state is recorded in `.gsd/STATE.md` to prevent context degradation.
3. **Context Hygiene**: Search-first file access (`context-fetch`) ensures large files are not loaded blindly into memory.
4. **Empirical Proof**: A task is never marked complete based on assumption; it must produce verifiable test output or build logs.
5. **The 3-Strike Rule**: If a technical failure occurs 3 consecutive times during implementation, the workflow mandates an immediate state dump, hypothesis re-evaluation, and fresh session start.

---

### 2. Local Development Environment Setup

#### Prerequisites
- **Node.js**: Version `>= 20.0.0` (LTS recommended).
- **MongoDB**: Community Server `v7.0+` running locally on port `27017` or a MongoDB Atlas cloud cluster URI.
- **npm**: Version `>= 10.0.0`.

#### Workspace Initialization Commands
```bash
# 1. Clone or extract project workspace
cd "c:\CS Version 2"

# 2. Install backend dependencies
cd backend
npm install

# 3. Install frontend dependencies
cd ../frontend
npm install

# 4. Return to root and configure environment
cd ..
cp .env.example backend/.env
cp .env.example frontend/.env
```

---

### 3. Execution Commands and Package Scripts

The project includes pre-configured scripts across its package manifests:

| Operational Command | Working Directory | Action Performed |
|---|---|---|
| **`npm start`** or **`node run.js`** | Root (`c:\CS Version 2`) | Launches the master dual-runner: probes MongoDB, starts backend (port 5000), starts frontend (port 5173), and opens the browser. |
| **`npm run dev`** | Root (`c:\CS Version 2`) | Alias for `node run.js`. |
| **`npm test`** | Root (`c:\CS Version 2`) | Executes the backend test suite via `npm --prefix backend test`. |
| **`npm run build`** | Root (`c:\CS Version 2`) | Compiles production frontend bundle via `npm --prefix frontend run build`. |
| **`npm run dev`** | `backend/` | Starts backend in watch mode using `nodemon src/server.js`. |
| **`npm test`** | `backend/` | Executes `node tests/run_all_tests.js`. |
| **`npm run dev`** | `frontend/` | Starts Vite development server with Hot Module Replacement on `http://localhost:5173`. |
| **`npm run build`** | `frontend/` | Runs `vite build`, outputting production-ready static assets into `frontend/dist/`. |

---

### 4. Master Unified Runner Architecture (`run.js`)

The `run.js` script coordinates full-stack development without requiring multiple open terminal windows:

```javascript
// Step 1: Probe MongoDB Socket (Port 27017)
const isDbUp = await checkPort(27017, '127.0.0.1', 1500);
if (!isDbUp) {
  log('DB', COLORS.yellow, 'Warning: Local MongoDB on 27017 not detected. Verify mongod service.');
}

// Step 2: Spawn Backend Process (nodemon on port 5000)
const backend = spawn('npm', ['run', 'dev'], { cwd: BACKEND_DIR, shell: true });

// Step 3: Spawn Frontend Process (vite on port 5173)
const frontend = spawn('npm', ['run', 'dev'], { cwd: FRONTEND_DIR, shell: true });

// Step 4: Multiplex ANSI color-coded logs into unified terminal output

// Step 5: Wait for frontend port readiness and launch browser
await waitForPort(5173);
openBrowser('http://localhost:5173');
```

---

### 5. AI-Assisted Feature Implementation Workflow

When introducing new capabilities (such as the recent Advanced Timetable Constraints and Faculty PDF Export):

```mermaid
sequenceDiagram
    actor Developer as System Architect
    participant Agent as AI Coding Agent (Antigravity / Gemini)
    participant Tests as Test Harness (node:test)
    participant Source as Source Codebase

    Developer->>Agent: Issues Master Implementation Prompt with Rules
    Agent->>Source: Inspects existing architecture (read-only research)
    Agent->>Tests: Authors failing reproduction test suite
    Tests-->>Agent: Test fails (red state established)
    Agent->>Source: Implements minimal required domain logic & routes
    Agent->>Tests: Executes targeted test suite
    alt Test Fails
        Agent->>Agent: Diagnoses hypothesis & applies fix (Strike 1..3)
        Agent->>Tests: Re-runs test
    end
    Tests-->>Agent: 100% Pass (green state achieved)
    Agent->>Tests: Runs full regression suites across other modules
    Tests-->>Agent: 0 regressions verified
    Agent->>Developer: Emits Completion Report with exact metrics
```

---

### 6. Version Control and State Management Note

- **Git Repository Status**: In the distributed workspace directory (`c:\CS Version 2`), the hidden `.git` folder was not included to reduce distribution size.
- **State Tracking Mechanism**: Development milestones and delivery history are maintained through timestamped Markdown reports:
  - `STAGE_3_RELEASE_REPORT.md`
  - `docs/ADMIN_STAGE_1_REPORT.md`
  - `docs/ADMIN_STAGE_2_REPORT.md`
  - `docs/INTELLIGENT_SCHEDULING_ALGORITHM.md`
  - `.gsd/STATE.md` and `.gsd/ROADMAP.md`
- For teams creating a new Git repository, a comprehensive `.gitignore` template is provided in the configuration guide.

