# Campus Synq — System Architecture
## 05_SYSTEM_ARCHITECTURE.md

---

### 1. High-Level Architectural Model

Campus Synq is architected as a layered, modular, decoupled enterprise web system consisting of five core tiers:
1. **Client Presentation Tier (React SPA)**: User role-tailored dashboards and layouts for Admin, Dean, and Faculty personas.
2. **Security & API Gateway Tier (Express Middleware)**: Request correlation, security headers, NoSQL operator sanitization, CORS enforcement, and JWT RBAC authentication.
3. **Application & Controller Tier**: Route handlers implementing business logic, input validation, and HTTP response formatting.
4. **Intelligent Domain Services Tier**: Core algorithmic engines, including the Constraint Satisfaction Problem (CSP) Timetable Generator, Excel Parser/Matcher, Live Status Engine, and PDF Document Generator.
5. **Persistence & Data Tier**: Mongoose Object Data Modeling (ODM) over MongoDB with compound indexing and transactions.

```mermaid
flowchart TD
    subgraph PRESENTATION["Presentation Tier (Browser Client)"]
        UI_ADMIN["Admin Interface\n(/admin/*)"]
        UI_DEAN["Dean Oversight\n(/dean/*)"]
        UI_FACULTY["Faculty Portal\n(/faculty/*)"]
    end

    subgraph GATEWAY["Security & Gateway Middleware"]
        CORR["Request Correlation\n(X-Request-Id)"]
        SEC["Security Headers &\nNoSQL Sanitizer"]
        AUTH_MW["JWT Authentication\n(authMiddleware)"]
        ROLE_MW["Role Authorization\n(roleMiddleware)"]
        VALID_MW["Request Validator\n(express-validator)"]
    end

    subgraph CONTROLLERS["API Controllers Tier"]
        AUTH_CTRL["authController"]
        ADMIN_CTRL["adminDashboard / masterData"]
        DEAN_CTRL["deanController"]
        FAC_CTRL["facultyPortalController"]
        EXCEL_CTRL["excelTimetableController"]
        TT_CTRL["timetableGeneratorController"]
    end

    subgraph SERVICES["Domain Services Tier"]
        CSP_ENGINE["timetableGeneratorService\n(CSP / MRV / LCV)"]
        EXCEL_SVC["excelTimetableParser &\nexcelTimetableService"]
        LIVE_SVC["liveAcademicStatusService"]
        PDF_SVC["pdfkit Document Engine"]
        MAIL_SVC["emailService (SMTP)"]
        EVENT_BUS["eventEmitter (Academic SSE)"]
    end

    subgraph DATA_TIER["Persistence Tier (MongoDB / CSV2)"]
        MODELS[("Mongoose Models\n(15 Collections)")]
    end

    PRESENTATION -->|HTTPS / REST / SSE| CORR
    CORR --> SEC --> AUTH_MW --> ROLE_MW --> VALID_MW
    VALID_MW --> CONTROLLERS
    CONTROLLERS --> SERVICES
    SERVICES --> DATA_TIER
    EVENT_BUS -.->|SSE Stream| PRESENTATION
```

---

### 2. Frontend-to-Backend Communication & Request Flow

All communication between the frontend client and the backend server follows strict RESTful conventions using JSON request/response payloads, supplemented by Server-Sent Events (SSE) for one-way server-to-client real-time pushes.

#### Standard API Request Lifecycle
1. **Client Request**: Client issues an HTTP request using the custom Fetch wrapper (`frontend/src/api/client.js`).
2. **Correlation Injection**: The client attaches a UUID `X-Request-Id` (or the server middleware `requestCorrelation.js` generates one).
3. **Security Filtering**:
   - `securityMiddleware.js` disables server banners and strips NoSQL operator injections (`$gt`, `$where`, etc.).
   - `cors` verifies that the requesting origin matches configured client origins (`CLIENT_URL`).
4. **Authentication Check**: `authMiddleware.js` verifies the incoming `Authorization: Bearer <token>` header, decodes the JWT payload, checks user active status in MongoDB, and attaches `req.user` to the request.
5. **Authorization Check**: `roleMiddleware([roles])` verifies that `req.user.role` is authorized for the endpoint.
6. **Input Validation**: `validateMiddleware.js` runs declarative `express-validator` rules and returns standardized `400 Bad Request` diagnostics if inputs are malformed.
7. **Controller & Service Execution**: The designated controller calls underlying services to query or mutate database state.
8. **Standardized Response**: The controller returns a structured JSON payload using the `response.js` utility:
   ```json
   {
     "success": true,
     "message": "Resource retrieved successfully.",
     "data": { ... },
     "meta": { "timestamp": "2026-11-04T16:15:00.000Z", "requestId": "..." }
   }
   ```

---

### 3. Authentication & Authorization Flow

```mermaid
sequenceDiagram
    autonumber
    actor User as User (Admin / Dean / Faculty)
    participant UI as React Frontend
    participant API as /api/v1/auth/login
    participant DB as MongoDB (Admins / Faculty)
    participant JWT as JWT Engine

    User->>UI: Enters Email / Faculty ID & Password
    UI->>API: POST /api/v1/auth/login { identifier, password }
    API->>DB: Query Admin or Faculty by email / facultyId
    DB-->>API: User record with password hash
    API->>API: bcrypt.compare(password, user.password)
    alt Invalid Credentials
        API-->>UI: 401 Unauthorized { success: false, message: "Invalid credentials" }
        UI-->>User: Displays error notification
    else Valid Credentials
        API->>JWT: sign({ userId: user._id, role: user.role }, JWT_SECRET, { expiresIn: '7d' })
        JWT-->>API: Signed JWT string
        API-->>UI: 200 OK { success: true, token, user }
        UI->>UI: Store token in localStorage & update AuthContext
        UI-->>User: Redirect to Role Dashboard (/admin, /dean, or /faculty)
    end
```

---

### 4. Excel Timetable Ingestion and Generation Architecture

The Excel-driven timetable workflow ingests institutional spreadsheets, translates them into formal academic requirements, executes the constraint satisfaction solver, allows interactive editing, and safely publishes the result.

```mermaid
flowchart TD
    A[Admin Uploads Excel Workbook] --> B[Multer Memory Storage Buffer]
    B --> C[excelTimetableParser.js]
    C -->|Detects Header & Sheets| D[Extracts Rows: Class, Particulars, Hours, Faculty]
    D -->|Formula Error Recovery| E[Resolves #NAME? to Course Title]
    E --> F[excelTimetableService.js: matchParsedRows]
    F -->|Fuzzy Entity Resolution| G{Catalog Matching}
    G -->|Matched| H[Valid Academic Requirements Queue]
    G -->|Unmatched / Ambiguous| I[Interactive Remap Modal in UI]
    I --> H
    H --> J[timetableGeneratorService.js: solveCSP]
    J -->|Forward Checking & MRV| K[Multi-Class Conflict-Free Allocations]
    K --> L[Save Section Drafts in TimetableGenerationSession]
    L --> M[In-Browser Draft Inspection & Slot Editor]
    M -->|Live Conflict Auditor| N{Has Hard Conflicts?}
    N -->|Yes| O[Block Publish & Highlight Collisions]
    O --> M
    N -->|No| P[Admin / Dean Authorizes Publish]
    P --> Q[publishSessionsSafely: Atomically Write to TimetableEntry]
    Q --> R[Preserve All Unrelated Semesters]
    Q --> S[Emit TIMETABLE_PUBLISHED SSE Event]
```

---

### 5. Timetable Generation & CSP Engine Architecture

The scheduling engine solves the university timetabling problem by modeling it as a formal **Constraint Satisfaction Problem (CSP)**:
- **Variables**: Subject teaching sessions requiring time and venue allocation.
- **Domains**: Cartesian product of Working Days ($\{ \text{Mon}, \text{Tue}, \text{Wed}, \text{Thu}, \text{Fri}, \text{Sat} \}$) and Active Configured Periods ($\{ P1, P2, \dots, P7 \}$).
- **Hard Constraints**: No simultaneous booking of faculty, classrooms, labs, or class sections; laboratory period continuity; Saturday half-day boundaries.
- **Soft Constraints (Heuristics)**: Faculty daily workload distribution target (4 sessions: 2 Morning / 2 Afternoon), subject daily repetition restriction ($\le 2$), and varied daily subject patterns.

```mermaid
graph LR
    subgraph INPUTS["Solver Inputs"]
        R[Academic Requirements]
        P[Period Config & Breaks]
        V[Classrooms & Computer Labs]
        O[Live Occupancy Maps]
    end

    subgraph CSP_CORE["CSP Solving Core"]
        MRV["MRV Variable Ordering\n(Hardest courses first)"]
        PAIR["findConsecutivePairs\n(Lab 2-period pairing)"]
        FC["Forward Checking\n(Prune busy domains)"]
        LCV["LCV Candidate Scoring\n(Balance morning/afternoon)"]
        LOOK["verifyMultiClassLookAhead\n(Prevent downstream starvation)"]
        BACK["Backtracking Engine\n(Undo state on dead end)"]
    end

    subgraph OUTPUTS["Solver Outputs"]
        SOL[Conflict-Free Weekly Schedule]
        REP[Comprehensive Quality & Conflict Report]
    end

    INPUTS --> MRV
    MRV --> PAIR --> FC --> LCV --> LOOK --> SOL
    LOOK -.->|Dead End| BACK -.->|Alternative Domain Value| LCV
    SOL --> REP
```

---

### 6. Real-Time Dean Oversight & Event Broadcasting Architecture

Campus Synq implements real-time academic intelligence without resource-draining polling via HTTP Server-Sent Events (SSE):

```mermaid
sequenceDiagram
    participant Faculty as Faculty Member
    participant Admin as Admin / Timetable Engine
    participant EventBus as Academic Event Bus (eventEmitter.js)
    participant DeanUI as Dean Dashboard (SSE Stream)

    DeanUI->>EventBus: GET /api/v1/dean/events (Establishes SSE connection)
    Note over DeanUI,EventBus: Connection open: text/event-stream

    Admin->>EventBus: Timetable Published (TIMETABLE_PUBLISHED)
    EventBus-->>DeanUI: event: TIMETABLE_UPDATED { semesterId, sectionId }
    DeanUI->>DeanUI: Automatically refreshes live class grid

    Faculty->>EventBus: Submits Substitution Request (SUBSTITUTION_CREATED)
    EventBus-->>DeanUI: event: SUBSTITUTION_ALERT { substitutionId, facultyName }
    DeanUI->>DeanUI: Renders instant action alert banner
```

---

### 7. Scoped Persistence and Isolation Architecture

A core architectural principle of Campus Synq is **Strict Scoped Data Isolation**:
- Timetables belong to specific academic contexts defined by `academicYear` (e.g., `2025-2026`) and `semester` (e.g., `Semester 1`).
- When a new draft timetable is published, `publishSessionsSafely` executes targeted queries:
  ```javascript
  // Only remove active entries for the specific sections being published:
  await TimetableEntry.deleteMany({
    semester: targetSemesterId,
    section: { $in: targetSectionIds },
    status: 'ACTIVE'
  });
  ```
- Entries for other academic years, previous semesters, or unrelated departments remain untouched, ensuring historic schedule records and concurrent programs are never compromised.

