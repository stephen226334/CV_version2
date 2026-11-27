# Campus Synq — Project Overview
## 01_PROJECT_OVERVIEW.md

---

### 1. Executive Summary

**Campus Synq** is an enterprise-grade academic administration, faculty coordination, and intelligent timetable generation platform engineered specifically for higher education institutions. Designed initially around the operational requirements of university Computer Science and Postgraduate (PG/UG) departments, Campus Synq replaces fragmented, error-prone manual spreadsheets and disconnected administrative tools with a unified, role-based, real-time web application.

The core distinguishing capability of Campus Synq is its **Automated Timetable Generation Engine** powered by a Constraint Satisfaction Problem (CSP) solver with recursive backtracking, forward checking, Least Constraining Value (LCV) heuristics, and direct integration with official departmental Excel workload presets.

```mermaid
graph TD
    A[Academic Administration & Deanery] -->|Uploads Excel Workload / Sets Policy| B(Campus Synq Core)
    B --> C{Intelligent Scheduling Engine}
    C -->|CSP Solver & Conflict Auditor| D[Conflict-Free Weekly Timetables]
    D --> E[Admin Timetable Management]
    D --> F[Dean / HOD Live Oversight Portal]
    D --> G[Faculty Portal & A4 PDF Schedules]
    D --> H[Real-time Smart Search & Substitution]
```

---

### 2. What Campus Synq Is

Campus Synq is a full-stack, modular web platform providing complete academic lifecycle management:

1. **Institutional Master Data Management**:
   - Academic Semesters, Academic Years, and Batch Tracking.
   - Class Sections (e.g., MCA A, MCA B, MSc CS, MSc Data Science, BCA).
   - Course Catalogs (Theory, Practical Laboratories, Continuous Double-Period Sessions).
   - Venues Infrastructure: Lecture Halls, Computer Laboratories, and Auditoriums.
   - Institutional Period Master: Configurable academic day structures, timing windows, breaks, and half-day Saturday rules.

2. **Faculty Course Allocation & Workload Governance**:
   - Faculty member profiles with system-generated credentials and notification tracking.
   - Workload allocation tracking (Theory credit hours, practical contact hours, total weekly workload).
   - Joint and combined class modeling (shared cross-section teaching sessions).
   - Daily workload target balancing (target 4 sessions per day: 2 Morning / 2 Afternoon).

3. **Excel Preset-Driven Timetable Generator**:
   - Institutional Excel ingestion (`.xlsx`, `.xls`) supporting official multi-class departmental spreadsheets.
   - Automatic header detection, multi-sheet inspection, formula error handling (including resolving Excel `#NAME?` formula issues), and fuzzy entity matching against live database catalogs.
   - Conflict-free multi-section simultaneous scheduling with classroom/lab allocation.
   - In-browser interactive draft review, drag-and-drop/dropdown slot modification, live conflict audit, and scoped publishing that guarantees zero accidental overwrites of unrelated sessions.

4. **Dean & Head of Department (HOD) Live Oversight Portal**:
   - Real-time live status monitoring: active lectures, occupied rooms, current faculty in class, and free venues for immediate ad-hoc allocation.
   - Comprehensive multi-dimensional smart search (by class, faculty, room, or subject).
   - Server-Sent Events (SSE) streaming live academic updates and substitution broadcasts.
   - Substitution management: detecting absent faculty, identifying verified available substitute teachers in the same period, and executing emergency reassignments.

5. **Faculty Portal & Document Export**:
   - Personalized faculty dashboard displaying current class, upcoming lecture countdown, and weekly commitments.
   - Native browser landscape printing (`@media print`) and server-side cryptographic PDF export powered by `pdfkit` (`/api/v1/faculty/timetable/pdf`).
   - Substitution request initiation and tracking.

---

### 3. Why the Project Was Developed

Academic scheduling in collegiate computer science departments is notoriously complex. Institutions struggle with several recurring challenges:

1. **High Combinatorial Scheduling Complexity**:
   - A single postgraduate semester often includes 12+ class sections (e.g., MCA 1st/2nd year sections, MSc CS, MSc Data Science) sharing limited specialized computer labs and high-demand specialized professors.
   - Simultaneous constraints (faculty cannot be in two places at once; rooms cannot host two classes; labs require 2 consecutive periods; faculty shouldn't teach 4 continuous morning periods without rest).
   - Manual timetable design in generic spreadsheet software requires dozens of hours of trial and error and frequently results in undetected double-bookings.

2. **Spreadsheet Fragility & Formula Errors**:
   - Departmental workload sheets often arrive with broken formulas (e.g., Excel `#NAME?` errors due to missing regional add-ins or custom workbook functions).
   - Disconnected sheets lack validation against real room availability, leading to venue clashes on the first week of classes.

3. **Lack of Real-Time Operational Visibility**:
   - Deans and HODs rarely know which classrooms are empty at 11:15 AM on a Wednesday or whether a professor is on leave without physically inspecting rooms or calling department coordinators.
   - Finding a qualified substitute faculty member when an instructor takes unexpected leave requires cumbersome manual phone calls while students wait in empty classrooms.

4. **Data Isolation**:
   - Faculty members frequently do not receive updated timetable printouts when schedule changes occur mid-semester, resulting in missed lectures or room mix-ups.

Campus Synq was developed to resolve these systemic institutional bottlenecks by combining algorithmic constraint satisfaction with modern, real-time web architecture.

---

### 4. Primary Stakeholders and User Roles

| Role Key | Name in System | Scope of Responsibilities |
|---|---|---|
| **`ADMIN`** | Department / System Administrator | Manages institution master data, runs Excel ingestion, triggers timetable generation, performs manual slot editing, and publishes schedules. |
| **`DEAN`** | Dean / Head of Department | Real-time departmental oversight, live status tracking, cross-class search, substitution approval, and timetable inspection. |
| **`FACULTY`** | Professor / Assistant Professor / Lecturer | Views personalized daily and weekly schedules, downloads official PDF timetable, requests substitutions, and tracks assigned teaching hours. |
| **`HOD_FACULTY`**| Head of Department with Faculty Profile | Dual-privileged role capable of viewing personal faculty schedules while maintaining administrative department oversight. |
| **`STUDENT`** | Student (Enrolled in Class Section) | Accesses published class section weekly timetable, room numbers, and instructor details. |

---

### 5. Architectural High Points

- **Front-to-Back Separation**: Fast React 18 Single Page Application (SPA) communicating over RESTful JSON APIs and Server-Sent Events to an Express.js backend on Node.js.
- **Robust Data Layer**: Document-oriented MongoDB storage with Mongoose schema validation, compound indexes for zero-collision queries, and full multi-session transactional support.
- **Strict Data Safety**: Timetable publishing operates strictly on targeted academic sessions (`academicYear` and `semester`), preventing accidental erasure or overwriting of other semesters.
- **Deterministic Algorithmic Solver**: The scheduling engine utilizes a deterministic Constraint Satisfaction Problem (CSP) solver with MRV and LCV heuristics rather than uncontrollable randomness, ensuring repeatable, verifiable, and explainable timetable generation.

---

### 6. Document Navigation

This document is part of the comprehensive 20-part Campus Synq Technical Documentation Suite:

- [01_PROJECT_OVERVIEW.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/01_PROJECT_OVERVIEW.md) — Executive summary, purpose, and institutional context.
- [02_PROJECT_OBJECTIVES_AND_SCOPE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/02_PROJECT_OBJECTIVES_AND_SCOPE.md) — Business requirements, constraints, and scope matrix.
- [03_IDE_AND_DEVELOPMENT_TOOLS.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/03_IDE_AND_DEVELOPMENT_TOOLS.md) — Verified IDEs, AI agents, and productivity toolchain.
- [04_TECHNOLOGY_STACK.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/04_TECHNOLOGY_STACK.md) — Full stack audit and dependency inventory.
- [05_SYSTEM_ARCHITECTURE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/05_SYSTEM_ARCHITECTURE.md) — Architecture diagrams and data flows.
- [06_PROJECT_DIRECTORY_STRUCTURE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/06_PROJECT_DIRECTORY_STRUCTURE.md) — Codebase mapping and file catalog.
- [07_MODULE_WISE_DOCUMENTATION.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/07_MODULE_WISE_DOCUMENTATION.md) — Functional breakdown of every application module.
- [08_USER_ROLES_AND_PERMISSIONS.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/08_USER_ROLES_AND_PERMISSIONS.md) — RBAC matrix, token shapes, and access controls.
- [09_DATABASE_SCHEMA_AND_RELATIONSHIPS.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/09_DATABASE_SCHEMA_AND_RELATIONSHIPS.md) — Mongoose schemas, ER diagram, and indexes.
- [10_API_REFERENCE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/10_API_REFERENCE.md) — Exhaustive REST endpoints specification (181 routes).
- [11_TIMETABLE_GENERATION_ENGINE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/11_TIMETABLE_GENERATION_ENGINE.md) — Deep dive into the scheduling engine.
- [12_ALGORITHMS_AND_BUSINESS_LOGIC.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/12_ALGORITHMS_AND_BUSINESS_LOGIC.md) — CSP, Backtracking, MRV, LCV, and heuristic proofs.
- [13_EXCEL_IMPORT_AND_PROCESSING.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/13_EXCEL_IMPORT_AND_PROCESSING.md) — Parsing, formula recovery, matching, and validation.
- [14_AUTHENTICATION_AND_SECURITY.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/14_AUTHENTICATION_AND_SECURITY.md) — JWT, bcrypt, NoSQL sanitization, and security headers.
- [15_DEVELOPMENT_WORKFLOW.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/15_DEVELOPMENT_WORKFLOW.md) — Engineering practices, GSD methodology, and scripts.
- [16_INSTALLATION_AND_CONFIGURATION.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/16_INSTALLATION_AND_CONFIGURATION.md) — Setup guide and environment variables.
- [17_TESTING_AND_QUALITY_ASSURANCE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/17_TESTING_AND_QUALITY_ASSURANCE.md) — Test suites, assertions, and verification logs.
- [18_DEPLOYMENT_AND_MAINTENANCE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/18_DEPLOYMENT_AND_MAINTENANCE.md) — Production deployment, PM2, Nginx, and monitoring.
- [19_KNOWN_LIMITATIONS_AND_FUTURE_SCOPE.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/19_KNOWN_LIMITATIONS_AND_FUTURE_SCOPE.md) — Technical debt, boundaries, and roadmap.
- [20_COMPLETE_PROJECT_DOCUMENTATION.md](file:///c:/CS%20Version%202/docs/CampusSynq-Technical-Documentation/20_COMPLETE_PROJECT_DOCUMENTATION.md) — Consolidated single-volume master technical reference.

