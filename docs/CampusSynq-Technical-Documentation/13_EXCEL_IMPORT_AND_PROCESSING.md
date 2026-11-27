# Campus Synq — Excel Import and Processing Documentation
## 13_EXCEL_IMPORT_AND_PROCESSING.md

---

### 1. Ingestion Pipeline Architecture

The Excel-driven timetable workflow is designed to ingest real-world university spreadsheets without requiring administrative staff to manually reformat data into artificial templates. The pipeline processes uploaded workbooks in memory, handles formula errors, resolves ambiguities through fuzzy database matching, and preserves official short-form codes.

```mermaid
flowchart TD
    A[Admin Uploads .xlsx / .xls] --> B[Multer Memory Buffer]
    B --> C[excelTimetableParser.js: parseWorkbookBuffer]
    C --> D[Identify Target Worksheet & Headers]
    D --> E[Inspect Merged Cells & Format Structures]
    E --> F[Row-by-Row Extraction]
    F --> G{Is Cell an Error?}
    G -->|Yes: #NAME? Formula Error| H[Resolve from Course Particulars Column]
    G -->|No: Valid Value| I[Extract Course, Hours, & Faculty Code]
    H --> I
    I --> J[excelTimetableService.js: matchParsedRows]
    J --> K[Fuzzy Catalog Resolution]
    K --> L{Is Entity Matched?}
    L -->|Matched Cleanly| M[Tag as MATCHED]
    L -->|Short Code (AY, LI, etc.)| N[Tag as PENDING_MAPPING]
    L -->|Ambiguous / Missing| O[Tag as UNMATCHED / AMBIGUOUS]
    M & N & O --> P[Persist in ExcelTimetableJob]
    P --> Q[Render Interactive UI Match Preview & Remap Modal]
```

---

### 2. Supported Spreadsheet Formats and Presets

Campus Synq provides native support for two distinct spreadsheet structures:

#### Preset Structure A: Official PG Institutional Preset (`1 DRAFT WORKLOAD.xlsx`)
Based on the real-world workload document from the **Department of Computer Science (PG)** for `EVEN SEM 2025-26`:
- **Target Worksheet**: `course alloatim` (or worksheets matching `/alloat|workload|course/i`).
- **Institutional Header**: Rows 1–4 contain departmental headers, date (`25/10/2025`), and term indicators.
- **Physical Column Structure**:
  - `Batch`: Cohort name (e.g., `MCA`, `MSc CS`, `MSc DS`).
  - `#NAME?` (Column B): Formula error column intended for Course Particulars.
  - `Course Name`: Formal course designation.
  - `Particulars`: Detailed subject description.
  - `Theory`: Weekly theory contact hours (numeric).
  - `Practicals`: Weekly laboratory contact hours (numeric).
  - `Total Hours`: Sum of theory and practical contact hours.
  - `Faculty`: Faculty full name or departmental short-form code.

#### Preset Structure B: Standard 4-Column Academic Preset
A clean four-column workbook for standard cross-departmental imports:
- `Class`: Class or section name (e.g., `MSc CS A`, `MCA B`).
- `Semester`: Semester number or label (e.g., `1`, `Semester 2`, `IV`).
- `Subjects Names`: Course name or code (e.g., `Database Management Systems`).
- `Faculties`: Assigned instructor name or faculty ID.

---

### 3. Investigation and Resolution of Excel `#NAME?` Errors

#### The Root Cause
In official departmental spreadsheets (such as `1 DRAFT WORKLOAD.xlsx`), Column B displays the cell error value `#NAME?`.
- **Underlying Reason**: In the original spreadsheet, Column B was written with an Excel formula (e.g., `=_xlfn.CONCAT(...)` or custom departmental add-in macro) that is not supported or missing its referenced library.
- In SheetJS, this produces a cell type of `e` (error) with error code `29` (`#NAME?`).

#### The Campus Synq Resolution Strategy
Many commercial tools crash or discard rows containing formula errors. Campus Synq implements a resilient recovery strategy:
1. The parser inspects `cell.t` and `cell.v`.
2. When `#NAME?` is detected, it does **not** discard the row.
3. It checks the adjacent Column C and Column D (`Particulars` and `Course Name`), where the plain-text title of the subject resides uncorrupted.
4. It extracts the course title from the populated string column, restoring the full academic assignment without loss of information.

---

### 4. Faculty Short Codes and Anti-Fabrication Rule

Institutional workbooks frequently assign teaching duties using short-form staff initials or departmental pool abbreviations rather than full names:

| Short Code | Context / Meaning in Department | Engine Handling |
|---|---|---|
| **`AY`** | Faculty staff initials | Tagged `PENDING_MAPPING`; preserved on entries as `facultyCode: 'AY'`. |
| **`LI`** | Faculty staff initials | Tagged `PENDING_MAPPING`; preserved on entries as `facultyCode: 'LI'`. |
| **`MY`** | Faculty staff initials | Tagged `PENDING_MAPPING`; preserved on entries as `facultyCode: 'MY'`. |
| **`X3`** | Visiting / Guest faculty placeholder | Tagged `PENDING_MAPPING`; preserved on entries as `facultyCode: 'X3'`. |
| **`MATHS/STAT`** | External Mathematics & Statistics pool | Tagged `PENDING_MAPPING`; treated as shared departmental resource. |

#### Strict Anti-Fabrication Guarantee
The parser and matcher adhere to an absolute data integrity rule:
- **No Synthetic Records**: The system never manufactures fake faculty accounts (e.g., creating a user named "Mr. AY").
- **Preserved Collision Isolation**: Short codes are tracked in occupancy maps as `CODE:AY`. This ensures that even before an administrator maps `AY` to a permanent staff profile, the solver guarantees that `AY` is never double-booked in two classes at the same time.

---

### 5. Fuzzy Database Matching Algorithms

Parsed spreadsheet rows are matched against live MongoDB collections in `excelTimetableService.js`:

#### A. Class Section Matching (`matchSection`)
- Normalizes class section strings by stripping boilerplate keywords (`section`, `class`, `batch`).
- Resolves standard academic abbreviations:
  - `"M.Sc."` or `"M Sc"` $\rightarrow$ `"msc"`.
  - `"Computer Science"` $\rightarrow$ `"cs"`.
  - `"Data Science"` $\rightarrow$ `"ds"`.
- Extracts section letters (`A`, `B`, `C`, `D`) and matches against class sections within the active semester.

#### B. Course Subject Matching (`matchSubject`)
- Strips punctuation and whitespace.
- First searches within the target semester catalog.
- If not found, searches cross-semester catalogs to detect if a subject was entered under an incorrect semester label (`SEMESTER_MISMATCH`).

#### C. Faculty Matching (`matchFaculty`)
- Strips academic titles (`Dr.`, `Prof.`, `Professor`, `Mr.`, `Mrs.`, `Ms.`).
- Strips generic institutional descriptors (`faculty`, `staff`, `teacher`, `instructor`, `lecturer`) to prevent strings like `"Guest Faculty"` from falsely matching users whose surname happens to be "Faculty".
- Executes exact matching against `facultyId` and `fullName`.
- If no exact match exists, evaluates token-based surname matching, requiring that first initials or additional tokens overlap to prevent accidental misattribution.
- Detects short codes ($\le 5$ characters or uppercase patterns like `MATHS/STAT`) and assigns status `PENDING_MAPPING`.

---

### 6. Interactive Remapping and State Persistence

When an uploaded workbook contains unmatched rows (e.g., a newly introduced course not yet entered into the subject catalog):
1. The backend responds with `status: 'PARSED'` and includes `stats.unmatchedRows`.
2. The frontend (`GenerateTimetablePage.jsx`) highlights unmapped rows in yellow and displays a **Remap Entity Modal**.
3. The administrator selects the correct database record from a searchable dropdown.
4. The client issues `PUT /api/v1/admin/excel-timetable/jobs/:id/rows` with the corrected mappings.
5. The job updates atomically, recalculates validation status, and unlocks the **Generate Timetables** action.

```mermaid
sequenceDiagram
    actor Admin as Administrator
    participant UI as GenerateTimetablePage.jsx
    participant API as /api/v1/admin/excel-timetable
    participant Service as excelTimetableService.js
    participant DB as MongoDB (ExcelTimetableJob)

    Admin->>UI: Drops '1 DRAFT WORKLOAD.xlsx'
    UI->>API: POST /parse (Multipart Form-Data)
    API->>Service: parseWorkbookBuffer() & matchParsedRows()
    Service->>DB: Create ExcelTimetableJob (status: 'PARSED')
    DB-->>API: Job document with rows and validation stats
    API-->>UI: 200 OK { job, catalogs }
    UI-->>Admin: Displays worksheet preview & detected PG preset
    alt Has Unmatched Courses
        Admin->>UI: Selects correct subject from Remap Modal
        UI->>API: PUT /jobs/:id/rows { rows: updatedRows }
        API->>DB: Save updated mappings
        DB-->>API: Updated job state
        API-->>UI: 200 OK (Validation unlocked)
    end
    Admin->>UI: Clicks 'Generate Timetables'
    UI->>API: POST /jobs/:id/generate
    API->>Service: Execute CSP Solver across all sections
    Service->>DB: Save TimetableGenerationSession drafts
    API-->>UI: 200 OK { classCards, conflictReport }
    UI-->>Admin: Renders multi-class timetable preview cards
```

