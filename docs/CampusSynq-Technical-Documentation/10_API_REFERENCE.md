# Campus Synq — REST API Reference
## 10_API_REFERENCE.md

---

### 1. API Architecture & Standards

All endpoints in Campus Synq are prefixed with `/api/v1`. The API follows REST architectural standards:
- **Transport**: JSON (`application/json`) for all requests and responses, with `multipart/form-data` used for Excel file uploads, `application/pdf` for timetable exports, and `text/event-stream` for real-time Server-Sent Events.
- **Authentication**: Bearer Token in `Authorization: Bearer <JWT_TOKEN>`.
- **Response Format**: Standardized JSON structure:
  ```json
  {
    "success": true,
    "message": "Operation completed successfully.",
    "data": { ... },
    "meta": { "timestamp": "...", "requestId": "..." }
  }
  ```

---

### 2. Authentication & System Endpoints

| Method | Endpoint | Description | Auth Required | Authorized Roles |
|---|---|---|:---:|---|
| `GET` | `/api/v1/health` | System health, MongoDB status, host name, and server environment. | No | Public |
| `GET` | `/api/v1/auth/status` | Probes whether the authentication service is online. | No | Public |
| `POST`| `/api/v1/auth/login` | Authenticates administrator or faculty member; returns signed JWT. | No | Public |
| `POST`| `/api/v1/dean/login` | Authenticates Dean / HOD credentials; returns signed JWT. | No | Public |
| `POST`| `/api/v1/auth/signup`| Registers new institutional administrator account. | No | Public |
| `GET` | `/api/v1/auth/me` | Returns authenticated user profile and permissions from token. | **Yes** | All Authenticated |
| `POST`| `/api/v1/auth/logout`| Invalidates client session. | **Yes** | All Authenticated |
| `GET` | `/api/v1/search` | Unified smart search across classes, faculty, rooms, and courses. | **Yes** | `ADMIN`, `DEAN`, `FACULTY`, `HOD_FACULTY` |

---

### 3. Master Data Management Endpoints (`/api/v1/admin/*`)

#### Semesters & Academic Years
- `GET /api/v1/admin/semesters/`: Lists all semesters. Supports `?status=ACTIVE` and `?academicYear=2025-2026`.
- `GET /api/v1/admin/semesters/academic-years`: Returns distinct configured academic year strings.
- `GET /api/v1/admin/semesters/:id`: Retrieves single semester by ID.
- `POST /api/v1/admin/semesters/`: Creates semester. Body: `{ name, academicYear }`.
- `PUT /api/v1/admin/semesters/:id`: Updates semester. Body: `{ name, academicYear, status }`.
- `DELETE /api/v1/admin/semesters/:id`: Soft-deactivates or deletes semester.
- `DELETE /api/v1/admin/semesters/bulk`: Bulk deletes semesters. Body: `{ ids: [...] }`.

#### Class Sections & Batches
- `GET /api/v1/admin/class-sections/`: Lists class cohorts. Supports `?semester=<id>`.
- `POST /api/v1/admin/class-sections/`: Creates section. Body: `{ name, semester }`.
- `PUT /api/v1/admin/class-sections/:id`: Updates section name or status.
- `DELETE /api/v1/admin/class-sections/:id`: Deletes section.
- `DELETE /api/v1/admin/class-sections/bulk`: Bulk deletes sections. Body: `{ ids: [...] }`.

#### Subjects & Course Catalog
- `GET /api/v1/admin/subjects/`: Lists courses. Supports `?semester=<id>` and `?type=Theory|Practical`.
- `POST /api/v1/admin/subjects/`: Creates course. Body: `{ name, code, semester, credits, subjectType, requiredVenueType, weeklySessions }`.
- `PUT /api/v1/admin/subjects/:id`: Updates course details.
- `DELETE /api/v1/admin/subjects/:id`: Deletes course.
- `DELETE /api/v1/admin/subjects/bulk`: Bulk deletes courses. Body: `{ ids: [...] }`.

#### Venues (Classrooms, Labs, Auditoriums)
- `GET /api/v1/admin/classrooms/` \| `POST` \| `PUT :id` \| `DELETE :id` \| `DELETE bulk`: Classroom CRUD (`roomNumber`, `capacity`).
- `GET /api/v1/admin/labs/` \| `POST` \| `PUT :id` \| `DELETE :id` \| `DELETE bulk`: Computer Lab CRUD (`labName`, `labNumber`, `capacity`).
- `GET /api/v1/admin/auditoriums/` \| `POST` \| `PUT :id` \| `DELETE :id` \| `DELETE bulk`: Auditorium CRUD (`auditoriumName`, `auditoriumNumber`, `capacity`).

#### Faculty Profiles & Credentials
- `GET /api/v1/admin/faculty/`: Lists faculty profiles with assigned subject/section counts.
- `POST /api/v1/admin/faculty/`: Creates faculty member, generates temporary password, and sends email.
- `PUT /api/v1/admin/faculty/:id`: Updates profile, designation, or assigned sections.
- `DELETE /api/v1/admin/faculty/:id`: Deletes faculty profile.
- `POST /api/v1/admin/faculty/:id/resend-credentials`: Re-generates password and dispatches email.
- `GET /api/v1/admin/faculty/:id/timetable`: Fetches full weekly timetable for specific faculty member.

#### Periods Master & Bell Schedule
- `GET /api/v1/admin/periods/`: Returns all bell schedule periods sorted by `order`.
- `POST /api/v1/admin/periods/`: Creates period. Body: `{ periodNumber, startTime, endTime, order }`.
- `PUT /api/v1/admin/periods/:id`: Updates period timing.
- `DELETE /api/v1/admin/periods/:id`: Deletes period.

---

### 4. Faculty Course Assignments (`/api/v1/admin/faculty-assignments` & `/dean/*`)

| Method | Endpoint | Description | Roles |
|---|---|---|---|
| `POST` | `/calculate-requirements` | Computes required weekly sessions based on course credits and type. | `ADMIN`, `DEAN` |
| `GET`  | `/capacity-summary` | Aggregates total allocated teaching hours vs faculty weekly capacity. | `ADMIN`, `DEAN` |
| `GET`  | `/` | Lists all faculty assignments. Supports `?semester=<id>&section=<id>`. | `ADMIN`, `DEAN` |
| `POST` | `/` | Creates assignment. Supports combined cross-sections (`combinedSections`). | `ADMIN`, `DEAN` |
| `PUT`  | `/:id` | Modifies assigned faculty, credits, or preferred days. | `ADMIN`, `DEAN` |
| `PATCH`| `/:id/status` | Toggles assignment active status. | `ADMIN`, `DEAN` |
| `DELETE`| `/:id` | Removes assignment. | `ADMIN`, `DEAN` |

---

### 5. Excel-Driven Timetable Generator (`/api/v1/admin/excel-timetable` & `/dean/*`)

| Method | Endpoint | Description | Request Payload / Response |
|---|---|---|---|
| `POST` | `/parse` | Ingests uploaded `.xlsx`/`.xls` workbook buffer via Multer. | Form-data: `file` (Excel binary). Returns parsed job with matched rows and stats. |
| `GET`  | `/preset` | Downloads official Department of Computer Science PG workload preset. | Response: Binary stream (`application/vnd.openxmlformats-...`). |
| `GET`  | `/sample` | Downloads generic academic assignment template workbook. | Response: Sample `.xlsx` workbook. |
| `GET`  | `/latest` | Restores most recent active job state for draft persistence. | Returns active job, section draft summaries, and catalogs. |
| `GET`  | `/jobs` | Lists historical Excel ingestion jobs with status and timestamps. | Returns array of recent job summaries. |
| `GET`  | `/jobs/:id` | Fetches complete job details, class cards, and conflict report. | Returns `{ job, sessions, catalogs }`. |
| `PUT`  | `/jobs/:id/rows` | Remaps unmapped or ambiguous Excel rows to database entities. | Body: `{ rows: [...] }`. Updates job validation state. |
| `POST` | `/jobs/:id/generate` | Triggers the Multi-Class CSP solver across all extracted classes. | Body: `{ academicYear }`. Returns generated class cards. |
| `POST` | `/jobs/:id/save-section` | Saves manual slot edits for a specific section with conflict audit. | Body: `{ sessionId, sectionId, draftEntries }`. Returns conflict report. |
| `POST` | `/jobs/:id/publish` | Atomically publishes draft schedules to live `TimetableEntry` collection. | Returns `{ published: [...], totalEntriesPublished }`. |

---

### 6. Interactive Timetable Generation Session (`/api/v1/admin/timetable-generator` & `/dean/*`)

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/session` | Initializes a new generation session queue for selected semester. |
| `GET`  | `/active-session` | Retrieves active in-progress generation session. |
| `POST` | `/generate-draft` | Generates draft schedule for the current section in the queue. |
| `POST` | `/validate-draft` | Audits candidate schedule against daily limits, repetition, and rooms. |
| `POST` | `/save-draft` | Commits validated section draft into session storage. |
| `POST` | `/replan-scope` | Coordinates multi-class global planning across all sections simultaneously. |
| `GET`  | `/session/:id/validate-scope` | Verifies entire session completeness before publishing. |
| `POST` | `/session/:id/publish` | Promotes session drafts to live database. |

---

### 7. Faculty Portal Endpoints (`/api/v1/faculty/*`)

*All endpoints strictly require `Authorization: Bearer <token>` with role `FACULTY` or `HOD_FACULTY`.*

| Method | Endpoint | Description | Response Content |
|---|---|---|---|
| `GET` | `/dashboard` | Faculty overview: current class, next class countdown, teaching stats. | Returns daily metrics and timetable snapshot. |
| `GET` | `/timetable/today` | List of teaching commitments scheduled for the current day. | Returns sorted array of today's timetable entries. |
| `GET` | `/timetable/weekly` | Complete weekly timetable matrix for the authenticated instructor. | Returns 6-day period matrix with subjects and rooms. |
| `GET` | `/timetable/pdf` | **Official A4 PDF Timetable Export**. Server-side vector rendering via `pdfkit`. | Stream: `application/pdf; attachment; filename="Faculty_Timetable_<id>.pdf"`. |
| `GET` | `/timetable/export/pdf` | Alias endpoint for PDF export. | Stream: `application/pdf`. |
| `GET` | `/available-substitutes` | Returns qualified faculty with zero teaching conflicts in target period. | Query: `?day=Monday&period=<id>`. Returns candidate list. |
| `POST`| `/substitution` | Submits substitution request for Dean approval. | Body: `{ timetableEntryId, date, substituteFacultyId, reason }`. |
| `GET` | `/substitutions` | Lists personal historical and pending substitution requests. | Returns substitution array with statuses. |
| `GET` | `/events` | Server-Sent Events (SSE) connection for live academic notifications. | Stream: `text/event-stream`. |

---

### 8. Dean Oversight Portal Endpoints (`/api/v1/dean/*`)

*All endpoints require role `DEAN`.*

| Method | Endpoint | Description | Response Content |
|---|---|---|---|
| `GET` | `/dashboard` | High-level executive dashboard: active classes, total venues, pending substitutions. | Overview statistics and live status widget. |
| `GET` | `/live-status` | Comprehensive real-time institutional status based on current clock time. | Active lectures, occupied rooms, empty venues, busy faculty. |
| `GET` | `/live-classes` | Currently active teaching lectures across the entire campus. | Array of in-session classes with faculty and room details. |
| `GET` | `/free-rooms` | Identifies vacant classrooms and labs during current or specified period. | Query: `?day=...&period=...`. Returns available venues. |
| `GET` | `/quick-search` | Multi-criteria instant search across classes, rooms, and faculty. | Query: `?q=<keyword>`. Returns categorized matches. |
| `GET` | `/timetable` | Master timetable view by semester, section, room, or faculty. | Query: `?semester=<id>&section=<id>`. Returns schedule. |
| `GET` | `/substitutions` | Lists all pending and approved substitute teacher requests. | Returns substitution audit list. |
| `PUT` | `/substitutions/:id` | Approves or reassigns substitution request. Broadcasts update. | Body: `{ status: 'APPROVED'\|'REJECTED', substituteFacultyId }`. |
| `GET` | `/events` | Server-Sent Events (SSE) stream broadcasting live campus updates. | Stream: `text/event-stream`. |

