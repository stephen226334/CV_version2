const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const connectDB = require('../src/config/db');

// Models
const Admin = require('../src/models/Admin');
const Faculty = require('../src/models/Faculty');
const Semester = require('../src/models/Semester');
const Subject = require('../src/models/Subject');
const ClassSection = require('../src/models/ClassSection');
const Period = require('../src/models/Period');
const Classroom = require('../src/models/Classroom');
const Lab = require('../src/models/Lab');
const FacultyAssignment = require('../src/models/FacultyAssignment');
const TimetableGenerationSession = require('../src/models/TimetableGenerationSession');

let adminToken = '';
let deanToken = '';

let testSemester = null;
let sectionMCA1 = null;
let sectionMCA2 = null;

let theorySub3Cr = null;
let theorySub4Cr = null;
let labSub4Cr = null;

let facultyDrAlan = null;
let facultyProfGrace = null;

let classroom101 = null;
let lab201 = null;
let periods = [];

let activeSessionId = null;

test.before(async () => {
  if (mongoose.connection.readyState === 0) {
    await connectDB();
  }

  // Clean existing test entities
  await Promise.all([
    TimetableGenerationSession.deleteMany({}),
    FacultyAssignment.deleteMany({}),
    Admin.deleteMany({ email: { $in: ['test_generator_admin@campussynq.test', 'test_generator_dean@campussynq.test'] } }),
    Faculty.deleteMany({ facultyId: { $in: ['GEN_FAC_ALAN', 'GEN_FAC_GRACE'] } }),
    Semester.deleteMany({ name: 'Automated Timetable Generation Sem' }),
    Subject.deleteMany({ code: { $in: ['MCA-CS301', 'MCA-CS401', 'MCA-LAB401'] } }),
    ClassSection.deleteMany({ name: { $in: ['MCA-2026-Alpha', 'MCA-2026-Beta'] } }),
    Period.deleteMany({ periodNumber: { $in: [101, 102, 103, 104, 105, 106] } }),
    Period.updateMany({ periodNumber: { $nin: [101, 102, 103, 104, 105, 106] } }, { status: 'INACTIVE' }),
    Classroom.deleteMany({ roomNumber: 'GEN-R101' }),
    Lab.deleteMany({ labNumber: 'GEN-L201' })
  ]);

  // 1. Create Admin & Dean accounts & obtain tokens
  await Admin.create({
    fullName: 'Test Generator Admin',
    email: 'test_generator_admin@campussynq.test',
    password: 'Password123!',
    role: 'ADMIN'
  });

  await Admin.create({
    fullName: 'Dean Generation Oversight',
    email: 'test_generator_dean@campussynq.test',
    password: 'Password123!',
    role: 'DEAN'
  });

  const adminLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'test_generator_admin@campussynq.test', password: 'Password123!' });
  adminToken = adminLogin.body.data.token;

  const deanLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'test_generator_dean@campussynq.test', password: 'Password123!' });
  deanToken = deanLogin.body.data.token;

  // 2. Create Faculty
  facultyDrAlan = await Faculty.create({
    fullName: 'Dr. Alan Turing',
    facultyId: 'GEN_FAC_ALAN',
    personalEmail: 'alan.gen@example.com',
    officialEmail: 'alan.gen@campussynq.com',
    password: 'Password123!',
    phone: '9876543210',
    designation: 'Professor',
    department: 'Computer Science',
    status: 'ACTIVE'
  });

  facultyProfGrace = await Faculty.create({
    fullName: 'Prof. Grace Hopper',
    facultyId: 'GEN_FAC_GRACE',
    personalEmail: 'grace.gen@example.com',
    officialEmail: 'grace.gen@campussynq.com',
    password: 'Password123!',
    phone: '9876543211',
    designation: 'Associate Professor',
    department: 'Computer Science',
    status: 'ACTIVE'
  });

  // 3. Create Semester
  testSemester = await Semester.create({
    name: 'Automated Timetable Generation Sem',
    academicYear: '2026-2027',
    startDate: new Date('2026-08-01'),
    endDate: new Date('2026-12-20'),
    status: 'ACTIVE'
  });

  // 4. Create Class Sections
  sectionMCA1 = await ClassSection.create({
    name: 'MCA-2026-Alpha',
    semester: testSemester._id,
    capacity: 60,
    status: 'ACTIVE'
  });

  sectionMCA2 = await ClassSection.create({
    name: 'MCA-2026-Beta',
    semester: testSemester._id,
    capacity: 60,
    status: 'ACTIVE'
  });

  // 5. Create Subjects conforming to Master Prompt rules
  // Theory 3 credits: 3 sessions/wk (50m each)
  theorySub3Cr = await Subject.create({
    name: 'Advanced Database Systems',
    code: 'MCA-CS301',
    semester: testSemester._id,
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    status: 'ACTIVE'
  });

  // Theory 4 credits: 4 sessions/wk (50m each)
  theorySub4Cr = await Subject.create({
    name: 'Cloud Computing & Distributed Architecture',
    code: 'MCA-CS401',
    semester: testSemester._id,
    credits: 4,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    status: 'ACTIVE'
  });

  // Practical 4 credits: 4 lab sessions/wk (100 continuous minutes each = 2 consecutive periods)
  labSub4Cr = await Subject.create({
    name: 'Cloud Native Microservices Lab',
    code: 'MCA-LAB401',
    semester: testSemester._id,
    credits: 4,
    subjectType: 'Practical',
    requiredVenueType: 'Lab',
    isContinuousLab: true,
    labDurationMinutes: 100,
    status: 'ACTIVE'
  });

  // 6. Create Rooms
  classroom101 = await Classroom.create({
    roomNumber: 'GEN-R101',
    capacity: 65,
    status: 'ACTIVE'
  });

  lab201 = await Lab.create({
    labNumber: 'GEN-L201',
    labName: 'Cloud & AI Innovation Lab',
    capacity: 45,
    status: 'ACTIVE'
  });

  // 7. Create 6 distinct chronological periods
  const periodDefs = [
    { periodNumber: 101, startTime: '09:00', endTime: '09:50' },
    { periodNumber: 102, startTime: '10:00', endTime: '10:50' },
    { periodNumber: 103, startTime: '11:00', endTime: '11:50' },
    { periodNumber: 104, startTime: '12:00', endTime: '12:50' },
    { periodNumber: 105, startTime: '14:00', endTime: '14:50' },
    { periodNumber: 106, startTime: '15:00', endTime: '15:50' }
  ];

  for (const p of periodDefs) {
    const doc = await Period.create({
      periodNumber: p.periodNumber,
      startTime: p.startTime,
      endTime: p.endTime,
      status: 'ACTIVE'
    });
    periods.push(doc);
  }

  // 8. Create Faculty Assignments
  // Section Alpha:
  // - Dr. Alan: MCA-CS301 (Theory 3cr -> 3 sessions)
  // - Prof. Grace: MCA-LAB401 (Lab 4cr -> 4 sessions * 2 periods = 8 periods)
  // Total Section Alpha entries = 11 periods.
  await FacultyAssignment.create({
    semester: testSemester._id,
    section: sectionMCA1._id,
    subject: theorySub3Cr._id,
    faculty: facultyDrAlan._id,
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    weeklySessions: 3,
    status: 'ACTIVE'
  });

  await FacultyAssignment.create({
    semester: testSemester._id,
    section: sectionMCA1._id,
    subject: labSub4Cr._id,
    faculty: facultyProfGrace._id,
    credits: 4,
    subjectType: 'Practical',
    requiredVenueType: 'Lab',
    weeklySessions: 4,
    status: 'ACTIVE'
  });

  // Section Beta:
  // - Dr. Alan: MCA-CS401 (Theory 4cr -> 4 sessions)
  // - Prof. Grace: MCA-CS301 (Theory 3cr -> 3 sessions)
  // Total Section Beta entries = 7 periods.
  // Note: Dr. Alan and Prof. Grace teach in both sections!
  // This rigorously tests that Section 1's saved allocations freeze those slots so Section 2 does not double-book them!
  await FacultyAssignment.create({
    semester: testSemester._id,
    section: sectionMCA2._id,
    subject: theorySub4Cr._id,
    faculty: facultyDrAlan._id,
    credits: 4,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    weeklySessions: 4,
    status: 'ACTIVE'
  });

  await FacultyAssignment.create({
    semester: testSemester._id,
    section: sectionMCA2._id,
    subject: theorySub3Cr._id,
    faculty: facultyProfGrace._id,
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    weeklySessions: 3,
    status: 'ACTIVE'
  });
});

test.after(async () => {
  await Promise.all([
    TimetableGenerationSession.deleteMany({}),
    FacultyAssignment.deleteMany({}),
    Admin.deleteMany({ email: { $in: ['test_generator_admin@campussynq.test', 'test_generator_dean@campussynq.test'] } }),
    Faculty.deleteMany({ facultyId: { $in: ['GEN_FAC_ALAN', 'GEN_FAC_GRACE'] } }),
    Semester.deleteMany({ name: 'Automated Timetable Generation Sem' }),
    Subject.deleteMany({ code: { $in: ['MCA-CS301', 'MCA-CS401', 'MCA-LAB401'] } }),
    ClassSection.deleteMany({ name: { $in: ['MCA-2026-Alpha', 'MCA-2026-Beta'] } }),
    Period.deleteMany({ periodNumber: { $in: [101, 102, 103, 104, 105, 106] } }),
    Period.updateMany({ status: 'INACTIVE' }, { status: 'ACTIVE' }),
    Classroom.deleteMany({ roomNumber: 'GEN-R101' }),
    Lab.deleteMany({ labNumber: 'GEN-L201' })
  ]);
  if (mongoose.connection.readyState === 1) {
    await mongoose.disconnect();
  }
});

test('STAGE 2 — 1. Start generation session & auto-generate first class draft', async () => {
  const res = await request(app)
    .post('/api/v1/admin/timetable-generator/session')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      academicYear: '2026-2027',
      semesterId: testSemester._id.toString(),
      orderedSectionIds: [sectionMCA1._id.toString(), sectionMCA2._id.toString()],
      forceNew: true
    });

  assert.equal(res.status, 201);
  assert.equal(res.body.success, true);
  assert.ok(res.body.data.session._id);

  activeSessionId = res.body.data.session._id;
  const session = res.body.data.session;

  // Session state checks
  assert.equal(session.sectionsQueue.length, 2);
  assert.equal(session.currentSectionIndex, 0);
  assert.equal(session.status, 'IN_PROGRESS');

  // Queue item 1 (Class 1: Section Alpha) must be DRAFT_GENERATED
  assert.equal(session.sectionsQueue[0].status, 'DRAFT_GENERATED');
  assert.ok(['PENDING', 'DRAFT_GENERATED'].includes(session.sectionsQueue[1].status));

  // Draft entries check for Class 1 (Section Alpha)
  // 3 theory periods (MCA-CS301) + 2 lab sessions * 2 continuous periods (MCA-LAB401) = 7 periods total
  const draft = session.draftTimetable;
  assert.equal(draft.length, 7);

  const theorySlots = draft.filter((e) => !e.isContinuousLab);
  const labSlots = draft.filter((e) => e.isContinuousLab);

  assert.equal(theorySlots.length, 3);
  assert.equal(labSlots.length, 4);

  // Verify lab slots are properly paired in consecutive periods with linkedSlotId
  const linkedGroups = {};
  for (const ls of labSlots) {
    assert.ok(ls.linkedSlotId, 'Continuous lab slot must have linkedSlotId');
    if (!linkedGroups[ls.linkedSlotId]) linkedGroups[ls.linkedSlotId] = [];
    linkedGroups[ls.linkedSlotId].push(ls);
  }

  // There should be exactly 2 linked lab pairs
  const groupKeys = Object.keys(linkedGroups);
  assert.equal(groupKeys.length, 2);

  for (const key of groupKeys) {
    const pair = linkedGroups[key];
    assert.equal(pair.length, 2, 'Lab session must occupy exactly 2 consecutive periods');
    assert.equal(pair[0].day, pair[1].day, 'Paired lab periods must be on the same day');
    assert.equal(pair[0].roomId._id || pair[0].roomId, pair[1].roomId._id || pair[1].roomId, 'Paired lab periods must share the same laboratory');
  }
});

test('STAGE 2 — 2. Validate draft: Detect duplicate slot and faculty collision', async () => {
  // Fetch session draft
  const sessionRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/session/${activeSessionId}`)
    .set('Authorization', `Bearer ${adminToken}`);

  const originalDraft = sessionRes.body.data.draftTimetable;

  // Create an intentional conflict: duplicate slot on the same day & period for the section
  const tamperedDraft = JSON.parse(JSON.stringify(originalDraft));
  tamperedDraft[1].day = tamperedDraft[0].day;
  tamperedDraft[1].period = tamperedDraft[0].period._id || tamperedDraft[0].period;

  const valRes = await request(app)
    .post('/api/v1/admin/timetable-generator/validate-draft')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sessionId: activeSessionId,
      sectionId: sectionMCA1._id.toString(),
      draftEntries: tamperedDraft
    });

  assert.equal(valRes.status, 200);
  assert.equal(valRes.body.data.hasConflicts, true);
  assert.ok(valRes.body.data.conflicts.length > 0);
  assert.ok(valRes.body.data.conflicts.some((c) => c.type === 'SECTION_DOUBLE_BOOKED'));
});

test('STAGE 2 — 3. Save Draft: Updates draft without advancing queue', async () => {
  const sessionRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/session/${activeSessionId}`)
    .set('Authorization', `Bearer ${adminToken}`);

  const draft = sessionRes.body.data.draftTimetable;

  const saveRes = await request(app)
    .post('/api/v1/admin/timetable-generator/save-draft')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sessionId: activeSessionId,
      sectionId: sectionMCA1._id.toString(),
      draftEntries: draft
    });

  assert.equal(saveRes.status, 200);
  assert.equal(saveRes.body.success, true);
  assert.equal(saveRes.body.data.currentSectionIndex, 0, 'Save Draft must remain on current class');
  assert.ok(['DRAFT_GENERATED', 'SAVED'].includes(saveRes.body.data.sectionsQueue[0].status));
});

test('STAGE 2 — 4. Save & Continue: Rejects incomplete required sessions', async () => {
  const sessionRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/session/${activeSessionId}`)
    .set('Authorization', `Bearer ${adminToken}`);

  // Intentionally delete one session so it becomes incomplete
  const incompleteDraft = sessionRes.body.data.draftTimetable.slice(1);

  const failRes = await request(app)
    .post('/api/v1/admin/timetable-generator/save-and-continue')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sessionId: activeSessionId,
      sectionId: sectionMCA1._id.toString(),
      draftEntries: incompleteDraft
    });

  assert.equal(failRes.status, 400);
  assert.equal(failRes.body.success, false);
  assert.ok(failRes.body.message.includes('Not all required course sessions are allocated'));

  // Ensure queue did NOT advance
  const verifyRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/session/${activeSessionId}`)
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(verifyRes.body.data.currentSectionIndex, 0);
});

test('STAGE 2 — 5. Save & Continue: Validates Class 1, saves to savedTimetables, reserves faculty/room, and auto-generates Class 2', async () => {
  const sessionRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/session/${activeSessionId}`)
    .set('Authorization', `Bearer ${adminToken}`);

  // Re-generate fresh clean draft for Class 1 to ensure 100% validity
  const regenRes = await request(app)
    .post('/api/v1/admin/timetable-generator/generate-draft')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sessionId: activeSessionId,
      sectionId: sectionMCA1._id.toString()
    });

  assert.equal(regenRes.status, 200);
  const cleanDraft = regenRes.body.data.session.draftTimetable;

  // Execute Save & Continue
  const advanceRes = await request(app)
    .post('/api/v1/admin/timetable-generator/save-and-continue')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sessionId: activeSessionId,
      sectionId: sectionMCA1._id.toString(),
      draftEntries: cleanDraft
    });

  assert.equal(advanceRes.status, 200);
  assert.equal(advanceRes.body.success, true);
  assert.equal(advanceRes.body.data.isLastClass, false);
  assert.equal(advanceRes.body.data.nextSectionIndex, 1);

  const session = advanceRes.body.data.session;

  // Class 1 is now marked SAVED in queue
  assert.equal(session.sectionsQueue[0].status, 'SAVED');
  // Saved timetables now contains Class 1
  assert.equal(session.savedTimetables.length, 1);
  assert.equal(session.savedTimetables[0].section._id.toString(), sectionMCA1._id.toString());

  // Current section index advanced to 1 (Class 2: Section Beta)
  assert.equal(session.currentSectionIndex, 1);
  assert.equal(session.sectionsQueue[1].status, 'DRAFT_GENERATED');

  // Class 2 draft has been automatically generated using remaining slots!
  // Section Beta requirements: MCA-CS401 (4 sessions) + MCA-CS301 (3 sessions) = 7 theory sessions
  assert.equal(session.draftTimetable.length, 7);
});

test('STAGE 2 — 6. Constraint Verification: Class 2 allocations never collide with Class 1 saved faculty or room slots', async () => {
  const sessionRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/session/${activeSessionId}`)
    .set('Authorization', `Bearer ${adminToken}`);

  const session = sessionRes.body.data;
  const savedClass1Entries = session.savedTimetables[0].entries;
  const draftClass2Entries = session.draftTimetable;

  // Build lookup of Class 1 saved faculty and room busy slots
  const savedFacultySlots = new Set();
  const savedRoomSlots = new Set();

  for (const e of savedClass1Entries) {
    const fId = (e.faculty._id || e.faculty).toString();
    const rId = (e.roomId._id || e.roomId).toString();
    const pId = (e.period._id || e.period).toString();
    savedFacultySlots.add(`${e.day}|${pId}|${fId}`);
    savedRoomSlots.add(`${e.day}|${pId}|${rId}`);
  }

  // Verify that NONE of Class 2's allocations occupy the same day + period + faculty or room!
  for (const e of draftClass2Entries) {
    const fId = (e.faculty._id || e.faculty).toString();
    const rId = (e.roomId._id || e.roomId).toString();
    const pId = (e.period._id || e.period).toString();

    const facCollision = savedFacultySlots.has(`${e.day}|${pId}|${fId}`);
    const roomCollision = savedRoomSlots.has(`${e.day}|${pId}|${rId}`);

    assert.equal(
      facCollision,
      false,
      `Class 2 assigned faculty ${fId} at ${e.day} period ${pId} which collides with Class 1's saved allocation!`
    );
    assert.equal(
      roomCollision,
      false,
      `Class 2 assigned room ${rId} at ${e.day} period ${pId} which collides with Class 1's saved allocation!`
    );
  }
});

test('STAGE 2 — 7. Save & Finish Review: Final class transitions session to READY_FOR_FINAL_REVIEW', async () => {
  const sessionRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/session/${activeSessionId}`)
    .set('Authorization', `Bearer ${adminToken}`);

  const class2Draft = sessionRes.body.data.draftTimetable;

  // Execute Save & Continue on Class 2 (the final class in the queue)
  const finishRes = await request(app)
    .post('/api/v1/admin/timetable-generator/save-and-continue')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sessionId: activeSessionId,
      sectionId: sectionMCA2._id.toString(),
      draftEntries: class2Draft
    });

  assert.equal(finishRes.status, 200);
  assert.equal(finishRes.body.success, true);
  assert.equal(finishRes.body.data.isLastClass, true);

  const session = finishRes.body.data.session;
  assert.equal(session.status, 'READY_FOR_FINAL_REVIEW');
  assert.equal(session.sectionsQueue[0].status, 'SAVED');
  assert.equal(session.sectionsQueue[1].status, 'SAVED');
  assert.equal(session.savedTimetables.length, 2);
});

test('STAGE 2 — 8. Safe Recovery: Active session retrieval returns saved state across interruptions', async () => {
  const activeRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/active-session?semesterId=${testSemester._id}`)
    .set('Authorization', `Bearer ${deanToken}`);

  assert.equal(activeRes.status, 200);
  assert.equal(activeRes.body.success, true);
  assert.ok(activeRes.body.data);
  assert.equal(activeRes.body.data._id.toString(), activeSessionId.toString());
  assert.equal(activeRes.body.data.status, 'READY_FOR_FINAL_REVIEW');
  assert.equal(activeRes.body.data.savedTimetables.length, 2);
});

test('STAGE 2 — 9. Consolidated Review: Retrieve all saved timetables for the session', async () => {
  const reviewRes = await request(app)
    .get(`/api/v1/dean/timetable-generator/session/${activeSessionId}/saved-timetables`)
    .set('Authorization', `Bearer ${deanToken}`);

  assert.equal(reviewRes.status, 200);
  assert.equal(reviewRes.body.success, true);
  assert.equal(reviewRes.body.data.totalClassesCount, 2);
  assert.equal(reviewRes.body.data.savedClassesCount, 2);
  assert.equal(reviewRes.body.data.savedTimetables.length, 2);
});
