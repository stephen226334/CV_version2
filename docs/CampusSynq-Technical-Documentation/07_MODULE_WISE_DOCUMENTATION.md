# Campus Synq — Module-Wise Functional Documentation
## 07_MODULE_WISE_DOCUMENTATION.md

---

### 1. Master Module Inventory

Campus Synq is partitioned into 17 cohesive functional modules spanning administrative governance, intelligent scheduling, departmental oversight, and personal academic coordination:

```mermaid
graph TD
    subgraph ADMIN_MODULES["Administrative & Academic Setup Modules"]
        M1["1. Authentication & Session Management"]
        M2["2. Admin Metrics Dashboard"]
        M3["3. Academic Session & Semester Management"]
        M4["4. Class Section & Batch Management"]
        M5["5. Subject & Course Catalog Management"]
        M6["6. Venues Management (Rooms, Labs, Halls)"]
        M7["7. Faculty Profile & Credential Management"]
        M8["8. Period Master & Timing Window Configuration"]
    end

    subgraph ENGINE_MODULES["Core Scheduling & Generation Modules"]
        M9["9. Faculty Assignment & Workload Configuration"]
        M10["10. Excel Ingestion & Formula Parser"]
        M11["11. Multi-Class CSP Timetable Generator"]
        M12["12. Interactive Timetable Slot Editor"]
        M13["13. Timetable Conflict Validation Engine"]
        M14["14. Scoped Timetable Publishing Engine"]
    end

    subgraph PORTAL_MODULES["Departmental & Faculty Portals"]
        M15["15. Dean/HOD Real-Time Oversight Portal"]
        M16["16. Faculty Dashboard & A4 PDFKit Export"]
        M17["17. Substitution Management & Live SSE Updates"]
    end

    ADMIN_MODULES --> ENGINE_MODULES --> PORTAL_MODULES
```

---

### 2. Detailed Functional Breakdown of Modules

---

#### Module 1: Authentication and Session Management
- **Purpose**: Authenticates institutional users, signs cryptographically secure JWT tokens, enforces role-based routing, and manages session lifecycle.
- **Roles**: `ADMIN`, `DEAN`, `FACULTY`, `HOD_FACULTY`.
- **UI Components & Pages**:
  - `frontend/src/pages/auth/LoginPage.jsx` (Unified login with email/password).
  - `frontend/src/pages/dean/DeanLoginPage.jsx` (Deanery portal login).
  - `frontend/src/pages/auth/SignupPage.jsx` (Administrator registration).
  - `frontend/src/components/layout/ProtectedRoute.jsx` (Role-based route guard).
- **Backend Routes & Services**:
  - Routes: `POST /api/v1/auth/login`, `POST /api/v1/auth/signup`, `GET /api/v1/auth/me`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/status`.
  - Controller: `backend/src/controllers/authController.js`.
  - Utility: `backend/src/utils/jwt.js`.
- **Collections Involved**: `admins`, `faculties`.
- **Validation Rules**: Email must be valid format; password minimum 6 characters; account status must be `ACTIVE`.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 2: Admin Metrics Dashboard
- **Purpose**: Surfaces executive metrics across institutional assets (active semesters, total class sections, enrolled faculty, classroom/lab capacity, and published timetable stats).
- **Roles**: `ADMIN`.
- **UI Components & Pages**:
  - `frontend/src/pages/dashboard/DashboardPage.jsx`.
  - `frontend/src/components/common/StatCard.jsx`.
- **Backend Routes & Services**:
  - Route: `GET /api/v1/admin/dashboard/`.
  - Controller: `backend/src/controllers/adminDashboardController.js`.
- **Collections Involved**: `semesters`, `classSections`, `subjects`, `faculties`, `classrooms`, `labs`, `timetableEntries`.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 3: Academic Session & Semester Management
- **Purpose**: Manages institutional academic years (e.g., `2025-2026`) and semester terms (e.g., `Semester 1`, `EVEN SEM 2025-26`). Acts as the scoping anchor for timetables.
- **Roles**: `ADMIN`, `DEAN` (read-only).
- **UI Components & Pages**:
  - `frontend/src/pages/masterData/SemestersPage.jsx`.
  - `frontend/src/pages/dean/DeanSemestersPage.jsx`.
- **Backend Routes**:
  - `GET /api/v1/admin/semesters/`, `POST /api/v1/admin/semesters/`, `PUT /api/v1/admin/semesters/:id`, `DELETE /api/v1/admin/semesters/:id`, `DELETE /api/v1/admin/semesters/bulk`.
  - Controller: `backend/src/controllers/semesterController.js`.
- **Collections Involved**: `semesters`.
- **Business Logic**: Compound unique index `{ name: 1, academicYear: 1 }` prevents duplicate semester definitions.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 4: Class Section & Batch Management
- **Purpose**: Organizes students into distinct class cohorts (e.g., `MCA A`, `MCA B`, `MSc CS A`, `MSc DS`) bound to specific semesters.
- **Roles**: `ADMIN`, `DEAN` (read-only).
- **UI Components & Pages**:
  - `frontend/src/pages/masterData/ClassSectionsPage.jsx`.
  - `frontend/src/pages/dean/DeanSectionsPage.jsx`.
- **Backend Routes**:
  - `GET /api/v1/admin/class-sections/`, `POST /api/v1/admin/class-sections/`, `PUT /api/v1/admin/class-sections/:id`, `DELETE /api/v1/admin/class-sections/:id`.
  - Controller: `backend/src/controllers/classSectionController.js`.
- **Collections Involved**: `classSections`, `semesters`.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 5: Subject & Course Catalog Management
- **Purpose**: Maintains course metadata, credit weight, course category (`Theory` vs `Practical`), required venue type (`Classroom` vs `Lab`), and weekly teaching contact hours.
- **Roles**: `ADMIN`, `DEAN` (read-only).
- **UI Components & Pages**:
  - `frontend/src/pages/masterData/SubjectsPage.jsx`.
  - `frontend/src/pages/dean/DeanSubjectsPage.jsx`.
- **Backend Routes**:
  - `GET /api/v1/admin/subjects/`, `POST /api/v1/admin/subjects/`, `PUT /api/v1/admin/subjects/:id`, `DELETE /api/v1/admin/subjects/:id`.
  - Controller: `backend/src/controllers/subjectController.js`.
- **Collections Involved**: `subjects`, `semesters`.
- **Business Logic**: Unique course code (`code`); practical courses enforce `requiredVenueType: 'Lab'` and 2 contact periods per session.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 6: Venues Management (Classrooms, Labs, Auditoriums)
- **Purpose**: Manages the physical campus infrastructure available for instruction, recording room numbers, capacities, and venue classifications.
- **Roles**: `ADMIN`, `DEAN` (read-only).
- **UI Components & Pages**:
  - `frontend/src/pages/masterData/ClassroomsPage.jsx`, `LabsPage.jsx`, `AuditoriumsPage.jsx`.
  - Dean venues: `DeanClassroomsPage.jsx`, `DeanLabsPage.jsx`, `DeanAuditoriumsPage.jsx`.
- **Backend Routes**:
  - `/api/v1/admin/classrooms/*`, `/api/v1/admin/labs/*`, `/api/v1/admin/auditoriums/*`.
  - Controllers: `classroomController.js`, `labController.js`, `auditoriumController.js`.
- **Collections Involved**: `classrooms`, `labs`, `auditoriums`.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 7: Faculty Profile & Credential Management
- **Purpose**: Manages faculty records (names, staff IDs, designations, departments, contact info) and automatically generates and delivers temporary login credentials via email.
- **Roles**: `ADMIN`, `DEAN`.
- **UI Components & Pages**:
  - `frontend/src/pages/faculty/FacultyPage.jsx`.
  - `frontend/src/pages/dean/DeanFacultyPage.jsx`, `DeanFacultyDetailPage.jsx`.
- **Backend Routes**:
  - `GET /api/v1/admin/faculty/`, `POST /api/v1/admin/faculty/`, `PUT /api/v1/admin/faculty/:id`, `POST /api/v1/admin/faculty/:id/resend-credentials`.
  - Controller: `backend/src/controllers/facultyController.js`.
  - Service: `backend/src/services/facultyCredentialService.js`, `emailService.js`.
- **Collections Involved**: `faculties`.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 8: Period Master & Timing Window Configuration
- **Purpose**: Defines institutional daily bell schedules (start times, end times, period numbers P1–P7, order) and associates timing windows and break intervals with semesters.
- **Roles**: `ADMIN`.
- **UI Components & Pages**:
  - `frontend/src/pages/masterData/PeriodsPage.jsx`.
  - `frontend/src/pages/academic/ConfigureClassSubjectsPage.jsx`.
- **Backend Routes**:
  - `/api/v1/admin/periods/*`, `/api/v1/admin/class-timing-config/*`.
  - Controllers: `periodController.js`, `classTimingConfigController.js`.
- **Collections Involved**: `periods`, `classTimingConfigs`.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 9: Faculty Assignment & Workload Scheduling Foundation
- **Purpose**: Establishes formal course allocations linking an instructor, a course, a semester, and one or more class sections (including joint/combined cross-sections).
- **Roles**: `ADMIN`, `DEAN`.
- **UI Components & Pages**:
  - `frontend/src/pages/faculty/FacultyAssignmentsPage.jsx`.
- **Backend Routes**:
  - `/api/v1/admin/faculty-assignments/*`, `/api/v1/dean/faculty-assignments/*`.
  - Controller: `backend/src/controllers/facultyAssignmentController.js`.
  - Service: `backend/src/services/academicRulesService.js`.
- **Collections Involved**: `facultyAssignments`, `faculties`, `subjects`, `classSections`.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 10: Excel Ingestion and Formula Parser
- **Purpose**: Parses uploaded `.xlsx`/`.xls` workbooks, analyzes sheet headers, handles merged cells, recovers from formula errors (such as `#NAME?`), and matches entities against live database records.
- **Roles**: `ADMIN`, `DEAN`.
- **UI Components & Pages**:
  - `frontend/src/pages/timetable/GenerateTimetablePage.jsx` (Upload & Match step).
- **Backend Routes**:
  - `POST /api/v1/admin/excel-timetable/parse`, `GET /api/v1/admin/excel-timetable/latest`, `GET /api/v1/admin/excel-timetable/preset`.
  - Controller: `backend/src/controllers/excelTimetableController.js`.
  - Services: `backend/src/services/excelTimetableParser.js`, `excelTimetableService.js`.
- **Collections Involved**: `excelTimetableJobs`, `semesters`, `classSections`, `subjects`, `faculties`.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 11: Multi-Class CSP Timetable Generator
- **Purpose**: Flagship scheduling engine that executes a Constraint Satisfaction Problem (CSP) solver across all class sections simultaneously, allocating conflict-free slots.
- **Roles**: `ADMIN`, `DEAN`.
- **UI Components & Pages**:
  - `frontend/src/pages/timetable/GenerateTimetablePage.jsx` (Generate step).
- **Backend Routes**:
  - `POST /api/v1/admin/excel-timetable/jobs/:id/generate`, `POST /api/v1/admin/timetable-generator/generate-draft`.
  - Controller: `backend/src/controllers/excelTimetableController.js`.
  - Services: `backend/src/services/timetableGeneratorService.js`, `excelTimetableService.js`.
- **Collections Involved**: `excelTimetableJobs`, `timetableGenerationSessions`.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 12: Interactive Timetable Slot Editor
- **Purpose**: Allows administrators to review generated schedules on a visual weekly matrix, click individual slots to modify day, period, room, or instructor, and receive instant validation.
- **Roles**: `ADMIN`, `DEAN`.
- **UI Components & Pages**:
  - `frontend/src/pages/timetable/GenerateTimetablePage.jsx` (Slot modal and preview cards).
- **Backend Routes**:
  - `POST /api/v1/admin/excel-timetable/jobs/:id/save-section`.
  - Controller: `backend/src/controllers/excelTimetableController.js`.
  - Service: `backend/src/services/excelTimetableService.js`.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 13: Timetable Conflict Validation Engine
- **Purpose**: Performs comprehensive audit of candidate or edited schedules against hard constraints (room double-booking, faculty collisions, Saturday half-day rules) and soft heuristics.
- **Enforces**:
  - **Rule 1**: Faculty daily target of 4 sessions (2 Morning / 2 Afternoon) and hard cap at 4.
  - **Rule 2**: Subject repetition limit ($\le 2$ occurrences/day).
  - **Rule 3**: Repetitive sequence detection across days (`REPETITIVE_DAILY_PATTERN`).
- **Implementation Location**: `backend/src/services/timetableGeneratorService.js` (`validateDraftSchedule`).
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 14: Scoped Timetable Publishing Engine
- **Purpose**: Promotes validated draft schedules from `TimetableGenerationSession` to the live `TimetableEntry` collection, strictly scoping deletes to the published semester/sections.
- **Roles**: `ADMIN`, `DEAN`.
- **Backend Routes**:
  - `POST /api/v1/admin/excel-timetable/jobs/:id/publish`.
  - Service: `backend/src/services/excelTimetableService.js` (`publishSessionsSafely`).
- **Collections Involved**: `timetableEntries`, `timetableGenerationSessions`, `excelTimetableJobs`.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 15: Dean/HOD Real-Time Oversight Portal
- **Purpose**: Delivers real-time institutional visibility to academic deans: live ongoing lectures, occupied venues, empty classrooms, faculty availability, and quick multi-criteria search.
- **Roles**: `DEAN`.
- **UI Components & Pages**:
  - `frontend/src/pages/dean/DeanDashboardPage.jsx`, `DeanCurrentStatusPage.jsx`, `DeanFreeRoomsPage.jsx`, `DeanSearchPage.jsx`, `DeanClassSearchPage.jsx`, `DeanRoomSearchPage.jsx`, `DeanFacultySearchPage.jsx`.
- **Backend Routes**:
  - `GET /api/v1/dean/live-status`, `GET /api/v1/dean/free-rooms`, `GET /api/v1/dean/quick-search`, `GET /api/v1/dean/events`.
  - Controller: `backend/src/controllers/deanController.js`.
  - Service: `backend/src/services/liveAcademicStatusService.js`.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 16: Faculty Dashboard & Authenticated PDFKit Export
- **Purpose**: Provides instructors with their daily teaching agenda, weekly timetable matrix, one-click browser landscape printing, and cryptographically verified server-side PDF download.
- **Roles**: `FACULTY`, `HOD_FACULTY`.
- **UI Components & Pages**:
  - `frontend/src/pages/faculty/FacultyDashboardPage.jsx`, `FacultyWeeklyPage.jsx`, `FacultyTimetablePage.jsx`.
- **Backend Routes**:
  - `GET /api/v1/faculty/dashboard`, `GET /api/v1/faculty/timetable/weekly`, `GET /api/v1/faculty/timetable/pdf`, `GET /api/v1/faculty/timetable/export/pdf`.
  - Controller: `backend/src/controllers/facultyPortalController.js`.
  - Library: `pdfkit`.
- **Implementation Status**: **Fully Implemented and Verified**.

---

#### Module 17: Substitution Management & Live Academic Updates
- **Purpose**: Enables instructors to request substitute teachers during unplanned absence. Validates candidate substitute availability in the requested period, notifies Dean for approval, and broadcasts updates via SSE.
- **Roles**: `FACULTY`, `DEAN`.
- **UI Components & Pages**:
  - `frontend/src/pages/faculty/FacultySubstitutionsPage.jsx`, `SubstitutionModal.jsx`.
  - `frontend/src/pages/dean/DeanSubstitutionsPage.jsx`.
- **Backend Routes**:
  - `POST /api/v1/faculty/substitution`, `GET /api/v1/faculty/available-substitutes`, `PUT /api/v1/dean/substitutions/:id`.
  - Controllers: `facultyPortalController.js`, `deanController.js`.
  - Event Bus: `backend/src/utils/eventEmitter.js`.
- **Collections Involved**: `substitutions`, `timetableEntries`.
- **Implementation Status**: **Fully Implemented and Verified**.

