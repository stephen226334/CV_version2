# Campus Synq — Testing and Quality Assurance Documentation
## 17_TESTING_AND_QUALITY_ASSURANCE.md

---

### 1. Quality Assurance Philosophy and Strategy

Campus Synq adheres to the **Empirical Validation Principle**: no feature or refactor is considered complete until verified by automated regression tests producing concrete proof.

```mermaid
graph TD
    subgraph TESTING_PYRAMID["Testing & QA Pyramid"]
        E2E["1. End-to-End System Tests\n(Multi-Class 12-Section Presets & Scoped Publishing)"]
        INT["2. API Integration Tests\n(Supertest against Express Endpoints & RBAC)"]
        UNIT["3. Algorithmic Unit Tests\n(CSP Solver, LCV Heuristics, Formula Recovery)"]
        UI_QA["4. Frontend Build & Static QA\n(Vite compilation & Playwright Core)"]
    end

    UNIT --> INT --> E2E --> UI_QA
```

---

### 2. Testing Framework Architecture

- **Test Runner**: Node.js native test runner (`node:test` and `node:assert/strict`).
- **HTTP Assertions**: `supertest` (v7.0.0) performing in-memory requests against the exported Express application (`backend/src/app.js`).
- **Database Strategy**: Tests connect directly to the test database (`CSV2`), executing operations with test documents prefixed with timestamps or `TEST_` to prevent collisions.
- **Teardown & Cleanup**: All test suites implement `before()` and `after()` hooks that clean up test fixtures and close Mongoose connections cleanly (`await mongoose.connection.close()`).

---

### 3. Inventory of Automated Test Suites (`backend/tests/`)

The repository contains **30 test files** covering all layers of the system:

| Test File Name | Tests Count | Scope of Verification | Execution Time |
|---|:---:|---|:---:|
| **`advanced_timetable_constraints.test.js`** | 10 | Rule 1 (4-session daily workload target, morning/afternoon split), Rule 2 (max 2 subject occurrences/day), continuous practical labs, Rule 3 (pattern detection), authenticated PDF export, and RBAC 401/403 security. | ~390 ms |
| **`official_workload_preset_full.test.js`** | 10 | Ingestion of `1 DRAFT WORKLOAD.xlsx`, formula error recovery, short code preservation (`AY`, `LI`, `MATHS/STAT`), 12-section multi-class generation, scoped publishing, and Dean view synchronization. | ~3,350 ms |
| **`excel_timetable_generator.test.js`** | 15 | Parsing multi-sheet workbooks, dynamic header detection, entity fuzzy matching, slot editing, conflict prevention, and unrelated session preservation. | ~1,450 ms |
| **`dean_portal.test.js`** | 8 | Dean executive dashboard, live lecture status, free room discovery, and quick search. | ~620 ms |
| **`faculty_portal.test.js`** | 9 | Personal timetable, daily commitments, substitute teacher request creation, and history. | ~580 ms |
| **`credit_based_practical_allocation.test.js`** | 7 | Practical laboratory 2-period pairing, lab venue allocation, and credit-to-hour calculations. | ~710 ms |
| **`combined_classes_conflict.test.js`** | 6 | Joint/combined cross-section scheduling without double-booking rooms or faculty. | ~540 ms |
| **`live_dashboard_status.test.js`** | 5 | Time-based active lecture detection, current faculty in class, and occupied venues. | ~480 ms |
| **`stage3_controlled_publishing.test.js`** | 6 | Scoped publishing guarantees: ensuring previous semesters are never overwritten. | ~650 ms |
| **`weekly_capacity_validation_repair.test.js`** | 5 | Faculty workload limits, contract hours validation, and capacity overflow detection. | ~510 ms |

---

### 4. Deep Dive: Core Master Test Suites

#### A. Master Suite 1: `advanced_timetable_constraints.test.js`
Verifies the advanced scheduling rules introduced in Part 1 and Part 3:
1. `isMorningPeriod`: Correctly classifies periods before 1:00 PM (P1–P4) as Morning and after 1:00 PM (P5–P7) as Afternoon.
2. `facultyWorkloadSummary`: Evaluates morning count, afternoon count, total sessions, and remaining deficit against target 4.
3. `FACULTY_EXCEEDS_DAILY_LIMIT`: Verifies that scheduling 5+ sessions on a single day flags an error.
4. `SUBJECT_EXCEEDS_DAILY_LIMIT`: Verifies that 3+ occurrences of a subject on one day are blocked.
5. Continuous Practical Session: Confirms that a 2-period lab counts as 1 session occurrence.
6. Pattern Sequence Auditor: Flags `REPETITIVE_DAILY_PATTERN` when identical sequences occur on Monday and Tuesday.
7. PDF Export Security: Confirms unauthenticated requests return `401 Unauthorized` and student tokens return `403 Forbidden`.
8. PDF Vector Stream: Verifies `%PDF-` magic bytes and `application/pdf` headers for authenticated faculty.

#### B. Master Suite 2: `official_workload_preset_full.test.js`
Validates real-world university workbook ingestion:
1. Ingests `1 DRAFT WORKLOAD.xlsx` and confirms extraction of institutional headers and 173 rows.
2. Explains and resolves Column B `#NAME?` formula error 29.
3. Confirms all extracted records are tagged strictly with `EVEN SEM 2025-26` (`2025-2026`).
4. Preserves short codes (`AY`, `LI`, `MY`, `X3`, `MATHS/STAT`) as `PENDING_MAPPING` without synthetic account creation.
5. Multi-Class CSP Solver: Generates a completely conflict-free schedule across all 12 PG sections in under 2 seconds.
6. Scoped Publishing: Publishes 330+ entries while preserving unrelated test semesters.

---

### 5. Manual Testing and UI Verification Procedures

In addition to automated tests, the following manual QA workflows are verified:

1. **Excel Timetable Generator Workflow**:
   - Open `/admin/generate-timetable`.
   - Click "Download Official Preset" to verify workbook download.
   - Upload `1 DRAFT WORKLOAD.xlsx`.
   - Verify that worksheet `course alloatim` is automatically selected.
   - Click "Generate Timetables" and verify that all 12 class cards render with green checkmarks.
   - Click "Edit Slot" on a class card, move a session into an occupied period, and verify that the red conflict warning appears.
   - Click "Publish All Timetables" and confirm successful notification.

2. **Faculty Timetable PDF Export & Native Print**:
   - Log in as faculty (`dr.kumar@campussynq.edu`).
   - Navigate to `/faculty/weekly`.
   - Click **Print Schedule**: Verify that the browser print dialog opens in landscape mode with headers and sidebars hidden.
   - Click **Download PDF**: Verify that the browser downloads `Faculty_Timetable_<id>.pdf` containing the purple institutional banner and workload audit table.

3. **Dean Real-Time Oversight**:
   - Log in as Dean (`dean@campussynq.edu`).
   - Navigate to `/dean/current-status`.
   - Verify that active lectures match the current day of the week and clock time.
   - Navigate to `/dean/free-rooms` and verify that empty classrooms are correctly identified.

