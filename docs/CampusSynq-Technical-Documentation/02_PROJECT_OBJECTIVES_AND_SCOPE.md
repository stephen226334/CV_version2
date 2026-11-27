# Campus Synq — Project Objectives and Scope
## 02_PROJECT_OBJECTIVES_AND_SCOPE.md

---

### 1. Project Background and Core Mission

**Campus Synq** was conceived and engineered to establish an autonomous, conflict-free, and real-time academic operations ecosystem for university departments. While modern universities use Enterprise Resource Planning (ERP) software for student admissions and fee collection, the high-frequency daily operations of academic scheduling, venue utilization, and real-time faculty substitution have remained reliant on fragile spreadsheets and ad-hoc communication channels.

The mission of Campus Synq is to provide an end-to-end, mathematically verified timetabling and departmental governance system that:
1. Eliminates scheduling conflicts before semester launch.
2. Automates the generation of complex multi-class schedules from institutional workload presets.
3. Provides real-time visibility into classroom, laboratory, and faculty utilization for institutional leadership.
4. Ensures faculty members have instant, authenticated access to print-ready and mobile-accessible academic timetables.

---

### 2. Primary Project Objectives

```mermaid
mindmap
  root((Campus Synq Objectives))
    (Algorithmic Scheduling)
      Multi-class CSP Solver
      Zero Double-Booking
      Lab Continuity
      Workload Balancing
    (Data Harmonization)
      Excel Preset Ingestion
      Formula Error Tolerance
      Catalog Matching
      Zero Fabrication
    (Departmental Oversight)
      Live Active Lecture Tracking
      Empty Venue Discovery
      One-Click Substitution
      Audit Logs
    (Operational Safety)
      Scoped Publishing
      RBAC Enforcement
      No Unintended Overwrites
      Draft Persistence
```

#### Objective 1: Autonomous, Conflict-Free Schedule Generation
- Replace manual trial-and-error timetable creation with a deterministic Constraint Satisfaction Problem (CSP) engine.
- Satisfy all hard academic constraints (zero faculty double-booking, zero classroom double-booking, zero section double-booking).
- Schedule continuous two-period laboratory sessions in verified computer labs without fragmentation.

#### Objective 2: Intelligent Workload Distribution and Pedagogical Quality
- Distribute faculty teaching load evenly across the working day, establishing a target of 4 teaching sessions per faculty member per day (2 Morning / 2 Afternoon).
- Restrict subject repetition to a maximum of 2 occurrences per class per day, preventing cognitive fatigue among students.
- Enforce mixed and balanced scheduling patterns to prevent monotonous, identical subject sequences across consecutive weekdays.

#### Objective 3: Resilient Institutional Excel Ingestion
- Accept official departmental Excel workbooks (`.xlsx`, `.xls`) without requiring complex restructuring or manual data pre-cleaning.
- Tolerate and resolve spreadsheet formula errors (specifically Excel `#NAME?` errors in course title and particulars columns).
- Match semester, class-section, course, and faculty entities against live database records, marking unmapped faculty short codes (e.g., `AY`, `LI`, `MATHS/STAT`) as `PENDING_MAPPING` without inventing synthetic accounts.

#### Objective 4: Scoped Publishing and Data Integrity
- Enforce transactional safety during timetable publication: publishing a schedule for a specific academic session (e.g., `EVEN SEM 2025-26`) must never delete, modify, or overwrite timetables from prior or concurrent semesters.
- Maintain draft state persistence across browser reloads so administrators can inspect, modify, and validate draft timetables across multiple work sessions.

#### Objective 5: Real-Time Departmental Visibility and Agile Substitutions
- Provide the Dean and HOD with real-time intelligence on which lectures are actively in session, which faculty are teaching, and which classrooms/labs are vacant.
- Enable immediate identification of qualified, available substitute faculty during instructor absence and notify involved parties in real time via Server-Sent Events (SSE).

---

### 3. Academic Scheduling Constraints Specification

The Campus Synq scheduling engine enforces a hierarchical constraint architecture consisting of **Hard Invariants** (which must never be violated under any circumstance) and **Soft Optimization Goals** (which guide candidate scoring):

| Constraint Identifier | Constraint Classification | Rule Description | Enforcement Location |
|---|---|---|---|
| **C-HARD-01** | Hard Invariant | **Zero Faculty Collisions**: A faculty member cannot be scheduled in more than one class section at the same day and period. | `timetableGeneratorService.js` (occupancy map & candidate filter) |
| **C-HARD-02** | Hard Invariant | **Zero Venue Collisions**: A classroom or laboratory cannot host more than one class section at the same day and period (unless explicitly marked as a combined class). | `timetableGeneratorService.js` (room occupancy map) |
| **C-HARD-03** | Hard Invariant | **Zero Section Collisions**: A student class section cannot have more than one subject scheduled in the same period. | `timetableGeneratorService.js` (section occupancy map) |
| **C-HARD-04** | Hard Invariant | **Laboratory Continuity**: Practical laboratory courses requiring 2 continuous periods must be allocated consecutive periods within the same day without an intervening class. | `findConsecutivePairs()` in generator service |
| **C-HARD-05** | Hard Invariant | **Venue Compatibility**: Theory courses must be assigned to Classrooms; practical laboratory courses must be assigned exclusively to Computer Labs. | `generateCandidatesForReq()` venue pool filtering |
| **C-HARD-06** | Hard Invariant | **Saturday Half-Day Restriction**: Teaching periods on Saturday are strictly restricted to Periods P1, P2, and P3 only (maximum 3 periods per section). | `validateDraftSchedule()` Saturday period check |
| **C-HARD-07** | Hard Invariant | **Daily Faculty Cap**: Individual faculty members cannot be scheduled for more than 4 teaching sessions in a single working day. | `generateCandidatesForReq()` daily load check |
| **C-HARD-08** | Hard Invariant | **Subject Daily Limit**: A subject cannot appear more than twice in the same class section on a single working day (continuous 2-period lab counts as 1 session). | `generateCandidatesForReq()` and `validateDraftSchedule()` |
| **C-SOFT-01** | Soft Preference | **Morning/Afternoon Balance**: Faculty workload should ideally achieve 2 Morning sessions (before 1:00 PM) and 2 Afternoon sessions (after 1:00 PM). | `scoreCandidate()` LCV heuristic |
| **C-SOFT-02** | Soft Preference | **Subject Repetition Preference**: 1 occurrence per day is preferred; 2 occurrences are permitted only when weekly credits require it. | `scoreCandidate()` penalty scoring |
| **C-SOFT-03** | Soft Preference | **Varied Daily Sequences**: Classes should not follow identical subject sequences across consecutive days. | `scoreCandidate()` sequence history penalty |
| **C-SOFT-04** | Soft Preference | **Combined Class Synchronization**: Shared lectures between two sections (e.g., MCA A and MCA B) should be co-scheduled in the same room with the same faculty. | `solveCSP()` combined classes optimization |

---

### 4. Project Scope Matrix

```mermaid
flowchart LR
    subgraph IN_SCOPE["In-Scope (Fully Implemented)"]
        direction TB
        IS1["Admin Master Data Management"]
        IS2["Excel Preset Parsing & Fuzzy Matcher"]
        IS3["Multi-Class CSP Timetable Generator"]
        IS4["Interactive Slot Editing & Conflict Audit"]
        IS5["Scoped Publishing Engine"]
        IS6["Dean Real-Time Live Oversight Portal"]
        IS7["Instant Faculty Substitution Workflow"]
        IS8["Unified Smart Academic Search"]
        IS9["Faculty Portal & PDFKit Timetable Export"]
        IS10["Native Browser Landscape Print Styling"]
    end

    subgraph OUT_SCOPE["Out-of-Scope (Future Enhancements)"]
        direction TB
        OS1["Student Portal Interactive Dashboard"]
        OS2["Mobile Native Applications (iOS / Android)"]
        OS3["Automated SMS / Push Gateway Integration"]
        OS4["Multi-Department Campus Cross-Scheduling"]
        OS5["Biometric Classroom Attendance Hardware"]
        OS6["Genetic Algorithm / Simplex LP Scheduling"]
    end
```

#### Detailed In-Scope Verification
- **Institutional Master Data**: Full CRUD operations with soft status management (`ACTIVE`/`INACTIVE`) and bulk deletion across Semesters, Class Sections, Subjects, Classrooms, Labs, Auditoriums, Periods, and Faculty.
- **Excel Timetable Generator**: Upload of institutional workbooks, parsing via SheetJS, resolution of formula errors, remapping of ambiguous records, conflict-free generation, draft slot editing, and safe publishing.
- **Dean Portal**: Real-time live status widgets, interactive campus map / room directory, free room locator, class directory, faculty search, and substitute teacher reassignment with live SSE updates.
- **Faculty Portal**: Personal timetable grid, today's schedule spotlight, substitution management, and server-side PDF stream generation with verification footers.

#### Explicit Out-of-Scope Elements
1. **Dedicated Student Portal Frontend**: While the database and authorization models include definitions for `STUDENT`, the frontend UI currently focuses on the Admin, Dean, and Faculty user personas.
2. **Hardware Attendance Terminals**: Campus Synq does not interface directly with physical RFID or biometric door locks; room status is derived from published timetables and active substitutions.
3. **Cross-Department Shared Venues**: The current engine is scoped to the Computer Science Department (PG & UG programs) and does not arbitrate venue contention across independent external faculties (e.g., Humanities, Law).

---

### 5. Non-Functional Requirements & Engineering Standards

- **Performance**: Multi-class generation across 12 class sections (over 330 teaching slots) completes in under **3.5 seconds**. Single class generation completes in under **300 milliseconds**.
- **Deterministic Scheduling**: Timetable generation produces reproducible schedules without uncontrolled random seeds.
- **Data Protection**: Strict separation of concerns; no plaintext passwords stored in the database (`bcryptjs` hashing with salt factor 10); JWT authentication tokens signed with HMAC-SHA256.
- **Zero Data Loss Guarantee**: Unrelated academic semesters are never dropped or mutated when publishing a new semester schedule.

