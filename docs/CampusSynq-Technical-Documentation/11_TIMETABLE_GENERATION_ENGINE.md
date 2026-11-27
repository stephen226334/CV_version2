# Campus Synq — Timetable Generation Engine
## 11_TIMETABLE_GENERATION_ENGINE.md

---

### 1. Engine Mission and Architecture

The **Campus Synq Timetable Generation Engine** is an advanced, deterministic academic scheduling system that transforms unstructured departmental course allocations into mathematically verified, conflict-free weekly timetables.

The engine executes in three coordinated phases:
1. **Extraction & Harmonization**: Parses institutional spreadsheets, handles formula errors, matches entities against live database records, and constructs academic requirements.
2. **Combinatorial Constraint Solving**: Executes a Constraint Satisfaction Problem (CSP) solver utilizing Minimum Remaining Values (MRV) variable ordering, forward checking, and Least Constraining Value (LCV) heuristic scoring.
3. **Auditing, Editing & Safe Persistence**: Verifies draft schedules against pedagogical rules, provides an interactive slot editor, and atomically publishes schedules without overwriting unrelated data.

```mermaid
flowchart TD
    subgraph INGESTION["Phase 1: Ingestion & Extraction"]
        A[Excel Workbook Buffer] --> B[excelTimetableParser.js]
        B --> C[Detects Headers & Inspects Worksheets]
        C --> D[Extracts Class, Course, Hours, Faculty]
        D --> E{Formula Errors?}
        E -->|#NAME? Detected| F[Per-Row Particulars Resolution]
        E -->|Valid| G[Construct Raw Course Requirements]
        F --> G
        G --> H[excelTimetableService.js: matchParsedRows]
        H --> I[Catalog Entity Matching & Short Code Preservation]
    end

    subgraph SOLVER["Phase 2: CSP Scheduling Core"]
        I --> J[timetableGeneratorService.js]
        J --> K[Build Global Occupancy Maps]
        K --> L[Group by Semester & Class Section]
        L --> M[findConsecutivePairs: Practical Lab Continuity]
        M --> N[MRV Variable Ordering: Hardest Subjects First]
        N --> O[generateCandidatesForReq & Forward Checking]
        O --> P[scoreCandidate: LCV Heuristics & Workload Balance]
        P --> Q[verifyMultiClassLookAheadFeasibility]
        Q -->|Feasible Slot| R[Assign Slot & Recurse]
        Q -->|Dead End| S[Backtrack & Try Next Candidate]
        S -.-> P
        R --> T[Conflict-Free Multi-Class Schedule]
    end

    subgraph AUDIT_PUBLISH["Phase 3: Audit, Review & Publish"]
        T --> U[validateDraftSchedule]
        U --> V[Faculty Workload Audit: Target 4 Sessions]
        U --> W[Subject Repetition Audit: Max 2 / Day]
        U --> X[Pattern Check: Repetitive Sequences]
        V & W & X --> Y[Interactive UI Class Cards & Slot Editor]
        Y --> Z[publishSessionsSafely: Atomic Scoped Write]
    end
```

---

### 2. Ingestion, Parsing, and Formula Recovery

#### A. Multi-Sheet Inspection & Institutional Header Detection
Departmental workbooks frequently contain multiple worksheets (e.g., `course alloatim`, `Workload Summary`, `Faculty Requirements`). The parser (`excelTimetableParser.js`) scans sheet metadata to identify the primary allocation worksheet:
- Checks sheet names against known patterns (`/alloat|workload|course|allocation/i`).
- Scans the first 10 rows for institutional titles (e.g., `"DEPARTMENT OF COMPUTER SCIENCE (PG)"`, `"EVEN SEM 2025-26"`).
- Automatically identifies header rows by detecting core keyword columns (`Batch`, `Course Name`, `Particulars`, `Theory`, `Practicals`, `Total Hours`, `Faculty`).

#### B. Resolving the Excel `#NAME?` Formula Issue
In institutional workbooks (such as `1 DRAFT WORKLOAD.xlsx`), Column B displays `#NAME?` because an Excel formula references an uninstalled add-in or unsupported macro function.
- **Handling Strategy**: The parser never discards or silences `#NAME?` rows. It checks cell formula strings (`cell.f`) and error codes (`cell.t === 'e'`).
- **Data Recovery**: Because the `#NAME?` column typically attempts to mirror the Course Title or Particulars column, the parser reads the underlying course name from Column C/D (`Particulars` or `Course Name`) and recovers the complete academic record without data loss.

#### C. Preserving Faculty Short Codes (`PENDING_MAPPING`)
Official workbooks frequently use short-form codes (e.g., `AY`, `LI`, `MY`, `X3`, `MATHS/STAT`) rather than full faculty names.
- **Strict Anti-Fabrication Rule**: The engine **never** invents synthetic faculty accounts or arbitrarily guesses names.
- Unmatched short codes are tagged with `facultyStatus: 'PENDING_MAPPING'` and preserved on draft entries via `facultyCode: 'AY'`.
- The solver treats short codes as distinct scheduling entities, preventing schedule collisions for that code across sections while allowing administrators to link real faculty profiles prior to final publishing.

---

### 3. Constraints, Domains, and Scheduling Invariants

#### A. Period Window & Timing Window Retrieval
The engine queries `ClassTimingConfig` for the target semester and section. If an explicit configuration exists, periods are filtered to match the timing window:
- **1st Year Postgraduates**: 9:30 AM to 3:30 PM window.
- **2nd Year Postgraduates**: 10:00 AM to 4:30 PM window with dedicated 30-minute break interval.
- **Saturday Half-Day Rule**: Saturday teaching periods are restricted to Periods P1, P2, and P3 only (maximum 3 periods per section).

#### B. Practical Laboratory Continuity (`findConsecutivePairs`)
Practical laboratory courses require 2 continuous contact periods (e.g., 100 minutes of uninterrupted laboratory programming).
- The helper `findConsecutivePairs(sortedPeriods)` scans active periods on each weekday.
- It identifies valid adjacent pairs $(P_i, P_{i+1})$ where:
  1. $P_i$ and $P_{i+1}$ occur on the same day.
  2. No institutional break period intervenes between them.
  3. Both periods fall within the academic timing window.
- Practical sessions are allocated as unified atomic pairs; if either period in the pair is blocked, the candidate pair is rejected.

#### C. Venue Compatibility
- **Theory Subjects**: Assigned to lecture halls and classrooms (`Classroom.find({ status: 'ACTIVE' })`).
- **Practical Subjects**: Assigned exclusively to computer laboratories (`Lab.find({ status: 'ACTIVE' })`).
- If an institution defines specific venue capacities, candidates are filtered to ensure venue capacity meets or exceeds class section enrollment.

---

### 4. Advanced Heuristic Rules Implemented

#### RULE 1: Faculty Daily Workload Target (4 Sessions: 2 Morning / 2 Afternoon)
- **Morning vs Afternoon Classification**:
  `isMorningPeriod(period)` determines period classification: periods starting before 1:00 PM (780 minutes from midnight) or with `order <= 4` are **Morning**; periods starting at or after 1:00 PM are **Afternoon**.
- **Target Workload Distribution**:
  The solver aims for 4 teaching sessions per faculty member per day: 2 Morning and 2 Afternoon.
- **Feasibility-Aware Allocation**:
  If a faculty member's total course load is insufficient to reach 4 sessions daily (e.g., teaching only 6 hours weekly), the engine allocates valid sessions without fabricating artificial sessions. The validation engine reports the actual distribution and details the remaining deficit against the daily target.
- **Hard Daily Cap**:
  Individual mapped faculty members are blocked from receiving more than 4 teaching sessions in a single working day (`FACULTY_EXCEEDS_DAILY_LIMIT`).

#### RULE 2: Subject Daily Repetition Restriction ($\le 2$ Occurrences)
- A subject must not appear more than twice in the same class section on a single working day.
- **Preference**: 1 occurrence per day is preferred where the academic calendar permits.
- **Cap**: 2 occurrences are permitted when weekly contact hours require it.
- **Block**: 3 or more occurrences on the same day are strictly blocked (`SUBJECT_EXCEEDS_DAILY_LIMIT`).
- **Practical Distinction**: A 2-period continuous laboratory session is treated as **one** continuous laboratory session occurrence.

#### RULE 3: Mixed and Balanced Timetable Allocation
- The solver penalizes repetitive scheduling patterns across days (e.g., scheduling Python $\rightarrow$ DBMS $\rightarrow$ OS in identical period slots every weekday).
- Candidate scoring adds penalties if a subject is assigned the same period index on multiple days or repeats an identical 2-subject sequence from another weekday.
- The validation engine scans all weekdays and surfaces a `REPETITIVE_DAILY_PATTERN` warning if identical 3+ subject sequences appear on two or more days.

---

### 5. Multi-Class Coordinated Scope Planning

In collegiate environments, scheduling class sections independently in isolation fails because early sections consume scarce computer labs or shared senior professors, starving later sections.

Campus Synq implements **Global Coordinated Scope Planning** (`generateGlobalPlanForScope`):
1. **Global Occupancy Initialization**:
   Maintains three global bitsets/sets:
   - `occupancy.facultyBusy`: `${day}|${periodId}|${facultyId}`
   - `occupancy.roomBusy`: `${day}|${periodId}|${roomId}`
   - `occupancy.sectionBusy`: `${day}|${periodId}|${sectionId}`
2. **Degree Heuristic Section Ordering**:
   Sections sharing the highest number of cross-departmental or multi-subject faculty are scheduled first.
3. **Multi-Class Look-Ahead Verification (`verifyMultiClassLookAheadFeasibility`)**:
   Before committing a tentative slot in Section A, the engine verifies that the candidate does not completely exhaust available domains for downstream sections sharing the same faculty or computer labs. If starvation is detected, the candidate is pruned immediately.

---

### 6. Interactive Slot Editing & Conflict Validation

Administrators can inspect and adjust generated schedules in the UI before publishing:
1. The admin clicks an allocated slot in the visual matrix.
2. A modal allows changing the day, period, room, or instructor.
3. Upon submitting, `POST /api/v1/admin/excel-timetable/jobs/:id/save-section` calls `validateDraftSchedule()`.
4. If the edit introduces a hard conflict (e.g., moving an instructor into a period where they already teach Section B), the request is rejected with `400 Bad Request` and detailed diagnostics:
   ```json
   {
     "success": false,
     "message": "Faculty member is already scheduled in another class during P2 on Monday.",
     "validation": {
       "hasConflicts": true,
       "conflicts": [
         {
           "type": "FACULTY_CONFLICT",
           "severity": "ERROR",
           "message": "Faculty Dr. Kumar is already scheduled in MCA B during P2 on Monday.",
           "day": "Monday",
           "period": "..."
         }
       ]
     }
   }
   ```
5. If the edit is conflict-free, the draft entry is committed to `TimetableGenerationSession` and the class card status updates in real time.

---

### 7. Scoped Publishing Safety

When the administrator or Dean clicks **Publish**:
1. `validateEntireSessionScope()` verifies that all queued class sections are completed and free of hard conflicts.
2. `publishSessionsSafely()` executes an atomic database operation:
   - Queries `TimetableEntry` strictly matching the session's `semester` and target `section` IDs.
   - Deletes prior active entries for those specific sections.
   - Inserts all validated draft entries with `status: 'ACTIVE'`, `academicYear`, and complete `roomDetails`.
   - Leaves all other academic years and semesters completely intact.
3. Updates `ExcelTimetableJob` status to `'PUBLISHED'` and records `publishedAt`.
4. Emits `TIMETABLE_PUBLISHED` on the academic event bus, broadcasting the update to Dean and Faculty portals via Server-Sent Events.

