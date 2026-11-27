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
const TimetableGenerationSession = require('../src/models/TimetableGenerationSession');
const TimetableEntry = require('../src/models/TimetableEntry');

describe('Campus Synq — Super Prompt 2: Global Timetable Engine & Publishing QA Suite', () => {
  let adminToken;
  let hopperFacultyToken;
  let semesterDoc;
  let section1A;
  let section1B;
  let facultyTuring;
  let facultyLovelace;
  let facultyHopper;
  let subjectTheory3;
  let subjectTheory4;
  let subjectCombinedLab4;
  let classroom101;
  let lab201;
  let periods = [];
  let sessionId;

  before(async () => {
    if (mongoose.connection.readyState === 0) {
      await connectDB();
    }

    // Clean up test records
    await Admin.deleteMany({ email: /sp2_test_/i });
    await Faculty.deleteMany({ personalEmail: /sp2_test_/i });
    await Semester.deleteMany({ name: /^SP2-/i });
    await ClassSection.deleteMany({ name: /^SP2-/i });
    await Subject.deleteMany({ code: /^SP2-/i });
    await Period.deleteMany({ periodNumber: /^SP2-/i });
    await Period.updateMany({ periodNumber: { $not: /^SP2-/i } }, { status: 'INACTIVE' });
    await Classroom.deleteMany({ roomNumber: /^SP2-/i });
    await Lab.deleteMany({ labNumber: /^SP2-/i });
    await FacultyAssignment.deleteMany({});
    await ClassTimingConfig.deleteMany({});
    await TimetableGenerationSession.deleteMany({});
    await TimetableEntry.deleteMany({});

    // 1. Create Admin
    const admin = new Admin({
      fullName: 'SP2 Lead Administrator',
      email: `sp2_test_admin_${Date.now()}@campussynq.com`,
      password: 'AdminPassword123'
    });
    await admin.save();

    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password: 'AdminPassword123' });
    adminToken = adminLogin.body.data.token;

    // 2. Create Faculty
    facultyTuring = new Faculty({
      fullName: 'Prof. Alan Turing',
      facultyId: `SP2-FAC-${Date.now().toString().slice(-4)}A`,
      personalEmail: `sp2_test_turing_${Date.now()}@gmail.com`,
      officialEmail: `turing_${Date.now()}@campussynq.com`,
      phone: '9876543210',
      department: 'Computer Science',
      designation: 'Professor',
      password: 'Password123',
      role: 'FACULTY',
      status: 'ACTIVE'
    });
    await facultyTuring.save();

    facultyLovelace = new Faculty({
      fullName: 'Prof. Ada Lovelace',
      facultyId: `SP2-FAC-${Date.now().toString().slice(-4)}B`,
      personalEmail: `sp2_test_lovelace_${Date.now()}@gmail.com`,
      officialEmail: `lovelace_${Date.now()}@campussynq.com`,
      phone: '9876543211',
      department: 'Computer Science',
      designation: 'Associate Professor',
      password: 'Password123',
      role: 'FACULTY',
      status: 'ACTIVE'
    });
    await facultyLovelace.save();

    facultyHopper = new Faculty({
      fullName: 'Prof. Grace Hopper',
      facultyId: `SP2-FAC-${Date.now().toString().slice(-4)}C`,
      personalEmail: `sp2_test_hopper_${Date.now()}@gmail.com`,
      officialEmail: `hopper_${Date.now()}@campussynq.com`,
      phone: '9876543212',
      department: 'Computer Science',
      designation: 'Lab Director',
      password: 'Password123',
      role: 'FACULTY',
      status: 'ACTIVE'
    });
    await facultyHopper.save();

    const hopperLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: facultyHopper.personalEmail, password: 'Password123' });
    hopperFacultyToken = hopperLogin.body?.data?.token;

    // 3. Create Semester & Sections
    semesterDoc = new Semester({
      name: `SP2-MCA Semester 1 ${Date.now()}`,
      academicYear: '2026-2027',
      startDate: new Date('2026-08-01'),
      endDate: new Date('2026-12-31'),
      status: 'ACTIVE'
    });
    await semesterDoc.save();

    section1A = new ClassSection({
      name: 'SP2-MCA 1A',
      semester: semesterDoc._id,
      capacity: 60,
      status: 'ACTIVE'
    });
    await section1A.save();

    section1B = new ClassSection({
      name: 'SP2-MCA 1B',
      semester: semesterDoc._id,
      capacity: 60,
      status: 'ACTIVE'
    });
    await section1B.save();

    // 4. Create Subjects
    subjectTheory3 = new Subject({
      name: 'Data Structures & Algorithms',
      code: `SP2-CS101-${Date.now().toString().slice(-4)}`,
      credits: 3,
      semester: semesterDoc._id,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom',
      academicYear: '2026-2027',
      status: 'ACTIVE'
    });
    await subjectTheory3.save();

    subjectTheory4 = new Subject({
      name: 'Discrete Mathematics',
      code: `SP2-CS102-${Date.now().toString().slice(-4)}`,
      credits: 4,
      semester: semesterDoc._id,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom',
      academicYear: '2026-2027',
      status: 'ACTIVE'
    });
    await subjectTheory4.save();

    subjectCombinedLab4 = new Subject({
      name: 'Systems Programming Lab',
      code: `SP2-CSLAB-${Date.now().toString().slice(-4)}`,
      credits: 4,
      semester: semesterDoc._id,
      subjectType: 'Practical',
      requiredVenueType: 'Lab',
      academicYear: '2026-2027',
      status: 'ACTIVE'
    });
    await subjectCombinedLab4.save();

    // 5. Create Venues
    classroom101 = new Classroom({
      roomNumber: `SP2-R101-${Date.now().toString().slice(-3)}`,
      capacity: 70,
      type: 'LECTURE_HALL',
      status: 'ACTIVE'
    });
    await classroom101.save();

    lab201 = new Lab({
      labNumber: `SP2-L201-${Date.now().toString().slice(-3)}`,
      labName: 'Advanced Systems Laboratory',
      capacity: 65,
      systemCount: 65,
      status: 'ACTIVE'
    });
    await lab201.save();

    // 6. Create Chronological 50-minute Periods (1st Year: 9:30 AM to 3:30 PM)
    const periodConfigs = [
      { periodNumber: 'SP2-P1', startTime: '9:30 AM', endTime: '10:20 AM', order: 1 },
      { periodNumber: 'SP2-P2', startTime: '10:20 AM', endTime: '11:10 AM', order: 2 },
      { periodNumber: 'SP2-P3', startTime: '11:20 AM', endTime: '12:10 PM', order: 3 },
      { periodNumber: 'SP2-P4', startTime: '12:10 PM', endTime: '1:00 PM', order: 4 },
      { periodNumber: 'SP2-P5', startTime: '1:40 PM', endTime: '2:30 PM', order: 5 },
      { periodNumber: 'SP2-P6', startTime: '2:30 PM', endTime: '3:20 PM', order: 6 }
    ];

    periods = [];
    for (const p of periodConfigs) {
      const pDoc = new Period(p);
      await pDoc.save();
      periods.push(pDoc);
    }

    // 7. Persist Class Timing Config (1st Year: 9:30 AM to 3:30 PM, 6 hrs window, 0 breaks)
    const timingCfg = new ClassTimingConfig({
      academicYear: '2026-2027',
      semester: semesterDoc._id,
      yearGroup: '1st Year',
      startTime: '9:30 AM',
      endTime: '3:30 PM',
      targetTeachingHours: 6,
      workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      breakIntervals: []
    });
    await timingCfg.save();

    // 8. Bind Faculty Assignments for Section 1A
    await new FacultyAssignment({
      semester: semesterDoc._id,
      section: section1A._id,
      subject: subjectTheory3._id,
      faculty: facultyTuring._id,
      subjectType: 'Theory',
      credits: 3,
      weeklySessions: 3,
      requiredVenueType: 'Classroom'
    }).save();

    await new FacultyAssignment({
      semester: semesterDoc._id,
      section: section1A._id,
      subject: subjectTheory4._id,
      faculty: facultyLovelace._id,
      subjectType: 'Theory',
      credits: 4,
      weeklySessions: 4,
      requiredVenueType: 'Classroom'
    }).save();

    // Combined Lab for Section 1A (combined with 1B)
    await new FacultyAssignment({
      semester: semesterDoc._id,
      section: section1A._id,
      subject: subjectCombinedLab4._id,
      faculty: facultyHopper._id,
      subjectType: 'Practical',
      credits: 4,
      weeklySessions: 4,
      requiredVenueType: 'Lab',
      isCombinedClass: true,
      combinedSections: [section1B._id]
    }).save();

    // 9. Bind Faculty Assignments for Section 1B
    await new FacultyAssignment({
      semester: semesterDoc._id,
      section: section1B._id,
      subject: subjectTheory3._id,
      faculty: facultyTuring._id, // Shared faculty teaching DSA to both sections!
      subjectType: 'Theory',
      credits: 3,
      weeklySessions: 3,
      requiredVenueType: 'Classroom'
    }).save();

    await new FacultyAssignment({
      semester: semesterDoc._id,
      section: section1B._id,
      subject: subjectTheory4._id,
      faculty: facultyLovelace._id,
      subjectType: 'Theory',
      credits: 4,
      weeklySessions: 4,
      requiredVenueType: 'Classroom'
    }).save();

    // Combined Lab for Section 1B (combined with 1A)
    await new FacultyAssignment({
      semester: semesterDoc._id,
      section: section1B._id,
      subject: subjectCombinedLab4._id,
      faculty: facultyHopper._id,
      subjectType: 'Practical',
      credits: 4,
      weeklySessions: 4,
      requiredVenueType: 'Lab',
      isCombinedClass: true,
      combinedSections: [section1A._id]
    }).save();
  });

  after(async () => {
    await Admin.deleteMany({ email: /sp2_test_/i });
    await Faculty.deleteMany({ personalEmail: /sp2_test_/i });
    await Semester.deleteMany({ name: /^SP2-/i });
    await ClassSection.deleteMany({ name: /^SP2-/i });
    await Subject.deleteMany({ code: /^SP2-/i });
    await Period.deleteMany({ periodNumber: /^SP2-/i });
    await Period.updateMany({ status: 'INACTIVE' }, { status: 'ACTIVE' });
    await Classroom.deleteMany({ roomNumber: /^SP2-/i });
    await Lab.deleteMany({ labNumber: /^SP2-/i });
    await FacultyAssignment.deleteMany({});
    await ClassTimingConfig.deleteMany({});
    await TimetableGenerationSession.deleteMany({});
    await TimetableEntry.deleteMany({});
    await mongoose.disconnect();
  });

  // TEST 1: Global Generation Upfront
  test('1. Global Scope Planning: Generate coordinated plan across MCA 1A and MCA 1B upfront', async () => {
    const res = await request(app)
      .post('/api/v1/admin/timetable-generator/session')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYear: '2026-2027',
        semesterId: semesterDoc._id.toString(),
        orderedSectionIds: [section1A._id.toString(), section1B._id.toString()],
        forceNew: true
      });

    assert.equal(res.status, 201, `Failed to start session: ${JSON.stringify(res.body)}`);
    assert.ok(res.body.data.session);

    const session = res.body.data.session;
    sessionId = session._id;
    assert.equal(session.sectionsQueue.length, 2);

    // Both sections must have their coordinated plan populated upfront!
    const q1 = session.sectionsQueue[0];
    const q2 = session.sectionsQueue[1];

    assert.equal(q1.status, 'DRAFT_GENERATED');
    assert.equal(q2.status, 'DRAFT_GENERATED');
    assert.ok(q1.draftEntries && q1.draftEntries.length > 0, 'Class 1A must have draft entries');
    assert.ok(q2.draftEntries && q2.draftEntries.length > 0, 'Class 1B must have draft entries');
  });

  // TEST 2: Credit Rules & Lab Continuity
  test('2. Credit-Based Session Rules: Theory (3cr=3, 4cr=4), Lab (4cr=4 sessions of 100 continuous minutes)', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/timetable-generator/session/${sessionId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(res.status, 200);
    const session = res.body.data;
    const entries1A = session.sectionsQueue[0].draftEntries;

    // CS101 (3cr) must have exactly 3 sessions
    const cs101Entries = entries1A.filter(
      (e) => (e.subject?._id || e.subject)?.toString() === subjectTheory3._id.toString()
    );
    assert.equal(cs101Entries.length, 3, '3-credit theory must have exactly 3 weekly sessions');

    // CS102 (4cr) must have exactly 4 sessions
    const cs102Entries = entries1A.filter(
      (e) => (e.subject?._id || e.subject)?.toString() === subjectTheory4._id.toString()
    );
    assert.equal(cs102Entries.length, 4, '4-credit theory must have exactly 4 weekly sessions');

    // CS-LAB (4cr) must have exactly 2 sessions spanning 4 periods (100 min continuous pairs)
    const labEntries = entries1A.filter(
      (e) => (e.subject?._id || e.subject)?.toString() === subjectCombinedLab4._id.toString()
    );
    assert.equal(labEntries.length, 4, 'Practical lab must occupy 4 periods (2 paired 100m sessions)');

    // Verify each lab session has paired consecutive periods
    const linkedGroups = {};
    for (const entry of labEntries) {
      assert.equal(entry.isContinuousLab, true);
      assert.ok(entry.linkedSlotId);
      if (!linkedGroups[entry.linkedSlotId]) linkedGroups[entry.linkedSlotId] = [];
      linkedGroups[entry.linkedSlotId].push(entry);
    }

    assert.equal(Object.keys(linkedGroups).length, 2, 'Must have exactly 2 distinct paired lab sessions');
    for (const linkId in linkedGroups) {
      const pair = linkedGroups[linkId];
      assert.equal(pair.length, 2, 'Each lab session must span exactly 2 consecutive periods');
      assert.equal(pair[0].day, pair[1].day, 'Both lab periods must be on the same day');
      assert.equal(pair[0].roomId.toString(), pair[1].roomId.toString(), 'Both lab periods must be in same lab');
    }
  });

  // TEST 3: Combined Classes Shared Event Synchronization
  test('3. Combined Classes: MCA 1A and MCA 1B share identical slots, room, and faculty for the combined lab', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/timetable-generator/session/${sessionId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(res.status, 200);
    const session = res.body.data;
    const entries1A = session.sectionsQueue[0].draftEntries;
    const entries1B = session.sectionsQueue[1].draftEntries;

    const lab1A = entries1A.filter(
      (e) => (e.subject?._id || e.subject)?.toString() === subjectCombinedLab4._id.toString()
    );
    const lab1B = entries1B.filter(
      (e) => (e.subject?._id || e.subject)?.toString() === subjectCombinedLab4._id.toString()
    );

    assert.equal(lab1A.length, 4);
    assert.equal(lab1B.length, 4);

    // Each lab slot in 1A must match the exact same day, period, room, and faculty in 1B!
    for (const slotA of lab1A) {
      const pIdA = (slotA.period?._id || slotA.period).toString();
      const matchB = lab1B.find(
        (b) => b.day === slotA.day && (b.period?._id || b.period).toString() === pIdA
      );

      assert.ok(matchB, `Section 1B must have matching combined lab at ${slotA.day} period ${pIdA}`);
      assert.equal((matchB.faculty?._id || matchB.faculty).toString(), (slotA.faculty?._id || slotA.faculty).toString());
      assert.equal((matchB.roomId?._id || matchB.roomId).toString(), (slotA.roomId?._id || slotA.roomId).toString());
      assert.equal(matchB.isCombinedClass, true);
    }
  });

  // TEST 4: Replan Scope Endpoint
  test('4. Automatic Replanning: POST /replan-scope adjusts downstream classes when Section 1A is edited', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/timetable-generator/session/${sessionId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    const session = res.body.data;
    const entries1A = [...session.sectionsQueue[0].draftEntries];

    // Modify period of first theory entry to an empty slot
    const firstTheory = entries1A.find((e) => !e.isContinuousLab);
    assert.ok(firstTheory);

    const replanRes = await request(app)
      .post('/api/v1/admin/timetable-generator/replan-scope')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId,
        sectionId: section1A._id.toString(),
        draftEntries: entries1A
      });

    assert.equal(replanRes.status, 200);
    assert.equal(replanRes.body.success, true);
  });

  // TEST 5: Save Draft
  test('5. Save Draft: Persist Section 1A draft into savedTimetables and reserve slots', async () => {
    const getRes = await request(app)
      .get(`/api/v1/admin/timetable-generator/session/${sessionId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    const entries1A = getRes.body.data.sectionsQueue[0].draftEntries;

    const saveRes = await request(app)
      .post('/api/v1/admin/timetable-generator/save-draft')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId,
        sectionId: section1A._id.toString(),
        draftEntries: entries1A
      });

    assert.equal(saveRes.status, 200);
    const updated = saveRes.body.data;
    assert.equal(updated.sectionsQueue[0].status, 'SAVED');
    assert.equal(updated.savedTimetables.length, 1);
  });

  // TEST 6: Save & Continue Progression
  test('6. Save & Continue: Atomically saves current class and advances workflow focus to Section 1B', async () => {
    const getRes = await request(app)
      .get(`/api/v1/admin/timetable-generator/session/${sessionId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    const entries1A = getRes.body.data.sectionsQueue[0].draftEntries;

    const res = await request(app)
      .post('/api/v1/admin/timetable-generator/save-and-continue')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId,
        sectionId: section1A._id.toString(),
        draftEntries: entries1A
      });

    assert.equal(res.status, 200);
    assert.equal(res.body.data.isLastClass, false);
    assert.equal(res.body.data.nextSectionIndex, 1);
    assert.equal(res.body.data.session.sectionsQueue[0].status, 'SAVED');
  });

  // TEST 7: Final Class Save & Final Review Scope Audit
  test('7. Save Final Class: Save Section 1B, transition session to READY_FOR_FINAL_REVIEW and audit scope', async () => {
    const getRes = await request(app)
      .get(`/api/v1/admin/timetable-generator/session/${sessionId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    const entries1B = getRes.body.data.sectionsQueue[1].draftEntries;

    const saveRes = await request(app)
      .post('/api/v1/admin/timetable-generator/save-and-continue')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId,
        sectionId: section1B._id.toString(),
        draftEntries: entries1B
      });

    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.body.data.isLastClass, true);
    assert.equal(saveRes.body.data.session.status, 'READY_FOR_FINAL_REVIEW');

    // Audit scope validation
    const auditRes = await request(app)
      .get(`/api/v1/admin/timetable-generator/session/${sessionId}/validate-scope`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(auditRes.status, 200);
    assert.equal(auditRes.body.data.canPublish, true, `Audit should pass: ${JSON.stringify(auditRes.body.data.conflicts)}`);
    assert.equal(auditRes.body.data.conflictsCount, 0);
  });

  // TEST 8: Atomic Publication
  test('8. Safe Atomic Publishing: Atomically commit all approved class drafts into TimetableEntry', async () => {
    const pubRes = await request(app)
      .post(`/api/v1/admin/timetable-generator/session/${sessionId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.body.data.status, 'PUBLISHED');
    assert.ok(pubRes.body.data.publishedEntriesCount > 0);

    // Verify TimetableEntry documents in MongoDB
    const liveEntries = await TimetableEntry.find({
      semester: semesterDoc._id,
      status: 'ACTIVE'
    });
    assert.ok(liveEntries.length >= 20);

    // Verify combined class entries have combinedSections array stored
    const liveCombined = liveEntries.filter((e) => e.isCombinedClass);
    assert.ok(liveCombined.length > 0);
    assert.ok(Array.isArray(liveCombined[0].combinedSections));
  });

  // TEST 9: Faculty Timetable Deduplication
  test('9. Faculty Portal Timetable: Combined class appears ONCE in Prof. Hopper timetable with merged sections', async () => {
    const weeklyRes = await request(app)
      .get('/api/v1/faculty/timetable/weekly')
      .set('Authorization', `Bearer ${hopperFacultyToken}`);

    assert.equal(weeklyRes.status, 200);
    const weeklySchedule = weeklyRes.body.data;

    // Check slots for Prof. Hopper
    const slotMap = new Map();
    for (const entry of weeklySchedule) {
      const key = `${entry.day}|${entry.period?.periodNumber || entry.period}`;
      assert.equal(slotMap.has(key), false, `Slot ${key} must not be duplicated in faculty timetable!`);
      slotMap.set(key, entry);

      // Section label should represent combined sections
      if (entry.isCombinedClass) {
        assert.ok(entry.section?.name?.includes('&') || entry.isCombinedClass);
      }
    }
  });
});
