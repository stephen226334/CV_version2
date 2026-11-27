---
milestone: Sequential Timetable Generation & Recovery
version: 2.0.0
updated: 2026-10-22T08:24:30+05:30
---

# ROADMAP — Campus Synq Timetable Recovery

> **Current Phase:** Phase 10 - Completion & Verification
> **Status:** Verifying

## Must-Haves (from SPEC)

- [x] Multi-subject assignments per faculty member without false duplicate errors
- [x] Idempotent autosave with stable assignment IDs
- [x] Combined classes as single shared teaching events across sections
- [x] Sequential timetable generation (Class 1 → Save Draft / Continue → Reserve Slots → Class 2 → Review)
- [x] Saturday half-day rule strictly enforced (P1–P3 only, max 3 teaching periods)
- [x] Credit-compliant weekly session counts (Theory 3=3, Theory 4=4, Lab 4=4 continuous 100-min blocks)
- [x] Authoritative institutional periods P1–P7 with lunch break (12:50–1:40 PM)
- [x] 100% automated test suite pass rate (all 23 test suites passing)

---

## Phases

### Phase 1: Safe Project Discovery
**Status:** ✅ Complete
**Objective:** Confirm existing project, check git/files, review environment configurations, inspect GSD templates, and map architecture without overwriting user data.

### Phase 2: Reproduce Existing Problems
**Status:** ✅ Complete
**Objective:** Trace execution path across Configure Class Subjects, autosave, combined classes, CSP generator, and publication. Identify and document exact verified root causes.

### Phase 3: Implement Sequential Timetable Generation
**Status:** ✅ Complete
**Objective:** Ensure Class 1 generates, allows editing/validation/Save Draft, and Save & Continue persists draft, reserves faculty/room slots, and advances to Class 2.

### Phase 4: Faculty Availability & Combined Classes
**Status:** ✅ Complete
**Objective:** Allow one faculty to teach multiple subjects in one section or across sections without double booking; represent combined classes as shared events with single faculty/room reservation.

### Phase 5: Weekly Credit Rules & Periods
**Status:** ✅ Complete
**Objective:** Enforce credit-to-session conversion (3cr=3, 4cr=4, 4cr Lab=4 continuous 2-period sessions); enforce Saturday P1-P3 limit; remove 6-hour daily cap; display human-readable subject names.

### Phase 6: Solver Correctness & CSP Constraints
**Status:** ✅ Complete
**Objective:** Enforce hard constraints (no overlapping faculty/room/section slots, lab continuity, Saturday limits), soft optimizations (gaps, runs, subject distribution), and clear diagnostics.

### Phase 7: Persistence & Recovery
**Status:** ✅ Complete
**Objective:** Idempotent autosave in Configure Class Subjects, preserve user edits on failures, prevent premature `Saved` indicators, protect published and drafting schedules.

### Phase 8: Automated Testing
**Status:** ✅ Complete
**Objective:** Comprehensive automated test coverage across all 23 suites in `backend/tests/` (275+ tests, 0 failures), and clean frontend production build.

### Phase 9: Review & Iteration
**Status:** ✅ Complete
**Objective:** Bounded verification cycles, code inspection, and diff review.

### Phase 10: Safety & Final Completion Report
**Status:** 🔄 In Progress
**Objective:** Verify all requirements, assemble verified root causes, file diffs, test logs, and deliver final comprehensive report.

---

## Progress Summary

| Phase | Status | Details |
|---|---|---|
| Phase 1: Safe Discovery | ✅ | Confirmed `d:\CS Version 2`, Node.js/Vite/MongoDB, GSD initialized |
| Phase 2: Problem Reproduction | ✅ | Identified premature autosave & query asymmetry root causes |
| Phase 3: Sequential Generation | ✅ | Save Draft, Save & Continue, and lookahead operational |
| Phase 4: Faculty & Combined | ✅ | Scenarios A–E fully supported; combined sections bidirectional |
| Phase 5: Credit Rules & Periods | ✅ | P1–P7 authoritative; Sat P1–P3 enforced; no 6-hr daily cap |
| Phase 6: Solver Correctness | ✅ | CSP solver rigorously validated with zero collisions |
| Phase 7: Persistence & Recovery | ✅ | Idempotent autosave, stable IDs, conflict recovery |
| Phase 8: Automated Testing | ✅ | 23/23 test suites passed (275+ tests), frontend built cleanly |
| Phase 9: Review & Iteration | ✅ | Verified diffs and code stability |
| Phase 10: Completion Report | 🔄 | Assembling comprehensive autonomous execution report |
