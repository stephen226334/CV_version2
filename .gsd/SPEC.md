# SPEC.md — Campus Synq Timetable Generation & Recovery Specification

> **Status**: `FINALIZED`
>
> ⚠️ **Planning Lock**: Requirements confirmed and locked.

## 1. Vision
Campus Synq is an enterprise academic administration and autonomous timetable-generation platform for higher education institutions (specifically tailored to the Department of Computer Science). The platform automates curriculum-compliant, credit-based weekly timetable generation across multiple class sections, managing resource allocations (faculty, classrooms, labs, and time periods) with zero double-booking, robust exception handling, and controlled publication safety.

## 2. Goals
1. **Sequential Class Timetable Generation**: Support generating schedules one class at a time in an interactive queue (Class 1 → Save Draft / Save & Continue → Reserve Slots → Class 2 → Final Review → Publish).
2. **Multi-Subject Faculty Support**: Support faculty members teaching 1, 2, 3, or more distinct subjects within a section or across different sections without artificial one-subject limits.
3. **Combined-Class Management**: Explicitly represent shared teaching events across multiple sections of the same semester, reserving faculty and venue once, while appearing accurately on all participating class timetables.
4. **Authoritative Timing & Credit Rules**: Adhere strictly to the institutional period schedule (P1–P7, lunch 12:50–1:40 PM, Saturday restricted to P1–P3 only, no 6-hour daily cap), allocating credit-compliant sessions (Theory 3 credits = 3 sessions; Theory 4 credits = 4 sessions; Lab 4 credits = 4 continuous 100-minute sessions occupying 2 consecutive periods each).
5. **Autosave Safety & Idempotency**: Provide debounced, idempotent autosave in Configure Class Subjects with stable IDs and conflict recovery.
6. **Controlled Publication Safety**: Protect live published schedules and reserving drafts; require explicit administrator approval and pre-publish multi-class audit before committing to `TimetableEntry`.

## 3. Non-Goals (Out of Scope)
- Automatic unsanctioned publishing of schedules without administrator confirmation.
- Destructive deletion of existing academic data to resolve validation conflicts.
- Replacing the existing Campus Synq UI or CSS design system.
- Enforcing an arbitrary 6-hour daily teaching limit.

## 4. Constraints
- Runtime: Node.js (v18+) with Express backend and Vite/React frontend.
- Database: Local MongoDB `127.0.0.1:27017/CSV2`.
- Schema strictness: Maintain referential integrity across ObjectIds while projecting human-readable names in UI.
- Deterministic CSP Solver: Hard constraints (no overlapping faculty, section, or venue slots; continuous lab blocks; Saturday limits) must never be relaxed. Soft preferences (gap reduction, subject distribution) guide heuristic scoring.

## 5. Success Criteria
- [x] All 23 backend automated test suites pass cleanly (275+ tests, 0 failures).
- [x] Frontend builds cleanly with zero errors (`npm run build`).
- [x] Faculty members can be assigned multiple subjects without duplicate 409 errors.
- [x] Combined classes save and load across all participating sections as single shared teaching events.
- [x] Save Draft and Save & Continue sequentially reserve slots and advance through the class queue.
- [x] Saturday restricts sessions to P1, P2, and P3 only (max 3 periods).
- [x] Human-readable subject and faculty names are displayed throughout generator and review views.
