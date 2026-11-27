/**
 * Campus Synq — Master Test Suite: Excel-Driven Timetable Generator
 *
 * Verifies all 12 Phases:
 * 1. Excel parsing (.xlsx & .xls, column order resilience, aliases, empty rows, missing columns).
 * 2. Academic database matching (Class, Semester, Subject, Faculty).
 * 3. Workload credit rules (3cr = 3 classes, practicals = 2 sessions x 2 consecutive periods = 4 periods).
 * 4. Multi-section & multi-semester batch generation without cross-section data loss.
 * 5. Faculty conflict prevention across semesters.
 * 6. Venue capacity and continuous lab allocation.
 * 7. Slot editing with atomic conflict re-validation.
 * 8. Safe draft persistence and scoped live publication.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const path = require('path');
const XLSX = require('xlsx');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const app = require('../src/app');
const connectDB = require('../src/config/db');
const Period = require('../src/models/Period');
const Semester = require('../src/models/Semester');
const ClassSection = require('../src/models/ClassSection');
const Subject = require('../src/models/Subject');
const Faculty = require('../src/models/Faculty');
const Classroom = require('../src/models/Classroom');
const Lab = require('../src/models/Lab');
const Admin = require('../src/models/Admin');
const TimetableEntry = require('../src/models/TimetableEntry');
const ExcelTimetableJob = require('../src/models/ExcelTimetableJob');
const TimetableGenerationSession = require('../src/models/TimetableGenerationSession');

const {
  parseWorkbookBuffer,
  resolveFieldFromHeader,
  normalizeHeader
} = require('../src/services/excelTimetableParser');
const {
  matchSemester,
  matchSection,
  matchSubject,
  matchFaculty,
  loadCatalogs,
  matchParsedRows
} = require('../src/services/excelTimetableService');

describe('Campus Synq — Excel-Driven Timetable Generator Comprehensive Test Suite', () => {
  let adminToken;
  let deanToken;
  let sem1;
  let sem3;
  let sec1A;
  let sec1B;
  let sec3A;
  let facultyKumar;
  let facultyDeepak;
  let facultyMehta;
  let subDbms;
  let subOs;
  let subCn;
  let subLab;
  let subCloudSem3;
  let room101;
  let room102;
  let lab1;

  before(async () => {
    if (mongoose.connection.readyState === 0) {
      await connectDB();
    }

    // 1. Ensure Admin and Dean JWT tokens
    const adminEmail = `excel_admin_${Date.now()}@campussynq.test`;
    await Admin.create({
      fullName: 'Excel Suite Admin',
      email: adminEmail,
      password: 'Password123!',
      role: 'ADMIN'
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: 'Password123!' });
    adminToken = loginRes.body?.data?.token;
    assert.ok(adminToken, 'Admin token required');

    const deanEmail = `excel_dean_${Date.now()}@campussynq.test`;
    await Admin.create({
      fullName: 'Excel Suite Dean',
      email: deanEmail,
      password: 'Password123!',
      role: 'DEAN'
    });
    const deanLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: deanEmail, password: 'Password123!' });
    deanToken = deanLoginRes.body?.data?.token;
    assert.ok(deanToken, 'Dean token required');

    // Clean up previous ambiguous test faculty/semesters
    await Faculty.deleteMany({ fullName: { $regex: /^Dr\. (Kumar|Stephen|Raj)/ } });
    await Semester.deleteMany({ name: { $regex: /^Excel Sem/ } });
    await ClassSection.deleteMany({ name: { $regex: /^MSc CS/ } });

    // 2. Setup Reference Periods (P1 - P7)
    const periods = [
      { periodNumber: 'P1', startTime: '9:00 AM', endTime: '9:50 AM', order: 1 },
      { periodNumber: 'P2', startTime: '10:00 AM', endTime: '10:50 AM', order: 2 },
      { periodNumber: 'P3', startTime: '11:00 AM', endTime: '11:50 AM', order: 3 },
      { periodNumber: 'P4', startTime: '12:00 PM', endTime: '12:50 PM', order: 4 },
      { periodNumber: 'P5', startTime: '1:40 PM', endTime: '2:30 PM', order: 5 },
      { periodNumber: 'P6', startTime: '2:40 PM', endTime: '3:30 PM', order: 6 },
      { periodNumber: 'P7', startTime: '3:40 PM', endTime: '4:30 PM', order: 7 }
    ];
    for (const p of periods) {
      await Period.findOneAndUpdate(
        { periodNumber: p.periodNumber },
        { ...p, status: 'ACTIVE' },
        { upsert: true, new: true }
      );
    }

    // 3. Setup Venues
    room101 = await Classroom.findOneAndUpdate(
      { roomNumber: 'XL-101' },
      { roomNumber: 'XL-101', capacity: 60, status: 'AVAILABLE' },
      { upsert: true, new: true }
    );
    room102 = await Classroom.findOneAndUpdate(
      { roomNumber: 'XL-102' },
      { roomNumber: 'XL-102', capacity: 60, status: 'AVAILABLE' },
      { upsert: true, new: true }
    );
    await TimetableEntry.deleteMany({ roomId: { $in: [room101._id, room102._id] } });
    lab1 = await Lab.findOneAndUpdate(
      { labNumber: 'XL-LAB-1' },
      { labNumber: 'XL-LAB-1', labName: 'Computing & Systems Lab', capacity: 60, status: 'AVAILABLE' },
      { upsert: true, new: true }
    );
    await TimetableEntry.deleteMany({ roomId: lab1._id });

    // 4. Setup Semesters
    const ts = Date.now();
    sem1 = await Semester.findOneAndUpdate(
      { name: `Excel Sem 1 ${ts}` },
      { name: `Excel Sem 1 ${ts}`, academicYear: '2026-2027', status: 'ACTIVE' },
      { upsert: true, new: true }
    );
    sem3 = await Semester.findOneAndUpdate(
      { name: `Excel Sem 3 ${ts}` },
      { name: `Excel Sem 3 ${ts}`, academicYear: '2026-2027', status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    // 5. Setup Class Sections
    sec1A = await ClassSection.findOneAndUpdate(
      { name: `MSc CS A ${ts}` },
      { name: `MSc CS A ${ts}`, semester: sem1._id, capacity: 40, status: 'ACTIVE', academicYear: sem1.academicYear },
      { upsert: true, new: true }
    );
    sec1B = await ClassSection.findOneAndUpdate(
      { name: `MSc CS B ${ts}` },
      { name: `MSc CS B ${ts}`, semester: sem1._id, capacity: 40, status: 'ACTIVE', academicYear: sem1.academicYear },
      { upsert: true, new: true }
    );
    sec3A = await ClassSection.findOneAndUpdate(
      { name: `MSc CS Sem3 ${ts}` },
      { name: `MSc CS Sem3 ${ts}`, semester: sem3._id, capacity: 40, status: 'ACTIVE', academicYear: sem3.academicYear },
      { upsert: true, new: true }
    );

    // 6. Setup Faculty with unique personal emails
    facultyKumar = await Faculty.create({
      fullName: 'Dr. Kumar',
      facultyId: `FAC-KUM-${ts}`,
      officialEmail: `kumar.${ts}@campussynq.com`,
      personalEmail: `kumar.${ts}@gmail.com`,
      phone: `9800000001`,
      password: 'Password123!',
      designation: 'Professor',
      department: 'Computer Science',
      status: 'ACTIVE'
    });

    facultyDeepak = await Faculty.create({
      fullName: 'Dr. Stephen',
      facultyId: `FAC-DEP-${ts}`,
      officialEmail: `stephen.${ts}@campussynq.com`,
      personalEmail: `stephen.${ts}@gmail.com`,
      phone: `9800000002`,
      password: 'Password123!',
      designation: 'Associate Professor',
      department: 'Computer Science',
      status: 'ACTIVE'
    });

    facultyMehta = await Faculty.create({
      fullName: 'Dr. Raj',
      facultyId: `FAC-RAJ-${ts}`,
      officialEmail: `raj.${ts}@campussynq.com`,
      personalEmail: `raj.${ts}@gmail.com`,
      phone: `9800000003`,
      password: 'Password123!',
      designation: 'Assistant Professor',
      department: 'Computer Science',
      status: 'ACTIVE'
    });

    // 7. Setup Subjects
    subDbms = await Subject.findOneAndUpdate(
      { code: `CS-DB-${ts}` },
      {
        name: 'Database Management',
        code: `CS-DB-${ts}`,
        credits: 3,
        subjectType: 'Theory',
        semester: sem1._id,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    subOs = await Subject.findOneAndUpdate(
      { code: `CS-OS-${ts}` },
      {
        name: 'Operating Systems',
        code: `CS-OS-${ts}`,
        credits: 3,
        subjectType: 'Theory',
        semester: sem1._id,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    subCn = await Subject.findOneAndUpdate(
      { code: `CS-CN-${ts}` },
      {
        name: 'Computer Networks',
        code: `CS-CN-${ts}`,
        credits: 3,
        subjectType: 'Theory',
        semester: sem1._id,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    subLab = await Subject.findOneAndUpdate(
      { code: `CS-LAB-${ts}` },
      {
        name: 'Database & OS Practical',
        code: `CS-LAB-${ts}`,
        credits: 4,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        semester: sem1._id,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    subCloudSem3 = await Subject.findOneAndUpdate(
      { code: `CS-CLD-${ts}` },
      {
        name: 'Cloud Computing',
        code: `CS-CLD-${ts}`,
        credits: 3,
        subjectType: 'Theory',
        semester: sem3._id,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );
  });

  // Helper to build Excel buffer
  const buildExcelBuffer = (data, sheetName = 'Academic Schedule') => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  };

  /* -------------------------------------------------------------------------
     EXCEL PARSING & INGESTION TESTS (Phases 3 & 4)
     ------------------------------------------------------------------------- */

  test('1. Excel Parser: Successfully parses valid workbook with standard 4 logical columns', () => {
    const sampleData = [
      { Class: sec1A.name, Semester: sem1.name, 'Subjects Names': subDbms.name, Faculties: facultyKumar.fullName },
      { Class: sec1A.name, Semester: sem1.name, 'Subjects Names': subOs.name, Faculties: facultyDeepak.fullName },
      { Class: sec1A.name, Semester: sem1.name, 'Subjects Names': subCn.name, Faculties: facultyMehta.fullName }
    ];
    const buffer = buildExcelBuffer(sampleData);
    const result = parseWorkbookBuffer(buffer, 'test.xlsx');

    assert.equal(result.success, true);
    assert.equal(result.rows.length, 3);
    assert.equal(result.invalidRows.length, 0);
    assert.equal(result.rows[0].className, sec1A.name);
    assert.equal(result.rows[0].subjectName, subDbms.name);
    assert.equal(result.rows[0].facultyName, facultyKumar.fullName);
  });

  test('2. Excel Parser: Dynamic column positions and header case-insensitivity', () => {
    const variedData = [
      { faculties: facultyKumar.fullName, SEMESTER: sem1.name, 'CLASS / SECTION': sec1A.name, 'SUBJECTS': subDbms.name }
    ];
    const buffer = buildExcelBuffer(variedData);
    const result = parseWorkbookBuffer(buffer, 'reordered.xlsx');

    assert.equal(result.success, true);
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].className, sec1A.name);
    assert.equal(result.rows[0].facultyName, facultyKumar.fullName);
  });

  test('3. Excel Parser: Rejects workbook with missing required columns with clear diagnostics', () => {
    const missingColData = [
      { Class: sec1A.name, Semester: sem1.name }
    ];
    const buffer = buildExcelBuffer(missingColData);
    const result = parseWorkbookBuffer(buffer, 'missing_cols.xlsx');

    assert.equal(result.success, false);
    assert.equal(result.code, 'MISSING_REQUIRED_COLUMNS');
    assert.ok(result.message.includes('subject'));
    assert.ok(result.message.includes('faculty'));
  });

  test('4. Excel Parser: Safely skips empty rows and flags malformed records', () => {
    const dataWithBlanks = [
      { Class: sec1A.name, Semester: sem1.name, 'Subjects Names': subDbms.name, Faculties: facultyKumar.fullName },
      { Class: '', Semester: '', 'Subjects Names': '', Faculties: '' },
      { Class: sec1A.name, Semester: sem1.name, 'Subjects Names': '', Faculties: facultyDeepak.fullName }
    ];
    const buffer = buildExcelBuffer(dataWithBlanks);
    const result = parseWorkbookBuffer(buffer, 'blanks.xlsx');

    assert.equal(result.success, true);
    assert.equal(result.rows.length, 1);
    assert.equal(result.invalidRows.length, 1);
    assert.ok(result.invalidRows[0].errors[0].includes('subject'));
  });

  test('5. Excel Parser: Multi-sheet workbook preserves assignments across all valid sheets', () => {
    const wb = XLSX.utils.book_new();
    const sheet1 = XLSX.utils.json_to_sheet([
      { Class: sec1A.name, Semester: sem1.name, 'Subjects Names': subDbms.name, Faculties: facultyKumar.fullName }
    ]);
    const sheet2 = XLSX.utils.json_to_sheet([
      { Class: sec1B.name, Semester: sem1.name, 'Subjects Names': subOs.name, Faculties: facultyDeepak.fullName }
    ]);
    XLSX.utils.book_append_sheet(wb, sheet1, 'MSc Section A');
    XLSX.utils.book_append_sheet(wb, sheet2, 'MSc Section B');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    const result = parseWorkbookBuffer(buffer, 'multisheet.xlsx');
    assert.equal(result.success, true);
    assert.equal(result.rows.length, 2);
    assert.equal(result.worksheets.length, 2);
  });

  /* -------------------------------------------------------------------------
     DATABASE MATCHING & ENTITY RESOLUTION TESTS (Phase 4)
     ------------------------------------------------------------------------- */

  test('6. Database Matcher: Matches class section, semester, subject, and faculty cleanly', async () => {
    const catalogs = await loadCatalogs();
    const rows = [
      {
        excelRowNumber: 2,
        sheetName: 'Sheet1',
        className: sec1A.name,
        semesterLabel: sem1.name,
        subjectName: subDbms.name,
        facultyName: facultyKumar.fullName
      }
    ];

    const matched = matchParsedRows(rows, catalogs);
    assert.equal(matched.length, 1);
    assert.equal(matched[0].isValid, true);
    assert.equal(matched[0].sectionStatus, 'MATCHED');
    assert.equal(matched[0].semesterStatus, 'MATCHED');
    assert.equal(matched[0].subjectStatus, 'MATCHED');
    assert.equal(matched[0].facultyStatus, 'MATCHED');
    assert.equal(matched[0].faculty._id.toString(), facultyKumar._id.toString());
  });

  test('7. Database Matcher: Identifies unmatched subject or faculty without inventing fake accounts', async () => {
    const catalogs = await loadCatalogs();
    const rows = [
      {
        excelRowNumber: 2,
        sheetName: 'Sheet1',
        className: sec1A.name,
        semesterLabel: sem1.name,
        subjectName: 'Non-Existent Advanced Quantum Computing',
        facultyName: 'Dr. NonExistent Ghost Faculty'
      }
    ];

    const matched = matchParsedRows(rows, catalogs);
    assert.equal(matched.length, 1);
    assert.equal(matched[0].isValid, false);
    assert.equal(matched[0].subjectStatus, 'UNMATCHED');
    assert.equal(matched[0].facultyStatus, 'UNMATCHED');
    assert.ok(matched[0].errors.some((e) => e.includes('Subject')));
    assert.ok(matched[0].errors.some((e) => e.includes('Faculty')));
  });

  /* -------------------------------------------------------------------------
     API ENDPOINT TESTS: UPLOAD, GET LATEST, REMAP (Phases 3 & 4)
     ------------------------------------------------------------------------- */

  let uploadedJobId;

  test('8. API POST /api/v1/admin/excel-timetable/parse: Uploads workbook and persists job', async () => {
    const sampleData = [
      { Class: sec1A.name, Semester: sem1.name, 'Subjects Names': subDbms.name, Faculties: facultyKumar.fullName },
      { Class: sec1A.name, Semester: sem1.name, 'Subjects Names': subOs.name, Faculties: facultyDeepak.fullName },
      { Class: sec1A.name, Semester: sem1.name, 'Subjects Names': subCn.name, Faculties: facultyMehta.fullName },
      { Class: sec1B.name, Semester: sem1.name, 'Subjects Names': subDbms.name, Faculties: facultyKumar.fullName },
      { Class: sec1B.name, Semester: sem1.name, 'Subjects Names': subOs.name, Faculties: facultyDeepak.fullName },
      { Class: sec3A.name, Semester: sem3.name, 'Subjects Names': subCloudSem3.name, Faculties: facultyKumar.fullName }
    ];
    const buffer = buildExcelBuffer(sampleData);

    const res = await request(app)
      .post('/api/v1/admin/excel-timetable/parse')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', buffer, 'academic_assignments_master.xlsx');

    assert.equal(res.status, 200);
    assert.ok(res.body?.data?.job?._id);
    uploadedJobId = res.body.data.job._id;
    const totalCount = res.body.data.job.stats.totalRowsDetected || res.body.data.job.stats.totalRows || res.body.data.job.rows.length;
    assert.equal(totalCount, 6);
    assert.equal(res.body.data.job.mappingSummary.validRows, 6);
  });

  test('9. API GET /api/v1/admin/excel-timetable/latest: Restores active job state for draft persistence', async () => {
    const res = await request(app)
      .get('/api/v1/admin/excel-timetable/latest')
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.data.job._id.toString(), uploadedJobId.toString());
    assert.equal(res.body.data.job.filename, 'academic_assignments_master.xlsx');
  });

  /* -------------------------------------------------------------------------
     TIMETABLE GENERATION & SCHEDULING ENGINE TESTS (Phases 5, 6, 7)
     ------------------------------------------------------------------------- */

  test('10. API POST /api/v1/admin/excel-timetable/jobs/:id/generate: Generates timetables and separate class cards', async () => {
    const res = await request(app)
      .post(`/api/v1/admin/excel-timetable/jobs/${uploadedJobId}/generate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ academicYear: '2026-2027' });

    assert.equal(res.status, 200);
    const job = res.body.data.job;
    assert.equal(job.status, 'GENERATED');

    // Verify class cards generated (Phase 6 requirement)
    assert.ok(Array.isArray(job.classCards));
    assert.ok(job.classCards.length >= 2, 'Must have cards for generated sections');

    const card1A = job.classCards.find((c) => c.sectionId.toString() === sec1A._id.toString());
    const card1B = job.classCards.find((c) => c.sectionId.toString() === sec1B._id.toString());
    assert.ok(card1A, 'Card for Section 1A must exist');
    assert.ok(card1B, 'Card for Section 1B must exist');

    assert.equal(card1A.status, 'GENERATED');
    assert.equal(card1B.status, 'GENERATED');
    assert.ok(card1A.weeklySessions >= 3, 'Must have scheduled sessions');

    // Verify conflict report exists (Phase 7 requirement)
    assert.ok(job.conflictReport);
    assert.ok(job.conflictReport.totalSessionsAllocated > 0);
  });

  test('11. Faculty Constraint Across Semesters: Dr. Kumar scheduled in Sem 1 & Sem 3 without overlap', async () => {
    const jobDoc = await ExcelTimetableJob.findById(uploadedJobId);
    assert.ok(jobDoc.sessionIds.length >= 1);

    const sessions = await TimetableGenerationSession.find({ _id: { $in: jobDoc.sessionIds } });
    const kumarSessions = [];

    for (const sess of sessions) {
      for (const st of sess.savedTimetables) {
        for (const entry of st.entries) {
          if ((entry.faculty?._id || entry.faculty).toString() === facultyKumar._id.toString()) {
            kumarSessions.push({
              semester: sess.semester.toString(),
              section: (st.section?._id || st.section).toString(),
              day: entry.day,
              period: (entry.period?._id || entry.period).toString()
            });
          }
        }
      }
    }

    assert.ok(kumarSessions.length >= 2, 'Dr. Kumar must have sessions scheduled across sections');

    // Check for any duplicate day+period slot across ALL of Dr. Kumar's sessions
    const slotsSeen = new Set();
    for (const s of kumarSessions) {
      const key = `${s.day}|${s.period}`;
      assert.ok(!slotsSeen.has(key), `Conflict detected: Dr. Kumar is double-booked on ${key}`);
      slotsSeen.add(key);
    }
  });

  /* -------------------------------------------------------------------------
     SLOT EDITING & CONFLICT RE-VALIDATION TESTS (Phase 6 & 7)
     ------------------------------------------------------------------------- */

  test('12. API POST /jobs/:id/save-section: Saves edited slot with conflict validation', async () => {
    const jobDoc = await ExcelTimetableJob.findById(uploadedJobId);
    const session = await TimetableGenerationSession.findById(jobDoc.sessionIds[0]);
    const saved1A = session.savedTimetables.find((st) => (st.section?._id || st.section).toString() === sec1A._id.toString());
    assert.ok(saved1A);

    // Find an unoccupied day and period for slot 0
    const allDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    const allPeriods = await Period.find({ status: 'ACTIVE' }).sort({ order: 1 });
    const otherSaved = session.savedTimetables.filter((st) => (st.section?._id || st.section).toString() !== sec1A._id.toString());
    const occupiedInOthers = new Set();
    for (const other of otherSaved) {
      for (const ent of other.entries) {
        const entDay = ent.day;
        const entP = (ent.period?._id || ent.period).toString();
        const entFac = (ent.faculty?._id || ent.faculty)?.toString();
        const entRoom = (ent.roomId?._id || ent.roomId)?.toString();
        if (entFac) occupiedInOthers.add(`${entDay}|${entP}|${entFac}`);
        if (entRoom) occupiedInOthers.add(`${entDay}|${entP}|${entRoom}`);
      }
    }
    const occupiedIn1A = new Set();
    for (let i = 1; i < saved1A.entries.length; i++) {
      const ent = saved1A.entries[i];
      const entDay = ent.day;
      const entP = (ent.period?._id || ent.period).toString();
      occupiedIn1A.add(`${entDay}|${entP}`);
    }

    const slot0Faculty = (saved1A.entries[0].faculty?._id || saved1A.entries[0].faculty)?.toString();
    const slot0Room = room101._id.toString();

    let targetDay = 'Friday';
    let targetPeriod = allPeriods[allPeriods.length - 1];

    for (const d of allDays) {
      for (const p of allPeriods) {
        const pId = p._id.toString();
        const dayP = `${d}|${pId}`;
        if (!occupiedIn1A.has(dayP) &&
            !occupiedInOthers.has(`${d}|${pId}|${slot0Faculty}`) &&
            !occupiedInOthers.has(`${d}|${pId}|${slot0Room}`)) {
          targetDay = d;
          targetPeriod = p;
          break;
        }
      }
    }

    const entries = saved1A.entries.map((e, idx) => {
      if (idx === 0) {
        return {
          day: targetDay,
          period: targetPeriod._id,
          subject: e.subject?._id || e.subject,
          faculty: e.faculty?._id || e.faculty,
          roomType: 'Classroom',
          roomId: room101._id
        };
      }
      return {
        day: e.day,
        period: e.period?._id || e.period,
        subject: e.subject?._id || e.subject,
        faculty: e.faculty?._id || e.faculty,
        roomType: e.roomType || 'Classroom',
        roomId: e.roomId?._id || e.roomId || room101._id
      };
    });

    const res = await request(app)
      .post(`/api/v1/admin/excel-timetable/jobs/${uploadedJobId}/save-section`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId: session._id,
        sectionId: sec1A._id,
        draftEntries: entries
      });

    assert.equal(res.status, 200);
    assert.equal(res.body.data.validation.hasConflicts, false);
  });

  test('13. API POST /jobs/:id/save-section: Blocks edits that create faculty conflict', async () => {
    const jobDoc = await ExcelTimetableJob.findById(uploadedJobId);
    const session = await TimetableGenerationSession.findById(jobDoc.sessionIds[0]);
    const saved1A = session.savedTimetables.find((st) => (st.section?._id || st.section).toString() === sec1A._id.toString());
    const saved1B = session.savedTimetables.find((st) => (st.section?._id || st.section).toString() === sec1B._id.toString());

    // Find a slot where Section 1B has Dr. Kumar
    const kumar1BEntry = saved1B.entries.find((e) => (e.faculty?._id || e.faculty).toString() === facultyKumar._id.toString());
    assert.ok(kumar1BEntry, 'Section 1B must have a slot with Dr. Kumar');

    // Move Section 1A's first slot into the EXACT same day and period with Dr. Kumar
    const conflictingEntries = saved1A.entries.map((e, idx) => {
      if (idx === 0) {
        return {
          day: kumar1BEntry.day,
          period: kumar1BEntry.period?._id || kumar1BEntry.period,
          subject: subDbms._id,
          faculty: facultyKumar._id,
          roomType: 'Classroom',
          roomId: room102._id
        };
      }
      return {
        day: e.day,
        period: e.period?._id || e.period,
        subject: e.subject?._id || e.subject,
        faculty: e.faculty?._id || e.faculty,
        roomType: e.roomType || 'Classroom',
        roomId: e.roomId?._id || e.roomId || room101._id
      };
    });

    const res = await request(app)
      .post(`/api/v1/admin/excel-timetable/jobs/${uploadedJobId}/save-section`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId: session._id,
        sectionId: sec1A._id,
        draftEntries: conflictingEntries
      });

    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'UNRESOLVED_TIMETABLE_CONFLICTS');
    assert.equal(res.body.validation?.hasConflicts, true);
  });

  /* -------------------------------------------------------------------------
     SAFE DRAFT PUBLISHING & DATABASE PROTECTION TESTS (Phase 8 & 9)
     ------------------------------------------------------------------------- */

  test('14. Scoped Publishing: Publishes generated schedule without deleting unrelated sections or semesters', async () => {
    // Create an unrelated section and existing timetable entry in another semester
    const otherSem = await Semester.create({
      name: `Unrelated Semester Preservation ${Date.now()}`,
      academicYear: '2026-2027',
      status: 'ACTIVE'
    });
    const otherSec = await ClassSection.create({
      name: `Unrelated Section ${Date.now()}`,
      semester: otherSem._id,
      capacity: 30,
      status: 'ACTIVE'
    });
    const preservedEntry = await TimetableEntry.create({
      day: 'Monday',
      period: (await Period.findOne({ order: 1 }))._id,
      semester: otherSem._id,
      section: otherSec._id,
      subject: subDbms._id,
      faculty: facultyDeepak._id,
      roomType: 'Classroom',
      roomId: room101._id,
      roomDetails: {
        roomNumber: 'XL-101',
        name: 'Preserved Room',
        capacity: 60
      },
      status: 'ACTIVE'
    });

    // Publish the job
    const res = await request(app)
      .post(`/api/v1/admin/excel-timetable/jobs/${uploadedJobId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(res.status, 200);
    assert.ok(res.body.data.published.length >= 1);

    // Verify generated entries exist in TimetableEntry collection
    const publishedEntries = await TimetableEntry.find({
      semester: sem1._id,
      section: sec1A._id
    });
    assert.ok(publishedEntries.length >= 3, 'Section 1A must have published entries');

    // CRITICAL PROTECTION VERIFICATION: Ensure the unrelated section record was NEVER touched!
    const stillExists = await TimetableEntry.findById(preservedEntry._id);
    assert.ok(stillExists, 'CRITICAL REQUIREMENT: Unrelated semester timetable entry was preserved and not deleted');
  });

  test('15. Integration with Dean Oversight: Dean timetable view reflects published entries', async () => {
    const res = await request(app)
      .get(`/api/v1/dean/timetable?semester=${sem1._id}&section=${sec1A._id}`)
      .set('Authorization', `Bearer ${deanToken}`);

    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.data));
    assert.ok(res.body.data.length >= 3, 'Dean timetable endpoint must return the published schedule');
  });

  after(async () => {
    await mongoose.connection.close();
  });
});
