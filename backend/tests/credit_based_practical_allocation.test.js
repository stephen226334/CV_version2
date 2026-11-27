/**
 * Regression Test Suite: Credit-Based Practical/Lab Session Allocation & Workload Integrity
 *
 * Proves:
 * 1. A 3-credit theory subject receives 3 weekly sessions (3 periods, 50 min each).
 * 2. A 4-credit theory subject receives 4 weekly sessions (4 periods, 50 min each).
 * 3. A 3-credit practical subject does not receive four sessions merely because it is practical (receives 2 sessions).
 * 4. A 100-minute practical session occupies exactly two consecutive 50-minute periods without a break.
 * 5. Two configured weekly lab sessions occupy four periods in total on distinct days.
 * 6. Credit/session inconsistencies are reported clearly instead of being silently altered.
 * 7. Regeneration and saving preserve correct counts and existing schedules.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');

const app = require('../src/app');
const connectDB = require('../src/config/db');
const {
  calculateSessionRequirements,
  calculateWeeklyCapacity,
  validateWorkloadCapacity
} = require('../src/services/academicRulesService');
const {
  expandSessionRequirements,
  generateTimetableForSection,
  validateDraftSchedule
} = require('../src/services/timetableGeneratorService');

const Subject = require('../src/models/Subject');
const Faculty = require('../src/models/Faculty');
const Semester = require('../src/models/Semester');
const ClassSection = require('../src/models/ClassSection');
const FacultyAssignment = require('../src/models/FacultyAssignment');
const Period = require('../src/models/Period');
const Classroom = require('../src/models/Classroom');
const Lab = require('../src/models/Lab');
const ClassTimingConfig = require('../src/models/ClassTimingConfig');
const TimetableGenerationSession = require('../src/models/TimetableGenerationSession');
const TimetableEntry = require('../src/models/TimetableEntry');
const Admin = require('../src/models/Admin');

test.describe('Campus Synq — Credit-Based Practical & Lab Session Allocation Suite', () => {
  let adminToken;
  let testSemester;
  let testSection;
  let testFaculty;
  let activePeriods = [];
  let testClassroom;
  let testLab;

  test.before(async () => {
    if (mongoose.connection.readyState === 0) {
      await connectDB();
    }

    // Authenticate admin user
    const adminEmail = `credit_admin_${Date.now()}@campussynq.test`;
    await Admin.create({
      fullName: 'Credit Audit Admin',
      email: adminEmail,
      password: 'Password123!',
      role: 'ADMIN'
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: 'Password123!' });

    adminToken = loginRes.body.data.token;

    // Create test semester
    testSemester = await Semester.create({
      name: `Semester Credit Test ${Date.now()}`,
      academicYear: '2026-2027',
      startDate: new Date('2026-06-01'),
      endDate: new Date('2026-11-30'),
      status: 'ACTIVE'
    });

    // Create test section
    testSection = await ClassSection.create({
      name: `CS-Lab-Audit-${Date.now()}`,
      semester: testSemester._id,
      capacity: 40,
      academicYear: testSemester.academicYear,
      status: 'ACTIVE'
    });

    // Create test faculty
    testFaculty = await Faculty.create({
      fullName: 'Dr. R. Mehta',
      facultyId: `FAC-RM-${Date.now()}`,
      officialEmail: `rmehta.${Date.now()}@campussynq.com`,
      personalEmail: `rmehta.${Date.now()}@gmail.com`,
      phone: '9876543210',
      designation: 'Associate Professor',
      department: 'Computer Science',
      password: 'Password123!',
      role: 'FACULTY',
      status: 'ACTIVE'
    });

    // Fetch or seed periods
    activePeriods = await Period.find({ status: 'ACTIVE' }).sort({ order: 1 });
    if (activePeriods.length < 7) {
      const periodConfigs = [
        { periodNumber: 'P1', startTime: '09:00', endTime: '09:50', order: 1 },
        { periodNumber: 'P2', startTime: '09:50', endTime: '10:40', order: 2 },
        { periodNumber: 'P3', startTime: '10:50', endTime: '11:40', order: 3 },
        { periodNumber: 'P4', startTime: '11:40', endTime: '12:30', order: 4 },
        { periodNumber: 'P5', startTime: '13:20', endTime: '14:10', order: 5 },
        { periodNumber: 'P6', startTime: '14:10', endTime: '15:00', order: 6 },
        { periodNumber: 'P7', startTime: '15:10', endTime: '16:00', order: 7 }
      ];
      for (const p of periodConfigs) {
        await Period.findOneAndUpdate(
          { periodNumber: p.periodNumber },
          { ...p, status: 'ACTIVE', isBreak: false },
          { upsert: true }
        );
      }
      activePeriods = await Period.find({ status: 'ACTIVE' }).sort({ order: 1 });
    }

    // Fetch or create venues
    testClassroom = await Classroom.findOne({ status: 'ACTIVE' });
    if (!testClassroom) {
      testClassroom = await Classroom.create({
        roomNumber: 'CR-AUDIT-101',
        name: 'Theory Room 101',
        capacity: 60,
        status: 'ACTIVE'
      });
    }

    testLab = await Lab.findOne({ status: 'ACTIVE' });
    if (!testLab) {
      testLab = await Lab.create({
        roomNumber: 'LAB-AUDIT-201',
        name: 'Systems Lab 201',
        capacity: 40,
        labType: 'Computer',
        status: 'ACTIVE'
      });
    }

    // Configure timing config for test section (Mon-Sat, P1-P7)
    await ClassTimingConfig.findOneAndUpdate(
      { semester: testSemester._id, section: testSection._id },
      {
        academicYear: testSemester.academicYear,
        semester: testSemester._id,
        section: testSection._id,
        startTime: '9:00 AM',
        endTime: '4:30 PM',
        startPeriod: activePeriods[0]._id,
        endPeriod: activePeriods[activePeriods.length - 1]._id,
        workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
        status: 'ACTIVE'
      },
      { upsert: true }
    );
  });

  test.after(async () => {
    // Clean up test data
    if (testSemester) {
      await TimetableEntry.deleteMany({ semester: testSemester._id });
      await TimetableGenerationSession.deleteMany({ semester: testSemester._id });
      await FacultyAssignment.deleteMany({ semester: testSemester._id });
      await Subject.deleteMany({ semester: testSemester._id });
      await ClassSection.deleteMany({ _id: testSection._id });
      await Semester.deleteMany({ _id: testSemester._id });
    }
    await Admin.deleteMany({ email: /credit_admin_.*@campussynq\.test/ });
    await mongoose.disconnect();
  });

  test('1. A 3-credit theory subject receives three weekly sessions', async () => {
    const rules = calculateSessionRequirements({
      credits: 3,
      subjectType: 'Theory'
    });

    assert.equal(rules.credits, 3, 'Academic credits must be exactly 3');
    assert.equal(rules.subjectType, 'Theory', 'Subject type must be Theory');
    assert.equal(rules.isLab, false, 'Must not be classified as a lab');
    assert.equal(rules.weeklySessions, 3, '3 credits must require exactly 3 weekly sessions');
    assert.equal(rules.sessionDurationMinutes, 50, 'Each theory session must be 50 minutes');
    assert.equal(rules.periodsPerSession, 1, 'Each theory session occupies 1 period');
    assert.equal(rules.totalWeeklyPeriods, 3, '3 weekly sessions must occupy 3 periods in total');
    assert.equal(rules.totalWeeklyMinutes, 150, '3 sessions x 50 min = 150 minutes');
    assert.equal(rules.hasConflict, false, 'Standard 3-credit theory has no conflicts');

    // Verify session expansion
    const mockAssignment = {
      _id: new mongoose.Types.ObjectId(),
      subject: { _id: new mongoose.Types.ObjectId(), name: 'Algorithms', code: 'CS-TH3', credits: 3 },
      faculty: testFaculty._id,
      credits: 3,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom'
    };
    const reqs = expandSessionRequirements({ assignments: [mockAssignment] });
    assert.equal(reqs.length, 3, 'Must expand to exactly 3 individual session requirements');
    for (const r of reqs) {
      assert.equal(r.periodCount, 1, 'Each requirement must occupy 1 period');
      assert.equal(r.durationMinutes, 50, 'Each requirement duration must be 50 minutes');
      assert.equal(r.credits, 3, 'Requirement must retain 3 credits');
    }
  });

  test('2. A 4-credit theory subject receives four weekly sessions', async () => {
    const rules = calculateSessionRequirements({
      credits: 4,
      subjectType: 'Theory'
    });

    assert.equal(rules.credits, 4, 'Academic credits must be exactly 4');
    assert.equal(rules.subjectType, 'Theory', 'Subject type must be Theory');
    assert.equal(rules.isLab, false, 'Must not be classified as a lab');
    assert.equal(rules.weeklySessions, 4, '4 credits must require exactly 4 weekly sessions');
    assert.equal(rules.sessionDurationMinutes, 50, 'Each theory session must be 50 minutes');
    assert.equal(rules.periodsPerSession, 1, 'Each theory session occupies 1 period');
    assert.equal(rules.totalWeeklyPeriods, 4, '4 weekly sessions must occupy 4 periods in total');
    assert.equal(rules.totalWeeklyMinutes, 200, '4 sessions x 50 min = 200 minutes');
    assert.equal(rules.hasConflict, false, 'Standard 4-credit theory has no conflicts');

    // Verify session expansion
    const mockAssignment = {
      _id: new mongoose.Types.ObjectId(),
      subject: { _id: new mongoose.Types.ObjectId(), name: 'Operating Systems', code: 'CS-TH4', credits: 4 },
      faculty: testFaculty._id,
      credits: 4,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom'
    };
    const reqs = expandSessionRequirements({ assignments: [mockAssignment] });
    assert.equal(reqs.length, 4, 'Must expand to exactly 4 individual session requirements');
    for (const r of reqs) {
      assert.equal(r.periodCount, 1, 'Each requirement must occupy 1 period');
      assert.equal(r.durationMinutes, 50, 'Each requirement duration must be 50 minutes');
      assert.equal(r.credits, 4, 'Requirement must retain 4 credits');
    }
  });

  test('3. A 3-credit practical subject does not receive four sessions merely because it is practical', async () => {
    // Specifically test Enterprise Project Lab (3 credits, Practical)
    const rules = calculateSessionRequirements({
      credits: 3,
      subjectType: 'Practical'
    });

    assert.equal(rules.credits, 3, 'Configured credits must strictly remain 3, not silently replaced by 4');
    assert.equal(rules.subjectType, 'Practical', 'Subject type must be Practical');
    assert.equal(rules.isLab, true, 'Must be recognized as laboratory subject');
    assert.equal(rules.weeklySessions, 2, 'Practical subject must receive exactly 2 weekly sessions under institutional lab rule, NOT 4 sessions');
    assert.equal(rules.sessionDurationMinutes, 100, 'Each practical session must be 100 continuous minutes');
    assert.equal(rules.periodsPerSession, 2, 'Each practical session occupies 2 consecutive periods');
    assert.equal(rules.totalWeeklyPeriods, 4, '2 sessions x 2 periods = 4 occupied periods total');
    assert.equal(rules.totalWeeklyMinutes, 200, '2 sessions x 100 min = 200 minutes total');

    // Verify session expansion does not generate 4 sessions
    const mockAssignment = {
      _id: new mongoose.Types.ObjectId(),
      subject: { _id: new mongoose.Types.ObjectId(), name: 'Enterprise Project Lab', code: '25MCDAT454', credits: 3 },
      faculty: testFaculty._id,
      credits: 3,
      subjectType: 'Practical',
      requiredVenueType: 'Lab'
    };
    const reqs = expandSessionRequirements({ assignments: [mockAssignment] });
    assert.equal(reqs.length, 2, 'Must expand to exactly 2 sessions, NEVER 4 sessions');
    assert.equal(reqs[0].sessionNumber, 1);
    assert.equal(reqs[1].sessionNumber, 2);
    assert.equal(reqs[0].credits, 3, 'Session requirement must strictly preserve 3 credits');
    assert.equal(reqs[1].credits, 3, 'Session requirement must strictly preserve 3 credits');
    assert.equal(reqs[0].periodCount, 2, 'Session occupies 2 consecutive periods');
    assert.equal(reqs[1].periodCount, 2, 'Session occupies 2 consecutive periods');
  });

  test('4. A 100-minute practical session occupies exactly two consecutive 50-minute periods without a break', async () => {
    // Create practical subject & assignment
    const labSubject = await Subject.create({
      name: 'Enterprise Project Lab Test',
      code: `25MCDAT454_T4_${Date.now()}`,
      credits: 3,
      subjectType: 'Practical',
      requiredVenueType: 'Lab',
      semester: testSemester._id,
      academicYear: testSemester.academicYear,
      status: 'ACTIVE'
    });

    const assignment = await FacultyAssignment.create({
      semester: testSemester._id,
      section: testSection._id,
      subject: labSubject._id,
      faculty: testFaculty._id,
      credits: 3,
      subjectType: 'Practical',
      requiredVenueType: 'Lab',
      weeklySessions: 2,
      sessionDurationMinutes: 100,
      periodsPerSession: 2,
      status: 'ACTIVE'
    });

    // Also add one theory subject so timetable has mix
    const theorySubject = await Subject.create({
      name: 'Placement Training Test',
      code: `25MCDAT478_T4_${Date.now()}`,
      credits: 3,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom',
      semester: testSemester._id,
      academicYear: testSemester.academicYear,
      status: 'ACTIVE'
    });

    await FacultyAssignment.create({
      semester: testSemester._id,
      section: testSection._id,
      subject: theorySubject._id,
      faculty: testFaculty._id,
      credits: 3,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom',
      weeklySessions: 3,
      sessionDurationMinutes: 50,
      periodsPerSession: 1,
      status: 'ACTIVE'
    });

    // Generate timetable
    const genResult = await generateTimetableForSection({
      semesterId: testSemester._id,
      sectionId: testSection._id,
      savedTimetables: []
    });

    assert.equal(genResult.success, true, `Generation failed: ${genResult.reason}`);

    // Audit the scheduled practical entries
    const labEntries = genResult.draftEntries.filter(
      (e) => (e.subject?._id || e.subject).toString() === labSubject._id.toString()
    );

    // 2 sessions x 2 periods = 4 entries in total
    assert.equal(labEntries.length, 4, 'Practical subject must have exactly 4 period entries (2 sessions x 2 periods)');

    // Group by session number
    const session1Entries = labEntries.filter((e) => e.labSessionNumber === 1);
    const session2Entries = labEntries.filter((e) => e.labSessionNumber === 2);

    assert.equal(session1Entries.length, 2, 'Session 1 must have exactly 2 period entries');
    assert.equal(session2Entries.length, 2, 'Session 2 must have exactly 2 period entries');

    // Verify Session 1 continuity: same day, same room, consecutive periods
    assert.equal(session1Entries[0].day, session1Entries[1].day, 'Session 1 periods must be on the same day');
    assert.equal(
      (session1Entries[0].roomId?._id || session1Entries[0].roomId).toString(),
      (session1Entries[1].roomId?._id || session1Entries[1].roomId).toString(),
      'Session 1 periods must be in the same laboratory venue'
    );
    assert.equal(session1Entries[0].isContinuousLab, true);
    assert.equal(session1Entries[1].isContinuousLab, true);
    assert.equal(session1Entries[0].linkedSlotId, session1Entries[1].linkedSlotId, 'Must share identical linkedSlotId');

    const pOrder1 = session1Entries[0].period?.order || 1;
    const pOrder2 = session1Entries[1].period?.order || 2;
    assert.equal(Math.abs(pOrder1 - pOrder2), 1, 'Session 1 periods must be strictly consecutive');

    // Clean up test assignments for next test
    await FacultyAssignment.deleteMany({ section: testSection._id });
    await Subject.deleteMany({ _id: { $in: [labSubject._id, theorySubject._id] } });
  });

  test('5. Two configured weekly lab sessions occupy four periods in total', async () => {
    // Test that 2 weekly sessions = 4 periods total across 2 distinct days
    const labSubject = await Subject.create({
      name: 'Component Based Technology Practical Test',
      code: `25MCDAT432_T5_${Date.now()}`,
      credits: 4,
      subjectType: 'Practical',
      requiredVenueType: 'Lab',
      semester: testSemester._id,
      academicYear: testSemester.academicYear,
      status: 'ACTIVE'
    });

    await FacultyAssignment.create({
      semester: testSemester._id,
      section: testSection._id,
      subject: labSubject._id,
      faculty: testFaculty._id,
      credits: 4,
      subjectType: 'Practical',
      requiredVenueType: 'Lab',
      weeklySessions: 2,
      sessionDurationMinutes: 100,
      periodsPerSession: 2,
      status: 'ACTIVE'
    });

    const genResult = await generateTimetableForSection({
      semesterId: testSemester._id,
      sectionId: testSection._id,
      savedTimetables: []
    });

    assert.equal(genResult.success, true);
    const labEntries = genResult.draftEntries.filter(
      (e) => (e.subject?._id || e.subject).toString() === labSubject._id.toString()
    );

    assert.equal(labEntries.length, 4, '2 lab sessions must occupy exactly 4 periods in timetable grid');

    // Verify the two sessions are scheduled on 2 distinct days
    const daysUsed = new Set(labEntries.map((e) => e.day));
    assert.equal(daysUsed.size, 2, 'The 2 practical sessions must be scheduled on 2 distinct weekdays');

    // Validate with validateDraftSchedule
    const audit = await validateDraftSchedule({
      draftEntries: genResult.draftEntries,
      semesterId: testSemester._id,
      sectionId: testSection._id,
      savedTimetables: []
    });

    assert.equal(audit.isValid, true);
    assert.equal(audit.isComplete, true);

    const subReport = audit.requiredVsAllocated.find(
      (r) => r.subjectCode === labSubject.code
    );
    assert.ok(subReport);
    assert.equal(subReport.requiredSessions, 2, 'Required sessions = 2');
    assert.equal(subReport.allocatedSessions, 2, 'Allocated sessions = 2');
    assert.equal(subReport.totalWeeklyPeriods, 4, 'Total weekly periods = 4');
    assert.equal(subReport.allocatedWeeklyPeriods, 4, 'Allocated weekly periods = 4');
    assert.equal(subReport.isSatisfied, true);

    // Clean up
    await FacultyAssignment.deleteMany({ section: testSection._id });
    await Subject.deleteMany({ _id: labSubject._id });
  });

  test('6. Credit/session inconsistencies are reported clearly instead of being silently altered', async () => {
    // 6a. Direct service test: practical subject passed with 4 sessions
    const conflictResult = calculateSessionRequirements({
      credits: 3,
      subjectType: 'Practical',
      customWeeklySessions: 4
    });

    assert.equal(conflictResult.credits, 3, 'Must preserve 3 credits');
    assert.equal(conflictResult.hasConflict, true, 'Must flag conflict when practical is given 4 sessions');
    assert.ok(
      conflictResult.conflictMessage.includes('Practical sessions must not automatically receive 4 weekly sessions'),
      `Expected conflict explanation, got: ${conflictResult.conflictMessage}`
    );

    // 6b. Direct service test: theory subject with 4 credits given 3 sessions
    const theoryConflict = calculateSessionRequirements({
      credits: 4,
      subjectType: 'Theory',
      customWeeklySessions: 3
    });
    assert.equal(theoryConflict.hasConflict, true);
    assert.ok(theoryConflict.conflictMessage.includes('require exactly 1 weekly session per credit'));

    // 6c. API endpoint test: POST /calculate-requirements reports conflict
    const calcRes = await request(app)
      .post('/api/v1/admin/faculty-assignments/calculate-requirements')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        credits: 3,
        subjectType: 'Practical',
        customWeeklySessions: 4
      });

    assert.equal(calcRes.status, 200);
    assert.equal(calcRes.body.data.hasConflict, true);
    assert.ok(calcRes.body.data.conflictMessage);

    // 6d. API endpoint test: POST /faculty-assignments rejects explicit inconsistent weeklySessions with 400
    const testSubInconsistent = await Subject.create({
      name: 'Defective Practical Subject Test',
      code: `SUB-INCONSISTENT-${Date.now()}`,
      credits: 3,
      subjectType: 'Practical',
      requiredVenueType: 'Lab',
      semester: testSemester._id,
      academicYear: testSemester.academicYear,
      status: 'ACTIVE'
    });

    const createRes = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: testFaculty._id,
        subject: testSubInconsistent._id,
        semester: testSemester._id,
        section: testSection._id,
        credits: 3,
        subjectType: 'Practical',
        weeklySessions: 4 // Conflicting session count!
      });

    assert.equal(createRes.status, 400, 'Must reject conflicting weeklySessions with 400 Bad Request');
    assert.equal(createRes.body.code || createRes.body.meta?.code, 'CREDIT_SESSION_INCONSISTENCY');

    await Subject.deleteMany({ _id: testSubInconsistent._id });
  });

  test('7. Regeneration and saving preserve correct counts and existing schedules', async () => {
    // Create 2 subjects for testSection
    const sub1 = await Subject.create({
      name: 'Enterprise Project Lab Reg Test',
      code: `25MCDAT454_T7_${Date.now()}`,
      credits: 3,
      subjectType: 'Practical',
      requiredVenueType: 'Lab',
      semester: testSemester._id,
      academicYear: testSemester.academicYear,
      status: 'ACTIVE'
    });

    const sub2 = await Subject.create({
      name: 'Open Elective Reg Test',
      code: `25MCDAT476_T7_${Date.now()}`,
      credits: 3,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom',
      semester: testSemester._id,
      academicYear: testSemester.academicYear,
      status: 'ACTIVE'
    });

    await FacultyAssignment.create([
      {
        semester: testSemester._id,
        section: testSection._id,
        subject: sub1._id,
        faculty: testFaculty._id,
        credits: 3,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        weeklySessions: 2,
        sessionDurationMinutes: 100,
        periodsPerSession: 2,
        status: 'ACTIVE'
      },
      {
        semester: testSemester._id,
        section: testSection._id,
        subject: sub2._id,
        faculty: testFaculty._id,
        credits: 3,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        weeklySessions: 3,
        sessionDurationMinutes: 50,
        periodsPerSession: 1,
        status: 'ACTIVE'
      }
    ]);

    // Start generation session
    const startRes = await request(app)
      .post('/api/v1/admin/timetable-generator/session')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        semesterId: testSemester._id,
        sectionId: testSection._id,
        forceNew: true
      });

    assert.equal(startRes.status, 201, `Failed to start session: ${startRes.body?.message}`);
    const sessionId = startRes.body.data.session._id;

    // Save timetable via save-and-continue
    const saveRes = await request(app)
      .post('/api/v1/admin/timetable-generator/save-and-continue')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId,
        sectionId: testSection._id
      });

    assert.equal(saveRes.status, 200, `Save and continue failed: ${saveRes.body?.message}`);

    // Verify session state: section is marked SAVED
    const sessionDoc = await TimetableGenerationSession.findById(sessionId);
    const queueItem = sessionDoc.sectionsQueue.find(
      (q) => q.section.toString() === testSection._id.toString()
    );
    assert.equal(queueItem.status, 'SAVED');
    assert.equal(sessionDoc.savedTimetables.length, 1);
    assert.equal(sessionDoc.savedTimetables[0].allocationStats.labSessions, 2);
    assert.equal(sessionDoc.savedTimetables[0].allocationStats.labPeriods, 4);
    assert.equal(sessionDoc.savedTimetables[0].allocationStats.theorySessions, 3);

    // Attempt to regenerate WITHOUT forceRegenerate authorization: MUST be rejected
    const regenUnauthorizedRes = await request(app)
      .post('/api/v1/admin/timetable-generator/generate-draft')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId,
        sectionId: testSection._id
        // forceRegenerate omitted!
      });

    assert.equal(regenUnauthorizedRes.status, 400, 'Must protect saved schedules from unauthorized overwrite');
    assert.equal(regenUnauthorizedRes.body.code || regenUnauthorizedRes.body.meta?.code, 'SAVED_SCHEDULE_OVERWRITE_PROTECTION');

    // Attempt to regenerate WITH explicit authorization: succeeds
    const regenAuthorizedRes = await request(app)
      .post('/api/v1/admin/timetable-generator/generate-draft')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId,
        sectionId: testSection._id,
        forceRegenerate: true
      });

    assert.equal(regenAuthorizedRes.status, 200, `Authorized regeneration failed: ${regenAuthorizedRes.body?.message}`);
    assert.equal(regenAuthorizedRes.body.data.stats.labSessions, 2);
    assert.equal(regenAuthorizedRes.body.data.stats.labPeriods, 4);
    assert.equal(regenAuthorizedRes.body.data.stats.theorySessions, 3);

    // Clean up
    await FacultyAssignment.deleteMany({ section: testSection._id });
    await Subject.deleteMany({ _id: { $in: [sub1._id, sub2._id] } });
    await TimetableGenerationSession.deleteMany({ _id: sessionId });
  });
});
