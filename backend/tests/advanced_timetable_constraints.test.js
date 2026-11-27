/**
 * Campus Synq — Master Test Suite: Advanced Timetable Generation Constraints & Faculty PDF Export
 *
 * Verifies:
 * 1. RULE 1: Faculty Daily Workload Distribution (Target 4 sessions: 2 Morning, 2 Afternoon)
 * 2. RULE 2: Subject Repetition Restriction (Max 2 occurrences/day per section; 3+ blocked; continuous lab counts as 1)
 * 3. RULE 3: Mixed & Balanced Allocation (Repetitive daily pattern detection and varied scheduling)
 * 4. Timetable Validation Engine (faculty workload breakdown, target deficit, repetition checks, pattern report)
 * 5. Faculty PDF Export:
 *    - Native PDF binary streaming with %PDF magic header
 *    - Authenticated endpoint strictly scoped to req.user._id
 *    - 401 on unauthenticated call, 403 on non-faculty role
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const mongoose = require('mongoose');
const request = require('supertest');
const jwt = require('jsonwebtoken');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const app = require('../src/app');
const { generateToken } = require('../src/utils/jwt');
const Admin = require('../src/models/Admin');
const Semester = require('../src/models/Semester');
const ClassSection = require('../src/models/ClassSection');
const Subject = require('../src/models/Subject');
const Faculty = require('../src/models/Faculty');
const Period = require('../src/models/Period');
const Classroom = require('../src/models/Classroom');
const TimetableEntry = require('../src/models/TimetableEntry');

const {
  isMorningPeriod,
  validateDraftSchedule
} = require('../src/services/timetableGeneratorService');

describe('Campus Synq — Advanced Timetable Constraints & Faculty PDF Export Suite', () => {
  let testFaculty;
  let testFacultyToken;
  let unauthorizedDeanToken;
  let testSemester;
  let testSection;
  let testSubjects = [];
  let testPeriods = [];
  let testClassroom;

  before(async () => {
    const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/campus_synq';
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(mongoUri);
    }

    // 1. Create test Faculty and generate valid token
    testFaculty = await Faculty.findOneAndUpdate(
      { officialEmail: 'test.advanced.faculty@campussynq.edu' },
      {
        fullName: 'Dr. Advanced Constraints Faculty',
        facultyId: 'FAC_ADV_001',
        officialEmail: 'test.advanced.faculty@campussynq.edu',
        password: '$2a$10$abcdefghijklmnopqrstuv',
        designation: 'Associate Professor',
        department: 'Department of Computer Science (PG)',
        role: 'FACULTY',
        status: 'ACTIVE'
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    testFacultyToken = generateToken({
      userId: testFaculty._id,
      role: 'FACULTY',
      email: testFaculty.officialEmail
    });

    // Create a Dean user to test role-based access control (403 for non-faculty on faculty-only route)
    const testDean = await Admin.findOneAndUpdate(
      { email: 'test.dean.adv@campussynq.edu' },
      {
        name: 'Dean Test User',
        email: 'test.dean.adv@campussynq.edu',
        password: '$2a$10$abcdefghijklmnopqrstuv',
        role: 'DEAN',
        status: 'ACTIVE'
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    unauthorizedDeanToken = generateToken({
      userId: testDean._id,
      role: 'DEAN',
      email: testDean.email
    });

    // 2. Test Semester & Section
    testSemester = await Semester.findOneAndUpdate(
      { name: 'TEST ADV CONSTRAINTS SEM 2026', academicYear: '2025-2026' },
      { name: 'TEST ADV CONSTRAINTS SEM 2026', academicYear: '2025-2026', status: 'ACTIVE' },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    testSection = await ClassSection.findOneAndUpdate(
      { name: 'TEST ADV SEC A', semester: testSemester._id },
      { name: 'TEST ADV SEC A', semester: testSemester._id, status: 'ACTIVE' },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // 3. Test Subjects
    const subA = await Subject.findOneAndUpdate(
      { code: 'ADV_SUB_A', semester: testSemester._id },
      { name: 'Cloud Computing Architecture', code: 'ADV_SUB_A', credits: 4, subjectType: 'Theory', semester: testSemester._id, status: 'ACTIVE' },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const subB = await Subject.findOneAndUpdate(
      { code: 'ADV_SUB_B', semester: testSemester._id },
      { name: 'Distributed Databases', code: 'ADV_SUB_B', credits: 4, subjectType: 'Theory', semester: testSemester._id, status: 'ACTIVE' },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const subC = await Subject.findOneAndUpdate(
      { code: 'ADV_SUB_C', semester: testSemester._id },
      { name: 'Cyber Security Lab', code: 'ADV_SUB_C', credits: 4, subjectType: 'Practical', requiredVenueType: 'Lab', semester: testSemester._id, status: 'ACTIVE' },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    testSubjects = [subA, subB, subC];

    // 4. Test Periods (4 Morning, 3 Afternoon)
    const periodConfigs = [
      { periodNumber: 'P1', startTime: '09:00 AM', endTime: '09:50 AM', order: 1 },
      { periodNumber: 'P2', startTime: '10:00 AM', endTime: '10:50 AM', order: 2 },
      { periodNumber: 'P3', startTime: '11:00 AM', endTime: '11:50 AM', order: 3 },
      { periodNumber: 'P4', startTime: '12:00 PM', endTime: '12:50 PM', order: 4 },
      { periodNumber: 'P5', startTime: '01:40 PM', endTime: '02:30 PM', order: 5 },
      { periodNumber: 'P6', startTime: '02:30 PM', endTime: '03:20 PM', order: 6 },
      { periodNumber: 'P7', startTime: '03:30 PM', endTime: '04:20 PM', order: 7 }
    ];

    testPeriods = [];
    for (const pc of periodConfigs) {
      const p = await Period.findOneAndUpdate(
        { periodNumber: pc.periodNumber },
        { ...pc, isBreak: false, status: 'ACTIVE' },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      testPeriods.push(p);
    }

    testClassroom = await Classroom.findOneAndUpdate(
      { roomNumber: 'TEST_ADV_CR1' },
      { roomNumber: 'TEST_ADV_CR1', name: 'Test Advanced CR1', capacity: 60, status: 'ACTIVE' },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  });

  after(async () => {
    // Cleanup created test entries
    if (testFaculty) {
      await TimetableEntry.deleteMany({ faculty: testFaculty._id });
    }
    await mongoose.connection.close();
  });

  /* -------------------------------------------------------------------------
     PART 1: RULE 1 & PERIOD CLASSIFICATION (MORNING VS AFTERNOON)
     ------------------------------------------------------------------------- */

  test('1. Morning vs Afternoon Classification: Correctly splits periods before 1:00 PM vs after', () => {
    // P1 (9:00 AM) -> Morning
    assert.equal(isMorningPeriod(testPeriods[0]), true, 'P1 must be Morning');
    // P2 (10:00 AM) -> Morning
    assert.equal(isMorningPeriod(testPeriods[1]), true, 'P2 must be Morning');
    // P3 (11:00 AM) -> Morning
    assert.equal(isMorningPeriod(testPeriods[2]), true, 'P3 must be Morning');
    // P4 (12:00 PM) -> Morning
    assert.equal(isMorningPeriod(testPeriods[3]), true, 'P4 must be Morning');

    // P5 (1:40 PM) -> Afternoon
    assert.equal(isMorningPeriod(testPeriods[4]), false, 'P5 must be Afternoon');
    // P6 (2:30 PM) -> Afternoon
    assert.equal(isMorningPeriod(testPeriods[5]), false, 'P6 must be Afternoon');
    // P7 (3:30 PM) -> Afternoon
    assert.equal(isMorningPeriod(testPeriods[6]), false, 'P7 must be Afternoon');
  });

  /* -------------------------------------------------------------------------
     PART 2: RULE 1 WORKLOAD DISTRIBUTION & VALIDATION ENGINE
     ------------------------------------------------------------------------- */

  test('2. Faculty Daily Workload Audit: Computes morning, afternoon, total, and deficit vs target 4', async () => {
    // Construct balanced draft: 2 Morning (P1, P2) and 2 Afternoon (P5, P6) on Monday
    const draftEntries = [
      {
        day: 'Monday',
        period: testPeriods[0]._id,
        faculty: testFaculty._id,
        subject: testSubjects[0]._id,
        section: testSection._id,
        roomId: testClassroom._id,
        isContinuousLab: false
      },
      {
        day: 'Monday',
        period: testPeriods[1]._id,
        faculty: testFaculty._id,
        subject: testSubjects[0]._id,
        section: testSection._id,
        roomId: testClassroom._id,
        isContinuousLab: false
      },
      {
        day: 'Monday',
        period: testPeriods[4]._id,
        faculty: testFaculty._id,
        subject: testSubjects[1]._id,
        section: testSection._id,
        roomId: testClassroom._id,
        isContinuousLab: false
      },
      {
        day: 'Monday',
        period: testPeriods[5]._id,
        faculty: testFaculty._id,
        subject: testSubjects[1]._id,
        section: testSection._id,
        roomId: testClassroom._id,
        isContinuousLab: false
      }
    ];

    const validation = await validateDraftSchedule({
      draftEntries,
      semesterId: testSemester._id,
      sectionId: testSection._id
    });

    assert.ok(validation.facultyWorkloadSummary, 'Must include facultyWorkloadSummary');
    assert.equal(validation.facultyWorkloadSummary.length, 1);

    const facSummary = validation.facultyWorkloadSummary[0];
    assert.equal(facSummary.facultyId, testFaculty._id.toString());
    assert.equal(facSummary.weeklyTotalSessions, 4);

    const mondayStat = facSummary.dailyBreakdown.find((d) => d.day === 'Monday');
    assert.ok(mondayStat, 'Must include Monday breakdown');
    assert.equal(mondayStat.morning, 2, 'Must have 2 Morning sessions');
    assert.equal(mondayStat.afternoon, 2, 'Must have 2 Afternoon sessions');
    assert.equal(mondayStat.total, 4, 'Must have total 4 sessions');
    assert.equal(mondayStat.remainingDeficit, 0, 'Target deficit must be 0 (target 4 met)');
    assert.equal(mondayStat.status, 'Target Met (2 Morning, 2 Afternoon)');

    const tuesdayStat = facSummary.dailyBreakdown.find((d) => d.day === 'Tuesday');
    assert.equal(tuesdayStat.total, 0);
    assert.equal(tuesdayStat.remainingDeficit, 4);
  });

  test('3. Faculty Daily Limit: Flags FACULTY_EXCEEDS_DAILY_LIMIT when daily sessions exceed 4', async () => {
    // Schedule 5 sessions on Tuesday (exceeds daily target limit of 4)
    const draftEntries = [
      { day: 'Tuesday', period: testPeriods[0]._id, faculty: testFaculty._id, subject: testSubjects[0]._id, section: testSection._id, roomId: testClassroom._id },
      { day: 'Tuesday', period: testPeriods[1]._id, faculty: testFaculty._id, subject: testSubjects[0]._id, section: testSection._id, roomId: testClassroom._id },
      { day: 'Tuesday', period: testPeriods[2]._id, faculty: testFaculty._id, subject: testSubjects[1]._id, section: testSection._id, roomId: testClassroom._id },
      { day: 'Tuesday', period: testPeriods[4]._id, faculty: testFaculty._id, subject: testSubjects[1]._id, section: testSection._id, roomId: testClassroom._id },
      { day: 'Tuesday', period: testPeriods[5]._id, faculty: testFaculty._id, subject: testSubjects[0]._id, section: testSection._id, roomId: testClassroom._id }
    ];

    const validation = await validateDraftSchedule({
      draftEntries,
      semesterId: testSemester._id,
      sectionId: testSection._id
    });

    const excessConflict = validation.conflicts.find((c) => c.type === 'FACULTY_EXCEEDS_DAILY_LIMIT');
    assert.ok(excessConflict, 'Must flag FACULTY_EXCEEDS_DAILY_LIMIT when sessions exceed 4');
    assert.match(excessConflict.message, /Maximum allowed is 4 teaching sessions per day/);
    assert.equal(validation.isValid, false);
  });

  /* -------------------------------------------------------------------------
     PART 3: RULE 2 SUBJECT REPETITION RESTRICTION
     ------------------------------------------------------------------------- */

  test('4. Subject Repetition: Permits up to 2 occurrences per class per day, blocks 3+ occurrences', async () => {
    // 2 occurrences of Cloud Computing Architecture on Wednesday: Valid
    const validDraft = [
      { day: 'Wednesday', period: testPeriods[0]._id, faculty: testFaculty._id, subject: testSubjects[0]._id, section: testSection._id, roomId: testClassroom._id },
      { day: 'Wednesday', period: testPeriods[1]._id, faculty: testFaculty._id, subject: testSubjects[0]._id, section: testSection._id, roomId: testClassroom._id }
    ];

    const validVal = await validateDraftSchedule({
      draftEntries: validDraft,
      semesterId: testSemester._id,
      sectionId: testSection._id
    });

    const subRepeatConflict = validVal.conflicts.find((c) => c.type === 'SUBJECT_EXCEEDS_DAILY_LIMIT');
    assert.equal(subRepeatConflict, undefined, '2 occurrences per day must be permitted');

    // 3 occurrences of Cloud Computing Architecture on Wednesday: Strictly blocked
    const invalidDraft = [
      ...validDraft,
      { day: 'Wednesday', period: testPeriods[4]._id, faculty: testFaculty._id, subject: testSubjects[0]._id, section: testSection._id, roomId: testClassroom._id }
    ];

    const invalidVal = await validateDraftSchedule({
      draftEntries: invalidDraft,
      semesterId: testSemester._id,
      sectionId: testSection._id
    });

    const repeatConflict = invalidVal.conflicts.find((c) => c.type === 'SUBJECT_EXCEEDS_DAILY_LIMIT');
    assert.ok(repeatConflict, 'Must flag SUBJECT_EXCEEDS_DAILY_LIMIT when subject appears 3 times');
    assert.match(repeatConflict.message, /Maximum allowed is 2 occurrences per class per day/);
    assert.equal(invalidVal.isValid, false);
  });

  test('5. Continuous Practical Session: 2 continuous lab periods count as 1 lab session occurrence', async () => {
    const labLinkedId = new mongoose.Types.ObjectId().toString();
    const labDraft = [
      // 2 consecutive periods (P1, P2) representing ONE continuous 100-minute practical session
      {
        day: 'Thursday',
        period: testPeriods[0]._id,
        faculty: testFaculty._id,
        subject: testSubjects[2]._id,
        section: testSection._id,
        roomId: testClassroom._id,
        isContinuousLab: true,
        linkedSlotId: labLinkedId,
        labPeriodIndex: 1
      },
      {
        day: 'Thursday',
        period: testPeriods[1]._id,
        faculty: testFaculty._id,
        subject: testSubjects[2]._id,
        section: testSection._id,
        roomId: testClassroom._id,
        isContinuousLab: true,
        linkedSlotId: labLinkedId,
        labPeriodIndex: 2
      }
    ];

    const validation = await validateDraftSchedule({
      draftEntries: labDraft,
      semesterId: testSemester._id,
      sectionId: testSection._id
    });

    const subConflict = validation.conflicts.find((c) => c.type === 'SUBJECT_EXCEEDS_DAILY_LIMIT');
    assert.equal(subConflict, undefined, 'A 2-period continuous lab session must count as 1 session occurrence');

    const labSummary = validation.subjectRepetitionSummary.find((s) => s.subjectId === testSubjects[2]._id.toString());
    assert.ok(labSummary);
    assert.equal(labSummary.occurrences, 1, 'Lab occurrence count must be 1');
  });

  /* -------------------------------------------------------------------------
     PART 4: RULE 3 MIXED & BALANCED ALLOCATION
     ------------------------------------------------------------------------- */

  test('6. Mixed Timetable Pattern Detection: Identifies identical daily subject sequences across days', async () => {
    // Schedule identical sequence [Cloud, DB, CyberLab] on Monday AND Tuesday
    const repetitiveDraft = [
      // Monday
      { day: 'Monday', period: testPeriods[0]._id, faculty: testFaculty._id, subject: testSubjects[0]._id, section: testSection._id, roomId: testClassroom._id },
      { day: 'Monday', period: testPeriods[1]._id, faculty: testFaculty._id, subject: testSubjects[1]._id, section: testSection._id, roomId: testClassroom._id },
      { day: 'Monday', period: testPeriods[4]._id, faculty: testFaculty._id, subject: testSubjects[2]._id, section: testSection._id, roomId: testClassroom._id },
      // Tuesday (Identical sequence)
      { day: 'Tuesday', period: testPeriods[0]._id, faculty: testFaculty._id, subject: testSubjects[0]._id, section: testSection._id, roomId: testClassroom._id },
      { day: 'Tuesday', period: testPeriods[1]._id, faculty: testFaculty._id, subject: testSubjects[1]._id, section: testSection._id, roomId: testClassroom._id },
      { day: 'Tuesday', period: testPeriods[4]._id, faculty: testFaculty._id, subject: testSubjects[2]._id, section: testSection._id, roomId: testClassroom._id }
    ];

    const validation = await validateDraftSchedule({
      draftEntries: repetitiveDraft,
      semesterId: testSemester._id,
      sectionId: testSection._id
    });

    assert.ok(validation.patternReport, 'Must include patternReport');
    assert.equal(validation.patternReport.hasRepetitivePatterns, true, 'Must detect repetitive pattern between Mon and Tue');

    const patternWarning = validation.warnings.find((w) => w.type === 'REPETITIVE_DAILY_PATTERN');
    assert.ok(patternWarning, 'Must surface REPETITIVE_DAILY_PATTERN warning');
    assert.match(patternWarning.message, /identical subject sequence on Monday and Tuesday/);
  });

  /* -------------------------------------------------------------------------
     PART 5: FACULTY DASHBOARD PDF EXPORT & RBAC AUTHENTICATION
     ------------------------------------------------------------------------- */

  test('7. Faculty PDF Export: Rejects unauthenticated request with 401', async () => {
    const res = await request(app)
      .get('/api/v1/faculty/timetable/pdf');

    assert.equal(res.status, 401, 'Unauthenticated request must return 401');
  });

  test('8. Faculty PDF Export: Rejects non-faculty role with 403', async () => {
    const res = await request(app)
      .get('/api/v1/faculty/timetable/pdf')
      .set('Authorization', `Bearer ${unauthorizedDeanToken}`);

    assert.equal(res.status, 403, 'Dean token must be rejected with 403 Forbidden for faculty portal');
  });

  test('9. Faculty PDF Export: Streams valid PDF with headers for authenticated faculty', async () => {
    // Seed at least one active entry for testFaculty
    await TimetableEntry.create({
      semester: testSemester._id,
      section: testSection._id,
      day: 'Monday',
      period: testPeriods[0]._id,
      subject: testSubjects[0]._id,
      faculty: testFaculty._id,
      roomId: testClassroom._id,
      roomType: 'Classroom',
      roomDetails: {
        roomNumber: 'TEST_ADV_CR1',
        name: 'Test Advanced CR1',
        capacity: 60
      },
      status: 'ACTIVE',
      academicYear: '2025-2026'
    });

    const res = await request(app)
      .get('/api/v1/faculty/timetable/pdf')
      .set('Authorization', `Bearer ${testFacultyToken}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    assert.equal(res.status, 200, 'Must return HTTP 200');
    assert.match(res.headers['content-type'], /application\/pdf/, 'Content-Type must be application/pdf');
    assert.match(res.headers['content-disposition'], /attachment; filename="Faculty_Timetable_FAC_ADV_001\.pdf"/);

    const pdfBuffer = res.body;
    assert.ok(pdfBuffer && pdfBuffer.length > 500, `PDF buffer length must be > 500 bytes (got ${pdfBuffer?.length})`);

    // Verify PDF Magic Header (%PDF-1.)
    const pdfMagic = pdfBuffer.slice(0, 5).toString('ascii');
    assert.equal(pdfMagic, '%PDF-', 'Buffer must begin with valid PDF magic bytes (%PDF-)');
  });

  test('10. Faculty PDF Export: Endpoint alias /timetable/export/pdf works identically', async () => {
    const res = await request(app)
      .get('/api/v1/faculty/timetable/export/pdf')
      .set('Authorization', `Bearer ${testFacultyToken}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    assert.equal(res.status, 200, 'Alias route must return HTTP 200');
    assert.match(res.headers['content-type'], /application\/pdf/);
    const pdfMagic = res.body.slice(0, 5).toString('ascii');
    assert.equal(pdfMagic, '%PDF-');
  });
});
