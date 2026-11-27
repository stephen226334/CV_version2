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
const TimetableEntry = require('../src/models/TimetableEntry');
const TimetableGenerationSession = require('../src/models/TimetableGenerationSession');
const {
  calculateSessionRequirements,
  validateWorkloadCapacity
} = require('../src/services/academicRulesService');
const {
  generateTimetableForSection,
  validateDraftSchedule
} = require('../src/services/timetableGeneratorService');

describe('Campus Synq — Super Prompt Bug Fix & End-to-End Integration Test Suite', () => {
  let adminToken;
  let testSemester2026;
  let testSemester2027;
  let sectionA;
  let sectionB;
  let testFaculty1;
  let testFaculty2;
  let testFaculty3;
  let facultyToken1;
  let testClassroom1;
  let testClassroom2;
  let testLab1;
  let testLab2;
  let theory3CrSubject;
  let theory4CrSubject;
  let practicalSubject;

  before(async () => {
    if (mongoose.connection.readyState === 0) {
      await connectDB();
    }

    // 1. Authenticate Admin
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@campussynq.com', password: 'Password123' });
    adminToken = loginRes.body?.data?.token;
    assert.ok(adminToken, 'Admin token required');

    // 2. Setup Academic Years & Semesters
    testSemester2026 = await Semester.findOneAndUpdate(
      { name: 'Semester SP-2026', academicYear: '2026-2027' },
      { name: 'Semester SP-2026', academicYear: '2026-2027', status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    testSemesterBeta = await Semester.findOneAndUpdate(
      { name: 'Semester SP-Beta', academicYear: '2026-2027' },
      { name: 'Semester SP-Beta', academicYear: '2026-2027', status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    testSemester2027 = await Semester.findOneAndUpdate(
      { name: 'Semester SP-2027', academicYear: '2027-2028' },
      { name: 'Semester SP-2027', academicYear: '2027-2028', status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    // 3. Sections
    sectionA = await ClassSection.findOneAndUpdate(
      { name: 'SP Section Alpha', semester: testSemester2026._id },
      { name: 'SP Section Alpha', semester: testSemester2026._id, capacity: 60, status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    sectionB = await ClassSection.findOneAndUpdate(
      { name: 'SP Section Beta', semester: testSemesterBeta._id },
      { name: 'SP Section Beta', semester: testSemesterBeta._id, capacity: 60, status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    // 4. Faculties (use delete + create so bcrypt hashes password via pre-save hook)
    await Faculty.deleteMany({
      officialEmail: {
        $in: [
          'sp.faculty1@campussynq.com',
          'sp.faculty2@campussynq.com',
          'sp.faculty3@campussynq.com'
        ]
      }
    });

    testFaculty1 = await Faculty.create({
      facultyId: 'SP-FAC-01',
      fullName: 'Dr. Evelyn Reed',
      personalEmail: 'sp.faculty1.personal@gmail.com',
      officialEmail: 'sp.faculty1@campussynq.com',
      phone: '+91 9876543211',
      password: 'Password123',
      department: 'Computer Science',
      designation: 'Professor',
      status: 'ACTIVE'
    });

    testFaculty2 = await Faculty.create({
      facultyId: 'SP-FAC-02',
      fullName: 'Prof. Marcus Vance',
      personalEmail: 'sp.faculty2.personal@gmail.com',
      officialEmail: 'sp.faculty2@campussynq.com',
      phone: '+91 9876543212',
      password: 'Password123',
      department: 'Computer Science',
      designation: 'Associate Professor',
      status: 'ACTIVE'
    });

    testFaculty3 = await Faculty.create({
      facultyId: 'SP-FAC-03',
      fullName: 'Dr. Clara Oswald',
      personalEmail: 'sp.faculty3.personal@gmail.com',
      officialEmail: 'sp.faculty3@campussynq.com',
      phone: '+91 9876543213',
      password: 'Password123',
      department: 'Computer Science',
      designation: 'Assistant Professor',
      status: 'ACTIVE'
    });

    // Authenticate test faculty 1
    const facLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'sp.faculty1@campussynq.com', password: 'Password123' });
    facultyToken1 = facLoginRes.body?.data?.token;
    assert.ok(facultyToken1, 'Faculty token must be obtained');

    // 5. Rooms & Labs
    testClassroom1 = await Classroom.findOneAndUpdate(
      { roomNumber: 'SP-CR-101' },
      { roomNumber: 'SP-CR-101', capacity: 65, status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    testClassroom2 = await Classroom.findOneAndUpdate(
      { roomNumber: 'SP-CR-102' },
      { roomNumber: 'SP-CR-102', capacity: 65, status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    testLab1 = await Lab.findOneAndUpdate(
      { labNumber: 'SP-LAB-201' },
      { labNumber: 'SP-LAB-201', labName: 'SP Advanced Computing Lab', capacity: 45, status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    testLab2 = await Lab.findOneAndUpdate(
      { labNumber: 'SP-LAB-202' },
      { labNumber: 'SP-LAB-202', labName: 'SP Embedded Systems Lab', capacity: 45, status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    // 6. Subjects
    theory3CrSubject = await Subject.findOneAndUpdate(
      { code: 'SP-CS-301' },
      {
        name: 'Distributed Cloud Architecture',
        code: 'SP-CS-301',
        semester: testSemester2026._id,
        credits: 3,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    theory4CrSubject = await Subject.findOneAndUpdate(
      { code: 'SP-CS-401' },
      {
        name: 'Deep Neural Networks',
        code: 'SP-CS-401',
        semester: testSemester2026._id,
        credits: 4,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    practicalSubject = await Subject.findOneAndUpdate(
      { code: 'SP-CS-402P' },
      {
        name: 'Deep Learning Practical Laboratory',
        code: 'SP-CS-402P',
        semester: testSemester2026._id,
        credits: 4,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );
  });

  after(async () => {
    // Clean up test data
    if (testSemester2026 && testSemester2027) {
      await TimetableEntry.deleteMany({
        semester: { $in: [testSemester2026._id, testSemesterBeta?._id, testSemester2027._id].filter(Boolean) }
      });
      await TimetableGenerationSession.deleteMany({
        semester: { $in: [testSemester2026._id, testSemesterBeta?._id, testSemester2027._id].filter(Boolean) }
      });
      await FacultyAssignment.deleteMany({
        semester: { $in: [testSemester2026._id, testSemesterBeta?._id, testSemester2027._id].filter(Boolean) }
      });
      await ClassSection.deleteMany({
        _id: { $in: [sectionA._id, sectionB._id] }
      });
      await Subject.deleteMany({
        _id: { $in: [theory3CrSubject._id, theory4CrSubject._id, practicalSubject._id] }
      });
      await Semester.deleteMany({
        _id: { $in: [testSemester2026._id, testSemesterBeta?._id, testSemester2027._id].filter(Boolean) }
      });
      await Classroom.deleteMany({
        _id: { $in: [testClassroom1._id, testClassroom2._id] }
      });
      await Lab.deleteMany({
        _id: { $in: [testLab1._id, testLab2._id] }
      });
      await Faculty.deleteMany({
        _id: { $in: [testFaculty1._id, testFaculty2._id, testFaculty3._id] }
      });
    }
    await mongoose.connection.close();
  });

  // 1 & 3. Practical subject receives exactly two sessions on two distinct days, never four sessions
  test('1 & 3. Lab Frequency: Practical subject calculates exactly 2 sessions/week (not 4 sessions)', () => {
    const rules4Cr = calculateSessionRequirements({ credits: 4, subjectType: 'Practical' });
    assert.equal(rules4Cr.weeklySessions, 2, 'Must be exactly 2 weekly sessions');
    assert.equal(rules4Cr.periodsPerSession, 2, 'Each session occupies 2 periods');
    assert.equal(rules4Cr.sessionDurationMinutes, 100, 'Each session is 100 continuous minutes');
    assert.equal(rules4Cr.totalWeeklyPeriods, 4, 'Total weekly periods must be 4, not 8');
    assert.equal(rules4Cr.isLab, true);

    // Any credit practical subject must not be expanded to 4 sessions
    const rules2Cr = calculateSessionRequirements({ credits: 2, subjectType: 'Practical' });
    assert.equal(rules2Cr.weeklySessions, 2);
    assert.equal(rules2Cr.totalWeeklyPeriods, 4);
  });

  // 2. Each practical session occupies two consecutive periods
  test('2. Lab Continuous Periods: Consecutive periods required is exactly 2 and canSplitAcrossPeriods is false', () => {
    const rules = calculateSessionRequirements({ credits: 4, subjectType: 'Practical' });
    assert.equal(rules.consecutivePeriodsRequired, 2);
    assert.equal(rules.canSplitAcrossPeriods, false, '100-minute practical must never be split');
  });

  // 4. Theory session counts follow applicable credit rules
  test('4. Theory Credits: 3 credits = 3 sessions (50 min, 3 periods) and 4 credits = 4 sessions (50 min, 4 periods)', () => {
    const theory3 = calculateSessionRequirements({ credits: 3, subjectType: 'Theory' });
    assert.equal(theory3.weeklySessions, 3);
    assert.equal(theory3.periodsPerSession, 1);
    assert.equal(theory3.totalWeeklyPeriods, 3);
    assert.equal(theory3.sessionDurationMinutes, 50);

    const theory4 = calculateSessionRequirements({ credits: 4, subjectType: 'Theory' });
    assert.equal(theory4.weeklySessions, 4);
    assert.equal(theory4.periodsPerSession, 1);
    assert.equal(theory4.totalWeeklyPeriods, 4);
    assert.equal(theory4.sessionDurationMinutes, 50);
  });

  // 5. Generator no longer rejects schedules solely because of arbitrary 6-hour daily limit
  test('5. Removal of Daily 6-Hour Cap: Timetable can utilize all authoritative institutional periods', () => {
    // 7 periods on Mon-Fri is valid and feasible
    const check = validateWorkloadCapacity({
      weeklySessions: 7,
      periodsPerSession: 1,
      availableDaysCount: 6,
      periodsPerDayCount: 7,
      maxSessionsPerDay: 2
    });
    assert.equal(check.isFeasible, true);
    assert.equal(check.code, 'FEASIBLE');
  });

  // 6. Saturday Half-Day Enforcement: Maximum 3 teaching periods (P1, P2, P3 only)
  test('6. Saturday Restrictions: Enforces P1-P3 only and maximum 3 periods on Saturday', async () => {
    const p4Period = await Period.findOne({ periodNumber: 'P4' }) || { _id: new mongoose.Types.ObjectId(), periodNumber: 'P4', order: 4 };
    const saturdayOverloadAudit = await validateDraftSchedule({
      draftEntries: [
        {
          day: 'Saturday',
          period: p4Period,
          subject: theory3CrSubject,
          faculty: testFaculty1,
          section: sectionA._id
        }
      ],
      semesterId: testSemester2026._id,
      sectionId: sectionA._id,
      savedTimetables: []
    });

    assert.equal(saturdayOverloadAudit.isValid, false);
    const satConflict = saturdayOverloadAudit.conflicts.find((c) => c.type === 'INVALID_SATURDAY_PERIOD');
    assert.ok(satConflict, 'P4 on Saturday must be flagged as INVALID_SATURDAY_PERIOD');
  });

  // 7. Academic Year dynamic API: GET /api/v1/admin/semesters/academic-years loads valid database records
  test('7. Dynamic Academic Years API: GET /api/v1/admin/semesters/academic-years returns persisted years', async () => {
    const res = await request(app)
      .get('/api/v1/admin/semesters/academic-years')
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.ok(Array.isArray(res.body.data.academicYears), 'Must return academicYears array');
    assert.ok(res.body.data.academicYears.includes('2026-2027'), 'Must include 2026-2027');
    assert.ok(res.body.data.academicYears.includes('2027-2028'), 'Must include 2027-2028');
    assert.ok(res.body.data.activeAcademicYear, 'Must identify active academic year');
  });

  // 8. Semester Selection filtering: returns only matching sections and timetable entries
  test('8. Semester Selection Filtering: Querying by semester returns only matching class sections', async () => {
    const res2026 = await request(app)
      .get(`/api/v1/admin/class-sections?semester=${testSemester2026._id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(res2026.status, 200);
    const secIds = res2026.body.data.map((s) => s._id.toString());
    assert.ok(secIds.includes(sectionA._id.toString()));
    assert.ok(!secIds.includes(sectionB._id.toString()), 'Section Beta is in its own semester');

    const res2027 = await request(app)
      .get(`/api/v1/admin/class-sections?semester=${testSemester2027._id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(res2027.status, 200);
    const secIds2027 = res2027.body.data.map((s) => s._id.toString());
    assert.ok(!secIds2027.includes(sectionA._id.toString()), 'Section A must not appear under 2027 semester');
  });

  // 9. Switching Academic Years clears invalid dependent selections: GET /semesters?academicYear=...
  test('9. Academic Year Semester Filtering: GET /api/v1/admin/semesters?academicYear=... returns only matching semesters', async () => {
    const res = await request(app)
      .get('/api/v1/admin/semesters?academicYear=2026-2027')
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(res.status, 200);
    for (const sem of res.body.data) {
      assert.equal(sem.academicYear, '2026-2027', 'Must only return semesters for 2026-2027');
    }
  });

  // 10 & 11. Generation persists entries and Timetable Management retrieves them
  test('10 & 11. End-to-End Generation & Persistence: Saved & published entries appear in Timetable Management', async () => {
    // 1. Create FacultyAssignments for Section Alpha
    await FacultyAssignment.create([
      {
        faculty: testFaculty1._id,
        subject: theory3CrSubject._id,
        semester: testSemester2026._id,
        section: sectionA._id,
        credits: 3,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        weeklySessions: 3,
        sessionDurationMinutes: 50,
        periodsPerSession: 1,
        status: 'ACTIVE'
      },
      {
        faculty: testFaculty2._id,
        subject: theory4CrSubject._id,
        semester: testSemester2026._id,
        section: sectionA._id,
        credits: 4,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        weeklySessions: 4,
        sessionDurationMinutes: 50,
        periodsPerSession: 1,
        status: 'ACTIVE'
      },
      {
        faculty: testFaculty3._id,
        subject: practicalSubject._id,
        semester: testSemester2026._id,
        section: sectionA._id,
        credits: 4,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        weeklySessions: 2,
        sessionDurationMinutes: 100,
        periodsPerSession: 2,
        status: 'ACTIVE'
      }
    ]);

    // 2. Start Automatic Generation Session
    const sessRes = await request(app)
      .post('/api/v1/admin/timetable-generator/session')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYear: '2026-2027',
        semesterId: testSemester2026._id,
        sectionId: sectionA._id,
        forceNew: true
      });

    assert.equal(sessRes.status, 201);
    const sessionId = sessRes.body.data.session._id;
    const draftEntries = sessRes.body.data.session.draftTimetable;
    assert.ok(Array.isArray(draftEntries));

    // Verify 3 theory + 4 theory + 4 practical = 11 periods total
    assert.equal(draftEntries.length, 11, `Expected 11 periods (3+4+4), got ${draftEntries.length}`);

    // Verify practical sessions: exactly 2 distinct weekdays, each with 2 periods
    const labEntries = draftEntries.filter((e) => (e.subject?._id || e.subject).toString() === practicalSubject._id.toString());
    assert.equal(labEntries.length, 4, 'Lab must occupy exactly 4 periods');
    const labDays = Array.from(new Set(labEntries.map((e) => e.day)));
    assert.equal(labDays.length, 2, 'Lab sessions must be scheduled on exactly two distinct days');

    // 3. Save Draft for Section Alpha
    const saveRes = await request(app)
      .post('/api/v1/admin/timetable-generator/save-draft')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId,
        sectionId: sectionA._id,
        draftEntries
      });
    assert.equal(saveRes.status, 200);

    // 4. Publish Session Timetables
    const pubRes = await request(app)
      .post(`/api/v1/admin/timetable-generator/session/${sessionId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.body.data.status, 'PUBLISHED');

    // 5. Timetable Management Retrieval: GET /api/v1/admin/timetable?semester=...&section=...
    const ttRes = await request(app)
      .get(`/api/v1/admin/timetable?semester=${testSemester2026._id}&section=${sectionA._id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(ttRes.status, 200);
    assert.ok(Array.isArray(ttRes.body.data));
    assert.equal(ttRes.body.data.length, 11, 'Timetable Management must return all 11 published entries');

    // Verify full readable subject and faculty names are populated
    for (const entry of ttRes.body.data) {
      assert.ok(entry.subject?.name, 'Entry must have full subject name');
      assert.ok(entry.faculty?.fullName, 'Entry must have full faculty name');
      assert.ok(entry.period?.periodNumber, 'Entry must have periodNumber');
    }
  });

  // 12. Repeated saves do not create duplicates
  test('12. Idempotent Persistence: Repeated publication or save does not duplicate TimetableEntry records', async () => {
    const countBefore = await TimetableEntry.countDocuments({
      semester: testSemester2026._id,
      section: sectionA._id
    });
    assert.equal(countBefore, 11);

    // Fetch active session and call publish again
    const activeSession = await TimetableGenerationSession.findOne({
      semester: testSemester2026._id
    });
    assert.ok(activeSession);

    // Second publish is idempotent
    const secondPubRes = await request(app)
      .post(`/api/v1/admin/timetable-generator/session/${activeSession._id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    assert.equal(secondPubRes.status, 200);

    const countAfter = await TimetableEntry.countDocuments({
      semester: testSemester2026._id,
      section: sectionA._id
    });
    assert.equal(countAfter, 11, 'Record count must remain exactly 11 without duplicates');
  });

  // 13. Repeated faculty assignments are scheduled around existing reservations
  test('13. Faculty Slot Locking: Section B generates around Section Alpha reservations for shared faculty', async () => {
    // Assign testFaculty1 to Section Beta as well for a 3-credit course
    await FacultyAssignment.create({
      faculty: testFaculty1._id,
      subject: theory3CrSubject._id,
      semester: testSemesterBeta._id,
      section: sectionB._id,
      credits: 3,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom',
      weeklySessions: 3,
      sessionDurationMinutes: 50,
      periodsPerSession: 1,
      status: 'ACTIVE'
    });

    const activeSession = await TimetableGenerationSession.findOne({
      semester: testSemester2026._id
    });

    const genBeta = await generateTimetableForSection({
      semesterId: testSemesterBeta._id,
      sectionId: sectionB._id,
      savedTimetables: activeSession.savedTimetables || []
    });

    assert.equal(genBeta.success, true);
    const betaEntries = genBeta.draftEntries || genBeta.timetable;

    // Verify testFaculty1 has NO overlapping slots between Section Alpha and Section Beta
    const alphaEntries = await TimetableEntry.find({
      section: sectionA._id,
      faculty: testFaculty1._id
    }).lean();

    for (const bEntry of betaEntries) {
      if ((bEntry.faculty?._id || bEntry.faculty).toString() === testFaculty1._id.toString()) {
        const overlap = alphaEntries.find(
          (a) => a.day === bEntry.day && (a.period?._id || a.period).toString() === (bEntry.period?._id || bEntry.period).toString()
        );
        assert.equal(overlap, undefined, `Faculty ${testFaculty1.fullName} double-booked on ${bEntry.day} at period ${bEntry.period}`);
      }
    }
  });

  // 14. Combined classes remain consistent and appear in both sections' views
  test('14. Combined Class Consistency: Shared event appears in both participating sections in Timetable Management', async () => {
    // Create combined class entry
    const activePeriod = await Period.findOne({ status: 'ACTIVE', order: 1 });
    const combinedEntry = await TimetableEntry.create({
      day: 'Tuesday',
      period: activePeriod._id,
      semester: testSemester2026._id,
      section: sectionA._id,
      subject: theory3CrSubject._id,
      faculty: testFaculty2._id,
      roomType: 'Classroom',
      roomId: testClassroom1._id,
      roomDetails: { roomNumber: 'SP-CR-101', name: 'SP Classroom 101', capacity: 65 },
      status: 'ACTIVE',
      isCombinedClass: true,
      combinedSections: [sectionB._id]
    });

    // Query for Section Alpha
    const alphaRes = await request(app)
      .get(`/api/v1/admin/timetable?semester=${testSemester2026._id}&section=${sectionA._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const foundInAlpha = alphaRes.body.data.some((e) => e._id.toString() === combinedEntry._id.toString());
    assert.equal(foundInAlpha, true, 'Combined class must appear in Section Alpha timetable');

    // Query for Section Beta
    const betaRes = await request(app)
      .get(`/api/v1/admin/timetable?semester=${testSemester2026._id}&section=${sectionB._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const foundInBeta = betaRes.body.data.some((e) => e._id.toString() === combinedEntry._id.toString());
    assert.equal(foundInBeta, true, 'Combined class must appear in Section Beta timetable as well');

    // Clean up temporary test combined entry
    await TimetableEntry.deleteOne({ _id: combinedEntry._id });
  });

  // 15. Varied schedules remain conflict-free
  test('15. Varied Schedules: Solver distributes theory sessions across week and does not repeat same period every day', async () => {
    const alphaEntries = await TimetableEntry.find({
      section: sectionA._id,
      subject: theory4CrSubject._id
    }).populate('period').lean();

    assert.equal(alphaEntries.length, 4, '4-credit subject must have 4 sessions');
    const periodOrders = alphaEntries.map((e) => e.period.order);
    const distinctOrders = new Set(periodOrders);
    // Across 4 sessions, the solver should vary the periods rather than scheduling all 4 at the exact same period
    assert.ok(distinctOrders.size >= 2, `Schedule should vary period order across days (got orders: ${periodOrders.join(', ')})`);
  });

  // 16. Draft and published states remain correct
  test('16. Draft & Published States: Draft sessions are distinguishable from published entries', async () => {
    const session = await TimetableGenerationSession.findOne({
      semester: testSemester2026._id
    });
    assert.equal(session.status, 'PUBLISHED');
    assert.ok(session.publishedAt);
    assert.ok(session.publicationAudit);
  });

  // 17. Faculty views match the published timetable
  test('17. Faculty Portal View: GET /api/v1/faculty/timetable/weekly returns published sessions for faculty', async () => {
    const facRes = await request(app)
      .get('/api/v1/faculty/timetable/weekly')
      .set('Authorization', `Bearer ${facultyToken1}`);

    assert.equal(facRes.status, 200);
    assert.ok(Array.isArray(facRes.body.data));
    assert.ok(facRes.body.data.length >= 3, 'Dr. Evelyn Reed must see her 3 teaching sessions in weekly timetable');

    for (const item of facRes.body.data) {
      assert.equal(item.faculty?._id.toString(), testFaculty1._id.toString());
      assert.ok(item.subject?.name);
    }
  });
});
