# Campus Synq — Known Limitations and Future Scope
## 19_KNOWN_LIMITATIONS_AND_FUTURE_SCOPE.md

---

### 1. Architectural Integrity and Current Boundaries

Campus Synq successfully addresses the core requirements of departmental master data governance, automated Excel workload ingestion, CSP timetable generation, real-time Dean oversight, and authenticated faculty PDF scheduling.

To maintain engineering transparency and support future development teams, this document details verified current limitations, technical boundaries, and proposed enhancements.

---

### 2. Known Technical Limitations

| Limitation Area | Description of Current State | Impact & Workaround |
|---|---|---|
| **Dedicated Student Portal Frontend** | The user role `STUDENT` is defined in the authentication constants, and database models support student enrollment references. However, `frontend/src/App.jsx` currently implements full UI layouts only for `AdminLayout`, `DeanLayout`, and `FacultyLayout`. | Students access published timetables via physical classroom printouts or exported PDFs distributed by the department. |
| **Faculty Short-Code Permanent Mapping UI** | Workload spreadsheets containing codes like `AY` or `MATHS/STAT` are preserved as `PENDING_MAPPING` and tracked collision-free. However, permanent mapping of these codes to registered faculty accounts currently requires updating the `FacultyAssignment` records via the assignments table. | Administrators can manually edit the faculty assignment or slot in the interactive slot editor before publishing. |
| **Departmental Scope Boundary** | The scheduling solver is currently configured for a single academic department (Department of Computer Science PG and UG programs). It does not arbitrate venue or faculty contention across independent faculties (e.g., School of Law or School of Management). | Independent departmental instances must be deployed for each school if sharing the same physical building is not required. |
| **Single-Period Lab Splits** | The continuous practical solver (`findConsecutivePairs`) strictly pairs adjacent periods $(P_i, P_{i+1})$. It does not split a 2-hour lab into two separate single-period slots on different days. | This is by pedagogical design: computer programming laboratories require continuous contact time. |
| **In-Memory Upload Buffer** | Excel workbooks are streamed into memory buffers via Multer (`multer.memoryStorage()`). | Suitable for institutional workbooks up to 15 MB. Extreme multi-hundred-megabyte files could elevate server memory usage. |

---

### 3. Proposed Future Enhancements (Proposals Only)

The following capabilities represent architectural proposals for subsequent project milestones.

```mermaid
graph TD
    subgraph PHASE_A["Short-Term Roadmap Proposals"]
        P1["Student Portal & Mobile PWA"]
        P2["Interactive Faculty Short-Code Mapping Wizard"]
        P3["Automated WhatsApp / SMS Notification Gateway"]
    end

    subgraph PHASE_B["Medium-Term Roadmap Proposals"]
        P4["Hybrid CSP-Genetic Algorithm Optimization Engine"]
        P5["Multi-Department Federated Venue Arbitration"]
        P6["Automated Examination Timetable Scheduler"]
    end

    subgraph PHASE_C["Long-Term Roadmap Proposals"]
        P7["Biometric Classroom Door-Lock Hardware Integration"]
        P8["Predictive Faculty Workload Analytics via ML"]
    end

    PHASE_A --> PHASE_B --> PHASE_C
```

#### Proposal 1: Dedicated Student Portal & Progressive Web App (PWA)
- **Concept**: Introduce a student layout (`/student/dashboard`) providing enrolled students with personalized schedules, class cancellation alerts, and examination dates.
- **Implementation Path**: Add a mobile-first PWA manifest and service worker to allow students to install Campus Synq directly on iOS and Android devices without App Store friction.

#### Proposal 2: Interactive Faculty Short-Code Mapping Wizard
- **Concept**: Add a dedicated UI step during Excel upload that prompts administrators: *"Worksheet contains 5 unmapped faculty initials: [AY, LI, MY, X3, MATHS/STAT]. Would you like to map them to existing staff profiles now?"*
- **Implementation Path**: Update `excelTimetableController.js` with a batch short-code remapping endpoint that propagates faculty IDs across all matched rows before triggering generation.

#### Proposal 3: Multi-Objective Genetic Algorithm (GA) Optimization
- **Concept**: While the CSP solver guarantees zero hard constraint collisions, soft constraint optimization (such as minimizing faculty split shifts or maximizing consecutive free days for research) could be refined using a hybrid CSP-GA solver.
- **Implementation Path**: Use the CSP solver to generate an initial population of 50 valid chromosomes (timetables), followed by genetic crossover, mutation, and tournament selection based on pedagogical fitness functions.

#### Proposal 4: Automated SMS and Push Notification Gateway
- **Concept**: When the Dean approves a substitute teacher via `PUT /api/v1/dean/substitutions/:id`, dispatch instant notifications to the assigned substitute teacher.
- **Implementation Path**: Integrate a cloud communication gateway (e.g., Twilio, AWS SNS) alongside the existing Nodemailer email service.

#### Proposal 5: Automated Examination Timetable Generator
- **Concept**: Extend the scheduling engine to generate end-of-semester examination schedules.
- **Implementation Path**: Define student examination constraints (no student can have two exams on the same day; student seating must alternate across courses to prevent examination malpractice).

---

### 4. Technical Debt and Maintenance Recommendations

1. **Frontend Bundle Code-Splitting**:
   In `frontend/dist/`, the primary JavaScript bundle is currently ~740 kB. As noted in the Vite build log, implementing dynamic `import()` on heavy routes (e.g., `lazy(() => import('./pages/dean/DeanDashboardPage'))`) will improve initial page load performance on slow networks.
2. **MongoDB Transactional Replica Set**:
   In production, ensure MongoDB runs as a multi-member replica set so that multi-document transactions (`session.withTransaction()`) can be enabled during timetable publication.
3. **Database Index Monitoring**:
   Regularly review execution statistics using `explain('executionStats')` on high-frequency queries such as `/api/v1/dean/live-status` to ensure compound indexes continue to deliver sub-10ms response times as historical records accumulate.

