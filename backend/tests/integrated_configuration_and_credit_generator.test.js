const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const path = require('path');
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
const FacultyAssignment = require('../src/models/FacultyAssignment');
const TimetableGenerationSession = require('../src/models/TimetableGenerationSession');
const {
  calculateSessionRequirements,
  DEFAULT_ACADEMIC_DAYS,
  FULL_ACADEMIC_DAYS
} = require('../src/services/academicRulesService');
const {
  generateTimetableForSection,
  validateDraftSchedule,
  getConsecutivePeriodPairs
} = require('../src/services/timetableGeneratorService');

describe('Campus Synq — Integrated Configuration & Credit-Based Timetable Generator Suite', () => {
  let adminToken;
  let allPeriods;
  let testSemester;
  let testSectionA;
  let testSectionB;
  let testClassrooms = [];
  let testLabs = [];
  let testFaculties = [];
  let theory3CrSubject;
  let theory4CrSubject;
  let practical4CrSubject;

  before(async () => {
    if (mongoose.connection.readyState === 0) {
      await connectDB();
    }

    // 1. Authenticate Admin
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@campussynq.com', password: 'Password123' });
    adminToken = loginRes.body?.data?.token;

    // 2. Load and verify Authoritative Institutional Periods P1-P7
    allPeriods = await Period.find({ status: 'ACTIVE' }).sort({ order: 1 }).lean();
    assert.ok(allPeriods.length >= 7, 'Expected at least 7 active institutional periods');

    // 3. Setup Isolated Test Scope
    testSemester = await Semester.findOneAndUpdate(
      { name: 'Semester 7 Test Scope', academicYear: '2026-2027' },
      { name: 'Semester 7 Test Scope', academicYear: '2026-2027', status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    testSectionA = await ClassSection.findOneAndUpdate(
      { name: 'IT Section A (Test)', semester: testSemester._id },
      { name: 'IT Section A (Test)', semester: testSemester._id, capacity: 55, status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    testSectionB = await ClassSection.findOneAndUpdate(
      { name: 'IT Section B (Test)', semester: testSemester._id },
      { name: 'IT Section B (Test)', semester: testSemester._id, capacity: 55, status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    // Classrooms
    const cr1 = await Classroom.findOneAndUpdate(
      { roomNumber: 'ICR-901' },
      { roomNumber: 'ICR-901', capacity: 60, status: 'ACTIVE' },
      { upsert: true, new: true }
    );
    const cr2 = await Classroom.findOneAndUpdate(
      { roomNumber: 'ICR-902' },
      { roomNumber: 'ICR-902', capacity: 60, status: 'ACTIVE' },
      { upsert: true, new: true }
    );
    testClassrooms = [cr1, cr2];

    // Labs
    const lab1 = await Lab.findOneAndUpdate(
      { labNumber: 'ILAB-801' },
      { labNumber: 'ILAB-801', labName: 'Advanced Computing Lab', capacity: 40, status: 'ACTIVE' },
      { upsert: true, new: true }
    );
    const lab2 = await Lab.findOneAndUpdate(
      { labNumber: 'ILAB-802' },
      { labNumber: 'ILAB-802', labName: 'Systems Engineering Lab', capacity: 40, status: 'ACTIVE' },
      { upsert: true, new: true }
    );
    testLabs = [lab1, lab2];

    // Faculties
    const facA = await Faculty.findOneAndUpdate(
      { officialEmail: 'it.fac.alpha@campussynq.com' },
      {
        fullName: 'Dr. Alan Turing',
        facultyId: 'FAC-IT-01',
        officialEmail: 'it.fac.alpha@campussynq.com',
        personalEmail: 'turing.personal@example.com',
        phone: '9876543111',
        designation: 'Professor',
        department: 'Information Technology',
        role: 'FACULTY',
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );
    const facB = await Faculty.findOneAndUpdate(
      { officialEmail: 'it.fac.beta@campussynq.com' },
      {
        fullName: 'Dr. Grace Hopper',
        facultyId: 'FAC-IT-02',
        officialEmail: 'it.fac.beta@campussynq.com',
        personalEmail: 'hopper.personal@example.com',
        phone: '9876543112',
        designation: 'Associate Professor',
        department: 'Information Technology',
        role: 'FACULTY',
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );
    const facC = await Faculty.findOneAndUpdate(
      { officialEmail: 'it.fac.gamma@campussynq.com' },
      {
        fullName: 'Dr. Claude Shannon',
        facultyId: 'FAC-IT-03',
        officialEmail: 'it.fac.gamma@campussynq.com',
        personalEmail: 'shannon.personal@example.com',
        phone: '9876543113',
        designation: 'Assistant Professor',
        department: 'Information Technology',
        role: 'FACULTY',
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );
    testFaculties = [facA, facB, facC];

    // Subjects
    theory3CrSubject = await Subject.findOneAndUpdate(
      { code: 'IT701' },
      {
        name: 'Machine Learning',
        code: 'IT701',
        credits: 3,
        subjectType: 'Theory',
        semester: testSemester._id,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    theory4CrSubject = await Subject.findOneAndUpdate(
      { code: 'IT702' },
      {
        name: 'AI driven Cloud and Edge Computing',
        code: 'IT702',
        credits: 4,
        subjectType: 'Theory',
        semester: testSemester._id,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    practical4CrSubject = await Subject.findOneAndUpdate(
      { code: 'IT703P' },
      {
        name: 'Database Engineering Lab',
        code: 'IT703P',
        credits: 4,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        semester: testSemester._id,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    // Clean previous test assignments
    await FacultyAssignment.deleteMany({
      semester: testSemester._id,
      section: { $in: [testSectionA._id, testSectionB._id] }
    });
    await TimetableGenerationSession.deleteMany({
      semester: testSemester._id
    });
  });

  after(async () => {
    await FacultyAssignment.deleteMany({
      semester: testSemester._id,
      section: { $in: [testSectionA._id, testSectionB._id] }
    });
    await TimetableGenerationSession.deleteMany({
      semester: testSemester._id
    });
    await mongoose.connection.close();
  });

  test('1. Credit-to-Session Calculation: 3-credit theory requires 3 sessions (50 min)', () => {
    const rules = calculateSessionRequirements({ credits: 3, subjectType: 'Theory' });
    assert.equal(rules.weeklySessions, 3);
    assert.equal(rules.sessionDurationMinutes, 50);
    assert.equal(rules.periodsPerSession, 1);
    assert.equal(rules.totalWeeklyPeriods, 3);
    assert.equal(rules.isLab, false);
  });

  test('2. Credit-to-Session Calculation: 4-credit theory requires 4 sessions (50 min)', () => {
    const rules = calculateSessionRequirements({ credits: 4, subjectType: 'Theory' });
    assert.equal(rules.weeklySessions, 4);
    assert.equal(rules.sessionDurationMinutes, 50);
    assert.equal(rules.periodsPerSession, 1);
    assert.equal(rules.totalWeeklyPeriods, 4);
    assert.equal(rules.isLab, false);
  });

  test('3. Credit-to-Session Calculation: 4-credit practical requires 2 lab sessions of 100 min each (4 periods total on 2 distinct days)', () => {
    const rules = calculateSessionRequirements({ credits: 4, subjectType: 'Practical' });
    assert.equal(rules.weeklySessions, 2, 'Practical subject must have exactly 2 weekly sessions');
    assert.equal(rules.sessionDurationMinutes, 100);
    assert.equal(rules.periodsPerSession, 2);
    assert.equal(rules.totalWeeklyPeriods, 4);
    assert.equal(rules.isLab, true);
    assert.equal(rules.requiredVenueType, 'Lab');
  });

  test('4. Authoritative Institutional Periods: P1-P7 match required start and end times and lunch gap', async () => {
    const expected = [
      { periodNumber: 'P1', startTime: '9:00 AM', endTime: '9:50 AM', order: 1 },
      { periodNumber: 'P2', startTime: '10:00 AM', endTime: '10:50 AM', order: 2 },
      { periodNumber: 'P3', startTime: '11:00 AM', endTime: '11:50 AM', order: 3 },
      { periodNumber: 'P4', startTime: '12:00 PM', endTime: '12:50 PM', order: 4 },
      { periodNumber: 'P5', startTime: '1:40 PM', endTime: '2:30 PM', order: 5 },
      { periodNumber: 'P6', startTime: '2:40 PM', endTime: '3:30 PM', order: 6 },
      { periodNumber: 'P7', startTime: '3:40 PM', endTime: '4:30 PM', order: 7 }
    ];

    const activePeriods = await Period.find({ status: 'ACTIVE' }).sort({ order: 1 }).lean();
    for (const exp of expected) {
      const actual = activePeriods.find((p) => p.periodNumber === exp.periodNumber);
      assert.ok(actual, `Missing active period ${exp.periodNumber}`);
      assert.equal(actual.startTime, exp.startTime, `Mismatch start time for ${exp.periodNumber}`);
      assert.equal(actual.endTime, exp.endTime, `Mismatch end time for ${exp.periodNumber}`);
      assert.equal(actual.order, exp.order, `Mismatch order for ${exp.periodNumber}`);
    }

    // Verify continuous period pairs: (P4, P5) must NEVER form a continuous pair across 12:50-1:40 lunch
    const pairs = getConsecutivePeriodPairs(activePeriods);
    const hasP4P5Pair = pairs.some(
      (pr) => pr.first.periodNumber === 'P4' && pr.second.periodNumber === 'P5'
    );
    assert.equal(hasP4P5Pair, false, 'P4 and P5 must not form a consecutive pair across lunch break');
  });

  test('5. Saturday Half-Day Enforcement: Maximum 3 teaching periods (P1, P2, P3 only) and P4-P7 rejected', async () => {
    const p1 = allPeriods.find((p) => p.periodNumber === 'P1');
    const p2 = allPeriods.find((p) => p.periodNumber === 'P2');
    const p3 = allPeriods.find((p) => p.periodNumber === 'P3');
    const p4 = allPeriods.find((p) => p.periodNumber === 'P4');

    // Attempting P4 on Saturday triggers INVALID_SATURDAY_PERIOD
    const saturdayWithP4 = [
      {
        _id: new mongoose.Types.ObjectId(),
        section: testSectionA._id,
        day: 'Saturday',
        period: p4._id,
        subject: theory3CrSubject._id,
        faculty: testFaculties[0]._id,
        roomId: testClassrooms[0]._id
      }
    ];

    const valResult = await validateDraftSchedule({
      draftEntries: saturdayWithP4,
      semesterId: testSemester._id,
      sectionId: testSectionA._id,
      savedTimetables: []
    });

    assert.equal(valResult.isValid, false);
    assert.ok(
      valResult.conflicts.some((c) => c.type === 'INVALID_SATURDAY_PERIOD'),
      'Expected INVALID_SATURDAY_PERIOD conflict for P4 on Saturday'
    );

    // 4 periods on Saturday triggers SATURDAY_LIMIT_EXCEEDED
    const fourPeriodsSaturday = [p1, p2, p3, p4].map((p) => ({
      _id: new mongoose.Types.ObjectId(),
      section: testSectionA._id,
      day: 'Saturday',
      period: p._id,
      subject: theory3CrSubject._id,
      faculty: testFaculties[0]._id,
      roomId: testClassrooms[0]._id
    }));

    const limitResult = await validateDraftSchedule({
      draftEntries: fourPeriodsSaturday,
      semesterId: testSemester._id,
      sectionId: testSectionA._id,
      savedTimetables: []
    });

    assert.equal(limitResult.isValid, false);
    assert.ok(
      limitResult.conflicts.some((c) => c.type === 'SATURDAY_LIMIT_EXCEEDED'),
      'Expected SATURDAY_LIMIT_EXCEEDED conflict for 4 periods on Saturday'
    );
  });

  test('6. Removal of Arbitrary 6-Hour Daily Cap: Class can utilize 7 periods on Monday-Friday when required', async () => {
    const mondaySevenEntries = allPeriods.slice(0, 7).map((p) => ({
      _id: new mongoose.Types.ObjectId(),
      section: testSectionA._id,
      day: 'Monday',
      period: p._id,
      subject: theory3CrSubject._id,
      faculty: testFaculties[0]._id,
      roomId: testClassrooms[0]._id
    }));

    const valResult = await validateDraftSchedule({
      draftEntries: mondaySevenEntries,
      semesterId: testSemester._id,
      sectionId: testSectionA._id,
      savedTimetables: []
    });

    // Confirms that 7 periods on Monday does NOT trigger DAILY_PERIOD_LIMIT_EXCEEDED
    const hasDailyExceeded = valResult.conflicts.some((c) => c.type === 'DAILY_PERIOD_LIMIT_EXCEEDED');
    assert.equal(hasDailyExceeded, false, '7 valid teaching periods on a weekday must not be rejected by an obsolete 6-period limit');
  });

  test('7. End-to-End Generation & Subject Name Display: Generates complete weekly schedule with subject names populated', async () => {
    // Configure FacultyAssignments for Section A:
    // IT701 (3 cr theory = 3 sessions)
    // IT702 (4 cr theory = 4 sessions)
    // IT703P (4 cr practical = 4 lab sessions = 8 periods)
    // Total periods = 3 + 4 + 8 = 15 periods across Mon-Sat
    const assign1 = await FacultyAssignment.findOneAndUpdate(
      { semester: testSemester._id, section: testSectionA._id, subject: theory3CrSubject._id },
      {
        semester: testSemester._id,
        section: testSectionA._id,
        subject: theory3CrSubject._id,
        faculty: testFaculties[0]._id,
        credits: 3,
        subjectType: 'Theory',
        weeklySessions: 3,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    const assign2 = await FacultyAssignment.findOneAndUpdate(
      { semester: testSemester._id, section: testSectionA._id, subject: theory4CrSubject._id },
      {
        semester: testSemester._id,
        section: testSectionA._id,
        subject: theory4CrSubject._id,
        faculty: testFaculties[1]._id,
        credits: 4,
        subjectType: 'Theory',
        weeklySessions: 4,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    const assign3 = await FacultyAssignment.findOneAndUpdate(
      { semester: testSemester._id, section: testSectionA._id, subject: practical4CrSubject._id },
      {
        semester: testSemester._id,
        section: testSectionA._id,
        subject: practical4CrSubject._id,
        faculty: testFaculties[2]._id,
        credits: 4,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        weeklySessions: 4,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    // Run Generator
    const genResult = await generateTimetableForSection({
      semesterId: testSemester._id,
      sectionId: testSectionA._id,
      savedTimetables: []
    });

    assert.equal(genResult.success, true, `Generation failed: ${genResult.reason}`);
    const entries = genResult.draftEntries || genResult.timetable;
    assert.ok(Array.isArray(entries), 'Timetable entries must be returned');
    assert.equal(entries.length, 11, 'Expected exactly 11 allocated periods (3 ML + 4 AI Cloud + 4 DB Lab)');

    // Verify all entries contain populated subject names
    for (const entry of entries) {
      assert.ok(entry.subject, 'Entry must contain subject reference');
      assert.ok(entry.subject.name, 'Entry subject must have readable name');
      assert.ok(['Machine Learning', 'AI driven Cloud and Edge Computing', 'Database Engineering Lab'].includes(entry.subject.name),
        `Unexpected subject name: ${entry.subject.name}`);
    }

    // Verify theory counts
    const mlEntries = entries.filter((e) => e.subject.name === 'Machine Learning');
    assert.equal(mlEntries.length, 3, '3-credit ML must receive exactly 3 sessions');

    const aiCloudEntries = entries.filter((e) => e.subject.name === 'AI driven Cloud and Edge Computing');
    assert.equal(aiCloudEntries.length, 4, '4-credit AI Cloud must receive exactly 4 sessions');

    // Verify lab continuous periods (Super Prompt Requirement 2: 2 sessions of 2 periods each on 2 distinct days)
    const dbLabEntries = entries.filter((e) => e.subject.name === 'Database Engineering Lab');
    assert.equal(dbLabEntries.length, 4, '4-credit DB Lab must receive exactly 4 periods (2 sessions of 2 periods each)');
    assert.ok(dbLabEntries.every((e) => e.isContinuousLab === true), 'All lab entries must have isContinuousLab = true');
    const dbLabDays = new Set(dbLabEntries.map((e) => e.day));
    assert.equal(dbLabDays.size, 2, 'Practical subject must be scheduled on exactly 2 distinct weekdays');

    // Verify Saturday restriction: max 3 teaching periods, only P1-P3
    const saturdayEntries = entries.filter((e) => e.day === 'Saturday');
    assert.ok(saturdayEntries.length <= 3, `Saturday must not exceed 3 periods (got ${saturdayEntries.length})`);
    for (const satEntry of saturdayEntries) {
      const pNum = satEntry.period.periodNumber;
      assert.ok(['P1', 'P2', 'P3'].includes(pNum), `Saturday period must be P1, P2, or P3, got ${pNum}`);
    }

    // Validate using validateDraftSchedule
    const audit = await validateDraftSchedule({
      draftEntries: entries,
      semesterId: testSemester._id,
      sectionId: testSectionA._id,
      savedTimetables: []
    });
    assert.equal(audit.isValid, true, `Audit reported conflicts: ${JSON.stringify(audit.conflicts)}`);
    assert.equal(audit.isComplete, true, 'Audit must confirm all session requirements are complete');
  });

  test('8. API Workflow: Start Generation Session via POST /api/v1/admin/timetable-generator/session returns complete draft', async () => {
    const sessionRes = await request(app)
      .post('/api/v1/admin/timetable-generator/session')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYear: '2026-2027',
        semesterId: testSemester._id,
        sectionId: testSectionA._id,
        forceNew: true
      });

    assert.equal(sessionRes.status, 201);
    assert.equal(sessionRes.body.success, true);
    assert.ok(sessionRes.body.data?.session, 'Session document must be returned');

    const draftEntries = sessionRes.body.data.session.draftTimetable;
    assert.ok(Array.isArray(draftEntries));
    assert.equal(draftEntries.length, 11);

    // Verify subject names in API response
    for (const item of draftEntries) {
      assert.ok(item.subject?.name, 'API draft entries must include populated subject.name');
      assert.ok(!item.day.includes('Sunday'), 'Sunday must not be scheduled');
    }
  });
});
