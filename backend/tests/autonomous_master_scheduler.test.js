const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const connectDB = require('../src/config/db');
const Admin = require('../src/models/Admin');
const Faculty = require('../src/models/Faculty');
const Semester = require('../src/models/Semester');
const ClassSection = require('../src/models/ClassSection');
const Subject = require('../src/models/Subject');
const Period = require('../src/models/Period');
const Classroom = require('../src/models/Classroom');
const Lab = require('../src/models/Lab');
const FacultyAssignment = require('../src/models/FacultyAssignment');
const ClassTimingConfig = require('../src/models/ClassTimingConfig');
const TimetableEntry = require('../src/models/TimetableEntry');
const TimetableGenerationSession = require('../src/models/TimetableGenerationSession');
const {
  generateTimetableForSection,
  generateGlobalPlanForScope,
  validateDraftSchedule,
  expandSessionRequirements,
  filterPeriodsForTimingConfig
} = require('../src/services/timetableGeneratorService');

describe('Campus Synq — Autonomous Master Scheduler & Autosave Suite', () => {
  let adminToken;
  let testSemester;
  let testSectionA;
  let testSectionB;
  let testFacultyA;
  let testFacultyB;
  let testSubjectTheory3;
  let testSubjectTheory4;
  let testSubjectLab4;
  let allTestPeriods = [];
  let testClassrooms = [];
  let testLabs = [];

  before(async () => {
    if (mongoose.connection.readyState === 0) {
      await connectDB();
    }

    // 1. Authenticate Admin
    let admin = await Admin.findOne({ email: 'admin@campussynq.com' });
    if (!admin) {
      admin = new Admin({
        fullName: 'Master Scheduler Admin',
        email: 'admin@campussynq.com',
        password: 'Password123'
      });
      await admin.save();
    }

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@campussynq.com', password: 'Password123' });
    adminToken = adminLogin.body.data.token;

    // 2. Load Periods
    allTestPeriods = await Period.find({ status: 'ACTIVE' }).sort({ order: 1 }).lean();
    if (allTestPeriods.length < 6) {
      const pData = [
        { periodNumber: 'P1', startTime: '9:00 AM', endTime: '9:50 AM', order: 1 },
        { periodNumber: 'P2', startTime: '10:00 AM', endTime: '10:50 AM', order: 2 },
        { periodNumber: 'P3', startTime: '11:00 AM', endTime: '11:50 AM', order: 3 },
        { periodNumber: 'P4', startTime: '1:00 PM', endTime: '1:50 PM', order: 4 },
        { periodNumber: 'P5', startTime: '2:00 PM', endTime: '2:50 PM', order: 5 },
        { periodNumber: 'P6', startTime: '3:00 PM', endTime: '3:50 PM', order: 6 },
        { periodNumber: 'P7', startTime: '4:00 PM', endTime: '4:50 PM', order: 7 }
      ];
      for (const p of pData) {
        await Period.findOneAndUpdate(
          { periodNumber: p.periodNumber },
          { ...p, status: 'ACTIVE' },
          { upsert: true, new: true }
        );
      }
      allTestPeriods = await Period.find({ status: 'ACTIVE' }).sort({ order: 1 }).lean();
    }

    // 3. Isolated Academic Scope
    testSemester = await Semester.findOneAndUpdate(
      { name: 'AUTONOMOUS-SEM-1', academicYear: '2026-2027' },
      { name: 'AUTONOMOUS-SEM-1', academicYear: '2026-2027', status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    testSectionA = await ClassSection.findOneAndUpdate(
      { name: 'AUTO-SEC-A', semester: testSemester._id },
      { name: 'AUTO-SEC-A', semester: testSemester._id, capacity: 50, status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    testSectionB = await ClassSection.findOneAndUpdate(
      { name: 'AUTO-SEC-B', semester: testSemester._id },
      { name: 'AUTO-SEC-B', semester: testSemester._id, capacity: 50, status: 'ACTIVE' },
      { upsert: true, new: true }
    );

    testFacultyA = await Faculty.findOneAndUpdate(
      { officialEmail: 'autofac_a@campussynq.com' },
      {
        fullName: 'Prof. Auto Alpha',
        facultyId: 'AUTO-FAC-01',
        officialEmail: 'autofac_a@campussynq.com',
        personalEmail: 'autofac_a@gmail.com',
        phone: '9988776651',
        designation: 'Associate Professor',
        department: 'Computer Science',
        password: 'Password123',
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    testFacultyB = await Faculty.findOneAndUpdate(
      { officialEmail: 'autofac_b@campussynq.com' },
      {
        fullName: 'Prof. Auto Beta',
        facultyId: 'AUTO-FAC-02',
        officialEmail: 'autofac_b@campussynq.com',
        personalEmail: 'autofac_b@gmail.com',
        phone: '9988776652',
        designation: 'Assistant Professor',
        department: 'Computer Science',
        password: 'Password123',
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    testSubjectTheory3 = await Subject.findOneAndUpdate(
      { code: 'AUTO-TH3' },
      {
        name: 'Algorithms Theory (3 Credits)',
        code: 'AUTO-TH3',
        semester: testSemester._id,
        credits: 3,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        weeklySessions: 3,
        sessionDurationMinutes: 50,
        periodsPerSession: 1,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    testSubjectTheory4 = await Subject.findOneAndUpdate(
      { code: 'AUTO-TH4' },
      {
        name: 'Operating Systems (4 Credits)',
        code: 'AUTO-TH4',
        semester: testSemester._id,
        credits: 4,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        weeklySessions: 4,
        sessionDurationMinutes: 50,
        periodsPerSession: 1,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    testSubjectLab4 = await Subject.findOneAndUpdate(
      { code: 'AUTO-LAB4' },
      {
        name: 'Cloud Computing Lab (4 Credits)',
        code: 'AUTO-LAB4',
        semester: testSemester._id,
        credits: 4,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        weeklySessions: 4,
        sessionDurationMinutes: 100,
        periodsPerSession: 2,
        status: 'ACTIVE'
      },
      { upsert: true, new: true }
    );

    // Classrooms and Labs
    const r1 = await Classroom.findOneAndUpdate(
      { roomNumber: 'AUTO-CR101' },
      { roomNumber: 'AUTO-CR101', name: 'Auto Classroom 101', capacity: 60, status: 'AVAILABLE' },
      { upsert: true, new: true }
    );
    const r2 = await Classroom.findOneAndUpdate(
      { roomNumber: 'AUTO-CR102' },
      { roomNumber: 'AUTO-CR102', name: 'Auto Classroom 102', capacity: 60, status: 'AVAILABLE' },
      { upsert: true, new: true }
    );
    testClassrooms = [r1, r2];

    const l1 = await Lab.findOneAndUpdate(
      { labNumber: 'AUTO-LAB01' },
      { labNumber: 'AUTO-LAB01', labName: 'Auto Systems Lab', capacity: 45, status: 'AVAILABLE' },
      { upsert: true, new: true }
    );
    testLabs = [l1];
  });

  test('1. Academic Scope Selection loads real database records without fabricated data', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/configure-class-subjects/summary?semesterId=${testSemester._id}&sectionId=${testSectionA._id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.academicContext.academicYear, '2026-2027');
    assert.equal(res.body.data.academicContext.semester._id.toString(), testSemester._id.toString());
    assert.equal(res.body.data.academicContext.section._id.toString(), testSectionA._id.toString());
  });

  test('2. Subject Creation: POST /api/v1/admin/subjects persists subject to DB immediately', async () => {
    const res = await request(app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Database Engineering Lab',
        code: `AUTO-DBL-${Date.now().toString().slice(-4)}`,
        semester: testSemester._id,
        credits: 4,
        subjectType: 'Practical',
        requiredVenueType: 'Lab'
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.ok(res.body.data._id);
    assert.equal(res.body.data.credits, 4);
    assert.equal(res.body.data.subjectType, 'Practical');
    assert.equal(res.body.data.requiredVenueType, 'Lab');

    // Verify persisted in DB
    const persisted = await Subject.findById(res.body.data._id);
    assert.ok(persisted);
  });

  test('3. Automatic Assignment Saving: Faculty assignment persists automatically to database', async () => {
    await FacultyAssignment.deleteMany({
      semester: testSemester._id,
      section: testSectionA._id,
      subject: testSubjectTheory3._id
    });

    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: testFacultyA._id,
        subject: testSubjectTheory3._id,
        semester: testSemester._id,
        section: testSectionA._id,
        credits: 3,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        weeklySessions: 3
      });

    assert.equal(res.status, 201);
    assert.ok(res.body.data._id);
    assert.equal(res.body.data.credits, 3);
    assert.equal(res.body.data.weeklySessions, 3);

    // Verify persistent DB record
    const assignDoc = await FacultyAssignment.findById(res.body.data._id);
    assert.ok(assignDoc);
    assert.equal(assignDoc.faculty.toString(), testFacultyA._id.toString());
  });

  test('4. Autosave Debounced Update: Editing assignment fields via PUT updates DB record', async () => {
    await FacultyAssignment.deleteMany({
      semester: testSemester._id,
      section: testSectionA._id,
      subject: testSubjectTheory4._id
    });

    // Create assignment for 4-credit theory
    const created = await FacultyAssignment.create({
      faculty: testFacultyA._id,
      subject: testSubjectTheory4._id,
      semester: testSemester._id,
      section: testSectionA._id,
      credits: 4,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom',
      weeklySessions: 4
    });

    // Simulate autosave field change (e.g. updating venue or credits)
    const updateRes = await request(app)
      .put(`/api/v1/admin/faculty-assignments/${created._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        requiredVenueType: 'Classroom',
        weeklySessions: 4,
        isCombinedClass: false
      });

    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.weeklySessions, 4);

    const checkDB = await FacultyAssignment.findById(created._id);
    assert.equal(checkDB.weeklySessions, 4);
  });

  test('5. Credit Rules Enforcement: Expand 3-credit theory, 4-credit theory, and 4-credit practical', async () => {
    const assignments = [
      {
        _id: new mongoose.Types.ObjectId(),
        subject: testSubjectTheory3,
        faculty: testFacultyA,
        credits: 3,
        subjectType: 'Theory',
        weeklySessions: 3
      },
      {
        _id: new mongoose.Types.ObjectId(),
        subject: testSubjectTheory4,
        faculty: testFacultyA,
        credits: 4,
        subjectType: 'Theory',
        weeklySessions: 4
      },
      {
        _id: new mongoose.Types.ObjectId(),
        subject: testSubjectLab4,
        faculty: testFacultyB,
        credits: 4,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        weeklySessions: 4
      }
    ];

    const expanded = expandSessionRequirements({ assignments });

    // 3 credits theory = 3 sessions, 50 min, 1 period each
    const th3 = expanded.filter((r) => r.subject.code === 'AUTO-TH3');
    assert.equal(th3.length, 3);
    assert.equal(th3[0].durationMinutes, 50);
    assert.equal(th3[0].periodCount, 1);

    // 4 credits theory = 4 sessions, 50 min, 1 period each
    const th4 = expanded.filter((r) => r.subject.code === 'AUTO-TH4');
    assert.equal(th4.length, 4);
    assert.equal(th4[0].durationMinutes, 50);
    assert.equal(th4[0].periodCount, 1);

    // 4 credits practical = 2 weekly sessions, 100 continuous minutes (2 periods) each
    const lab4 = expanded.filter((r) => r.subject.code === 'AUTO-LAB4');
    assert.equal(lab4.length, 2);
    assert.equal(lab4[0].durationMinutes, 100);
    assert.equal(lab4[0].sessionDurationMinutes, 100);
    assert.equal(lab4[0].periodCount, 2);
  });

  test('6. Configurable Class Period Range: Start Period (P1) and End Period (P6) restricts period filtering', async () => {
    const p1 = allTestPeriods.find((p) => p.periodNumber === 'P1');
    const p6 = allTestPeriods.find((p) => p.periodNumber === 'P6');
    assert.ok(p1 && p6, 'P1 and P6 must exist');

    // Save period range config via API
    const saveRes = await request(app)
      .post('/api/v1/admin/class-timing-config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYear: '2026-2027',
        semester: testSemester._id,
        section: testSectionA._id,
        startPeriod: p1._id,
        endPeriod: p6._id
      });

    assert.equal(saveRes.status, 200);
    assert.ok(saveRes.body.data.startPeriod);
    assert.ok(saveRes.body.data.endPeriod);

    // Test filterPeriodsForTimingConfig
    const filtered = filterPeriodsForTimingConfig(allTestPeriods, {
      startPeriod: p1._id,
      endPeriod: p6._id,
      startTime: p1.startTime,
      endTime: p6.endTime
    });

    assert.ok(filtered.length >= 1);
    assert.ok(filtered.every((p) => (p.order || 1) >= (p1.order || 1) && (p.order || 1) <= (p6.order || 1)));
    assert.ok(!filtered.some((p) => p.periodNumber === 'P7' || p.periodNumber === 'P8'));
  });

  test('7. Period Range Validation: Start Period after End Period is rejected with 400', async () => {
    const p1 = allTestPeriods.find((p) => p.periodNumber === 'P1');
    const p6 = allTestPeriods.find((p) => p.periodNumber === 'P6');

    const invalidRes = await request(app)
      .post('/api/v1/admin/class-timing-config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYear: '2026-2027',
        semester: testSemester._id,
        section: testSectionA._id,
        startPeriod: p6._id, // P6
        endPeriod: p1._id    // P1 (invalid: start > end)
      });

    assert.equal(invalidRes.status, 400);
    assert.ok(invalidRes.body.message.includes('cannot be after End Period'));
  });

  test('8. Removal of 6-Period Limit & Saturday Half-Day Enforcement (Max 3 Teaching Periods)', async () => {
    const p1 = allTestPeriods.find((p) => p.periodNumber === 'P1');
    const p2 = allTestPeriods.find((p) => p.periodNumber === 'P2');
    const p3 = allTestPeriods.find((p) => p.periodNumber === 'P3');
    const p4 = allTestPeriods.find((p) => p.periodNumber === 'P4');

    // 1. Saturday with 4 periods or P4 is rejected (Saturday max limit is 3, P1-P3 only)
    const fourEntriesOnSaturday = [p1, p2, p3, p4].map((p) => ({
      _id: new mongoose.Types.ObjectId(),
      section: testSectionA._id,
      day: 'Saturday',
      period: p._id,
      subject: testSubjectTheory3._id,
      faculty: testFacultyA._id,
      roomId: testClassrooms[0]._id,
      roomDetails: { roomNumber: 'AUTO-CR101' }
    }));

    const satResult = await validateDraftSchedule({
      draftEntries: fourEntriesOnSaturday,
      semesterId: testSemester._id,
      sectionId: testSectionA._id,
      savedTimetables: []
    });

    assert.equal(satResult.isValid, false);
    assert.ok(satResult.conflicts.some((c) => c.type === 'SATURDAY_LIMIT_EXCEEDED' || c.type === 'INVALID_SATURDAY_PERIOD'));
    assert.ok(satResult.conflicts.some((c) => c.message.includes('Saturday')));

    // 2. Schedule using 7 eligible periods on a weekday is allowed (arbitrary 6-hour daily limit removed)
    const p5 = allTestPeriods.find((p) => p.periodNumber === 'P5');
    const p6 = allTestPeriods.find((p) => p.periodNumber === 'P6');
    const p7 = allTestPeriods.find((p) => p.periodNumber === 'P7');
    const sevenEntriesOnMonday = [p1, p2, p3, p4, p5, p6, p7].map((p) => ({
      _id: new mongoose.Types.ObjectId(),
      section: testSectionA._id,
      day: 'Monday',
      period: p._id,
      subject: testSubjectTheory3._id,
      faculty: testFacultyA._id,
      roomId: testClassrooms[0]._id,
      roomDetails: { roomNumber: 'AUTO-CR101' }
    }));

    const monResult = await validateDraftSchedule({
      draftEntries: sevenEntriesOnMonday,
      semesterId: testSemester._id,
      sectionId: testSectionA._id,
      savedTimetables: []
    });

    // Validates that DAILY_PERIOD_LIMIT_EXCEEDED is NOT triggered because 7 valid institutional periods exist
    assert.ok(!monResult.conflicts.some((c) => c.type === 'DAILY_PERIOD_LIMIT_EXCEEDED'));
  });

  test('9. Faculty Slot Locking: Saved Section A timetable locks faculty and room slots for Section B', async () => {
    const p1 = allTestPeriods.find((p) => p.periodNumber === 'P1');
    const p2 = allTestPeriods.find((p) => p.periodNumber === 'P2');

    // Section A timetable saved on Monday P1 with Prof. Auto Alpha
    const savedSectionATimetable = {
      section: testSectionA._id,
      entries: [
        {
          day: 'Monday',
          period: p1._id,
          faculty: testFacultyA._id,
          subject: testSubjectTheory3._id,
          roomId: testClassrooms[0]._id,
          roomType: 'Classroom',
          isCombinedClass: false
        }
      ]
    };

    // Attempt to validate Section B draft on the same day & period with Prof. Auto Alpha
    const sectionBDraftWithConflict = [
      {
        _id: new mongoose.Types.ObjectId(),
        section: testSectionB._id,
        day: 'Monday',
        period: p1._id, // SAME PERIOD
        faculty: testFacultyA._id, // SAME FACULTY
        subject: testSubjectTheory4._id,
        roomId: testClassrooms[1]._id
      }
    ];

    const valResult = await validateDraftSchedule({
      draftEntries: sectionBDraftWithConflict,
      semesterId: testSemester._id,
      sectionId: testSectionB._id,
      savedTimetables: [savedSectionATimetable]
    });

    assert.equal(valResult.isValid, false);
    assert.ok(valResult.conflicts.some((c) => c.type === 'FACULTY_CONFLICT'));
    assert.ok(valResult.conflicts.some((c) => c.message.includes('already scheduled in another class')));
  });

  test('10. Automatic Timetable Generation: Section A generates full credit-compliant schedule without exceeding 6 periods/day', async () => {
    // Ensure Section A has assignments
    await FacultyAssignment.deleteMany({ section: testSectionA._id });
    await FacultyAssignment.create([
      {
        faculty: testFacultyA._id,
        subject: testSubjectTheory3._id,
        semester: testSemester._id,
        section: testSectionA._id,
        credits: 3,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        weeklySessions: 3,
        status: 'ACTIVE'
      },
      {
        faculty: testFacultyB._id,
        subject: testSubjectLab4._id,
        semester: testSemester._id,
        section: testSectionA._id,
        credits: 4,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        weeklySessions: 4,
        status: 'ACTIVE'
      }
    ]);

    const genResult = await generateTimetableForSection({
      semesterId: testSemester._id,
      sectionId: testSectionA._id,
      savedTimetables: [],
      customWorkingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
    });

    assert.equal(genResult.success, true);
    assert.ok(genResult.draftEntries && genResult.draftEntries.length >= 7); // 3 theory periods + (2 lab sessions * 2 periods = 4 lab periods) = 7 periods!

    // Verify 6-period daily limit on every day
    const dayCounts = {};
    for (const e of genResult.draftEntries) {
      dayCounts[e.day] = (dayCounts[e.day] || 0) + 1;
    }
    for (const day in dayCounts) {
      assert.ok(dayCounts[day] <= 6, `Day ${day} must have <= 6 periods, got ${dayCounts[day]}`);
    }

    // Verify 4-credit lab received 2 distinct continuous sessions (each with linked pair)
    const labEntries = genResult.draftEntries.filter((e) => e.roomType === 'Lab');
    assert.equal(labEntries.length, 4); // 2 sessions * 2 periods = 4 periods
    const distinctLabLinkedIds = new Set(labEntries.map((e) => e.linkedSlotId).filter(Boolean));
    assert.equal(distinctLabLinkedIds.size, 2); // Exactly 2 distinct 100-min continuous lab blocks
  });

  after(async () => {
    await mongoose.disconnect();
  });
});
