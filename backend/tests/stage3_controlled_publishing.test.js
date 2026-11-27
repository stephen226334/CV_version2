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
const TimetableEntry = require('../src/models/TimetableEntry');
const TimetableGenerationSession = require('../src/models/TimetableGenerationSession');

let adminToken = '';
let deanToken = '';
let facultyToken = '';

let testSemester = null;
let unrelatedSemester = null;

let sectionMCA1 = null;
let sectionMCA2 = null;
let unrelatedSection = null;

let theorySub3Cr = null;
let theorySub4Cr = null;
let labSub4Cr = null;
let unrelatedSub = null;

let facultyDrAlan = null;
let facultyProfGrace = null;
let facultyUnrelated = null;

let classroom101 = null;
let lab201 = null;
let periods = [];

let activeSessionId = null;
let unrelatedEntryId = null;

test.before(async () => {
  if (mongoose.connection.readyState === 0) {
    await connectDB();
  }

  // Clean existing test entities
  await Promise.all([
    TimetableGenerationSession.deleteMany({}),
    TimetableEntry.deleteMany({}),
    FacultyAssignment.deleteMany({}),
    Admin.deleteMany({ email: { $in: ['stage3_admin@campussynq.test', 'stage3_dean@campussynq.test'] } }),
    Faculty.deleteMany({ facultyId: { $in: ['PUB_FAC_ALAN', 'PUB_FAC_GRACE', 'PUB_FAC_OTHER'] } }),
    Semester.deleteMany({ name: { $in: ['Stage 3 Target Sem', 'Stage 3 Unrelated Sem'] } }),
    Subject.deleteMany({ code: { $in: ['MCA-PUB301', 'MCA-PUB401', 'MCA-PUBLAB', 'UNRELATED-101'] } }),
    ClassSection.deleteMany({ name: { $in: ['MCA-Publish-Alpha', 'MCA-Publish-Beta', 'Unrelated-Section'] } }),
    Period.deleteMany({ periodNumber: { $in: [201, 202, 203, 204, 205, 206] } }),
    Classroom.deleteMany({ roomNumber: 'PUB-R101' }),
    Lab.deleteMany({ labNumber: 'PUB-L201' })
  ]);

  // 1. Create Admin, Dean, Faculty accounts & tokens
  await Admin.create({
    fullName: 'Stage 3 Admin',
    email: 'stage3_admin@campussynq.test',
    password: 'Password123!',
    role: 'ADMIN'
  });

  await Admin.create({
    fullName: 'Stage 3 Dean',
    email: 'stage3_dean@campussynq.test',
    password: 'Password123!',
    role: 'DEAN'
  });

  facultyDrAlan = await Faculty.create({
    fullName: 'Dr. Alan Turing',
    facultyId: 'PUB_FAC_ALAN',
    personalEmail: 'alan.pub@example.com',
    officialEmail: 'alan.pub@campussynq.com',
    password: 'Password123!',
    phone: '9876543201',
    designation: 'Professor',
    department: 'Computer Science',
    status: 'ACTIVE'
  });

  facultyProfGrace = await Faculty.create({
    fullName: 'Prof. Grace Hopper',
    facultyId: 'PUB_FAC_GRACE',
    personalEmail: 'grace.pub@example.com',
    officialEmail: 'grace.pub@campussynq.com',
    password: 'Password123!',
    phone: '9876543202',
    designation: 'Associate Professor',
    department: 'Computer Science',
    status: 'ACTIVE'
  });

  facultyUnrelated = await Faculty.create({
    fullName: 'Prof. Unrelated Scholar',
    facultyId: 'PUB_FAC_OTHER',
    personalEmail: 'other.pub@example.com',
    officialEmail: 'other.pub@campussynq.com',
    password: 'Password123!',
    phone: '9876543203',
    designation: 'Assistant Professor',
    department: 'Mathematics',
    status: 'ACTIVE'
  });

  const adminLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'stage3_admin@campussynq.test', password: 'Password123!' });
  adminToken = adminLogin.body.data.token;

  const deanLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'stage3_dean@campussynq.test', password: 'Password123!' });
  deanToken = deanLogin.body.data.token;

  const facLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'alan.pub@campussynq.com', password: 'Password123!' });
  facultyToken = facLogin.body.data.token;

  // 2. Create Target Semester and an Unrelated Semester (to prove unrelated data preservation!)
  testSemester = await Semester.create({
    name: 'Stage 3 Target Sem',
    academicYear: '2026-2027',
    startDate: new Date('2026-08-01'),
    endDate: new Date('2026-12-20'),
    status: 'ACTIVE'
  });

  unrelatedSemester = await Semester.create({
    name: 'Stage 3 Unrelated Sem',
    academicYear: '2026-2027',
    startDate: new Date('2026-08-01'),
    endDate: new Date('2026-12-20'),
    status: 'ACTIVE'
  });

  // 3. Sections
  sectionMCA1 = await ClassSection.create({
    name: 'MCA-Publish-Alpha',
    semester: testSemester._id,
    capacity: 60,
    status: 'ACTIVE'
  });

  sectionMCA2 = await ClassSection.create({
    name: 'MCA-Publish-Beta',
    semester: testSemester._id,
    capacity: 60,
    status: 'ACTIVE'
  });

  unrelatedSection = await ClassSection.create({
    name: 'Unrelated-Section',
    semester: unrelatedSemester._id,
    capacity: 50,
    status: 'ACTIVE'
  });

  // 4. Subjects
  theorySub3Cr = await Subject.create({
    name: 'Distributed Systems',
    code: 'MCA-PUB301',
    semester: testSemester._id,
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    status: 'ACTIVE'
  });

  theorySub4Cr = await Subject.create({
    name: 'Enterprise Cloud Architecture',
    code: 'MCA-PUB401',
    semester: testSemester._id,
    credits: 4,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    status: 'ACTIVE'
  });

  labSub4Cr = await Subject.create({
    name: 'Enterprise Cloud Lab',
    code: 'MCA-PUBLAB',
    semester: testSemester._id,
    credits: 4,
    subjectType: 'Practical',
    requiredVenueType: 'Lab',
    isContinuousLab: true,
    labDurationMinutes: 100,
    status: 'ACTIVE'
  });

  unrelatedSub = await Subject.create({
    name: 'Linear Algebra',
    code: 'UNRELATED-101',
    semester: unrelatedSemester._id,
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    status: 'ACTIVE'
  });

  // 5. Venues
  classroom101 = await Classroom.create({
    roomNumber: 'PUB-R101',
    capacity: 65,
    status: 'ACTIVE'
  });

  lab201 = await Lab.create({
    labNumber: 'PUB-L201',
    labName: 'Advanced Cloud Lab',
    capacity: 45,
    status: 'ACTIVE'
  });

  // 6. Periods
  const periodDefs = [
    { periodNumber: 201, startTime: '09:00', endTime: '09:50' },
    { periodNumber: 202, startTime: '10:00', endTime: '10:50' },
    { periodNumber: 203, startTime: '11:00', endTime: '11:50' },
    { periodNumber: 204, startTime: '12:00', endTime: '12:50' },
    { periodNumber: 205, startTime: '14:00', endTime: '14:50' },
    { periodNumber: 206, startTime: '15:00', endTime: '15:50' }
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

  // 7. Seed Unrelated Active TimetableEntry to verify it remains 100% untouched!
  const unrelatedEntry = await TimetableEntry.create({
    day: 'Monday',
    period: periods[0]._id,
    semester: unrelatedSemester._id,
    section: unrelatedSection._id,
    subject: unrelatedSub._id,
    faculty: facultyUnrelated._id,
    roomType: 'Classroom',
    roomId: classroom101._id,
    roomDetails: { roomNumber: 'PUB-R101', name: 'Classroom PUB-R101', capacity: 65 },
    status: 'ACTIVE'
  });
  unrelatedEntryId = unrelatedEntry._id;

  // 8. Faculty Assignments for target sections
  await FacultyAssignment.create({
    semester: testSemester._id,
    section: sectionMCA1._id,
    subject: theorySub3Cr._id,
    faculty: facultyDrAlan._id,
    credits: 3,
    subjectType: 'Theory',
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
    weeklySessions: 4,
    status: 'ACTIVE'
  });

  await FacultyAssignment.create({
    semester: testSemester._id,
    section: sectionMCA2._id,
    subject: theorySub4Cr._id,
    faculty: facultyDrAlan._id,
    credits: 4,
    subjectType: 'Theory',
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
    weeklySessions: 3,
    status: 'ACTIVE'
  });
});

test.after(async () => {
  await Promise.all([
    TimetableGenerationSession.deleteMany({}),
    TimetableEntry.deleteMany({}),
    FacultyAssignment.deleteMany({}),
    Admin.deleteMany({ email: { $in: ['stage3_admin@campussynq.test', 'stage3_dean@campussynq.test'] } }),
    Faculty.deleteMany({ facultyId: { $in: ['PUB_FAC_ALAN', 'PUB_FAC_GRACE', 'PUB_FAC_OTHER'] } }),
    Semester.deleteMany({ name: { $in: ['Stage 3 Target Sem', 'Stage 3 Unrelated Sem'] } }),
    Subject.deleteMany({ code: { $in: ['MCA-PUB301', 'MCA-PUB401', 'MCA-PUBLAB', 'UNRELATED-101'] } }),
    ClassSection.deleteMany({ name: { $in: ['MCA-Publish-Alpha', 'MCA-Publish-Beta', 'Unrelated-Section'] } }),
    Period.deleteMany({ periodNumber: { $in: [201, 202, 203, 204, 205, 206] } }),
    Classroom.deleteMany({ roomNumber: 'PUB-R101' }),
    Lab.deleteMany({ labNumber: 'PUB-L201' })
  ]);
  if (mongoose.connection.readyState === 1) {
    await mongoose.disconnect();
  }
});

test('STAGE 3 — 1. Session Setup: Generate Class 1 and Class 2 sequentially through Save & Continue', async () => {
  // Start session
  const startRes = await request(app)
    .post('/api/v1/admin/timetable-generator/session')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      academicYear: '2026-2027',
      semesterId: testSemester._id.toString(),
      orderedSectionIds: [sectionMCA1._id.toString(), sectionMCA2._id.toString()],
      forceNew: true
    });

  assert.equal(startRes.status, 201);
  activeSessionId = startRes.body.data.session._id;

  // Save & Continue Class 1
  const draft1 = startRes.body.data.session.draftTimetable;
  const advanceRes = await request(app)
    .post('/api/v1/admin/timetable-generator/save-and-continue')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sessionId: activeSessionId,
      sectionId: sectionMCA1._id.toString(),
      draftEntries: draft1
    });

  assert.equal(advanceRes.status, 200);
  assert.equal(advanceRes.body.data.isLastClass, false);

  // Save & Continue Class 2 (Final Class)
  const draft2 = advanceRes.body.data.session.draftTimetable;
  const finishRes = await request(app)
    .post('/api/v1/admin/timetable-generator/save-and-continue')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sessionId: activeSessionId,
      sectionId: sectionMCA2._id.toString(),
      draftEntries: draft2
    });

  assert.equal(finishRes.status, 200);
  assert.equal(finishRes.body.data.isLastClass, true);
  assert.equal(finishRes.body.data.session.status, 'READY_FOR_FINAL_REVIEW');
  assert.equal(finishRes.body.data.session.savedTimetables.length, 2);
});

test('STAGE 3 — 2. Scope Validation: Full session scope passes pre-publish audit', async () => {
  const auditRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/session/${activeSessionId}/validate-scope`)
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(auditRes.status, 200);
  assert.equal(auditRes.body.success, true);
  assert.equal(auditRes.body.data.canPublish, true);
  assert.equal(auditRes.body.data.totalSectionsCount, 2);
  assert.equal(auditRes.body.data.savedSectionsCount, 2);
  assert.equal(auditRes.body.data.hasConflicts, false);
});

test('STAGE 3 — 3. Re-open Section: Allows explicit review & modification of earlier saved class', async () => {
  const reopenRes = await request(app)
    .post(`/api/v1/admin/timetable-generator/session/${activeSessionId}/reopen-section`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ sectionId: sectionMCA1._id.toString() });

  assert.equal(reopenRes.status, 200);
  assert.equal(reopenRes.body.success, true);
  assert.equal(reopenRes.body.data.currentSectionIndex, 0);
  assert.equal(reopenRes.body.data.status, 'IN_PROGRESS');

  // Re-save Class 1 cleanly
  const saveRes = await request(app)
    .post('/api/v1/admin/timetable-generator/save-and-continue')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sessionId: activeSessionId,
      sectionId: sectionMCA1._id.toString(),
      draftEntries: reopenRes.body.data.draftTimetable
    });

  assert.equal(saveRes.status, 200);

  // Save Section 2 (last class) to complete the review cycle
  const draft2 = saveRes.body.data.session.draftTimetable;
  const finishRes = await request(app)
    .post('/api/v1/admin/timetable-generator/save-and-continue')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sessionId: activeSessionId,
      sectionId: sectionMCA2._id.toString(),
      draftEntries: draft2
    });

  assert.equal(finishRes.status, 200);
  assert.equal(finishRes.body.data.isLastClass, true);
  assert.equal(finishRes.body.data.session.status, 'READY_FOR_FINAL_REVIEW');
});

test('STAGE 3 — 4. Authorization: Faculty cannot publish timetables (HTTP 403)', async () => {
  const pubRes = await request(app)
    .post(`/api/v1/admin/timetable-generator/session/${activeSessionId}/publish`)
    .set('Authorization', `Bearer ${facultyToken}`);

  assert.equal(pubRes.status, 403);
});

test('STAGE 3 — 5. Controlled Publishing: Dean/Admin successfully publishes all reviewed timetables', async () => {
  const pubRes = await request(app)
    .post(`/api/v1/dean/timetable-generator/session/${activeSessionId}/publish`)
    .set('Authorization', `Bearer ${deanToken}`);

  assert.equal(pubRes.status, 200);
  assert.equal(pubRes.body.success, true);
  assert.equal(pubRes.body.data.status, 'PUBLISHED');
  assert.equal(pubRes.body.data.totalSectionsPublished, 2);
  assert.ok(pubRes.body.data.totalEntriesPublished > 0);
  assert.ok(pubRes.body.data.publishedAt);

  // Verify records in live TimetableEntry collection
  const liveTargetEntries = await TimetableEntry.find({
    semester: testSemester._id,
    status: 'ACTIVE'
  });

  // Section 1: 7 periods (3 theory + 4 lab) + Section 2: 7 periods = 14 periods
  assert.equal(liveTargetEntries.length, 14);
});

test('STAGE 3 — 6. Data Integrity: Unrelated semester and section records remain 100% intact', async () => {
  const checkUnrelated = await TimetableEntry.findById(unrelatedEntryId);
  assert.ok(checkUnrelated, 'Unrelated timetable entry must not be deleted or modified');
  assert.equal(checkUnrelated.status, 'ACTIVE');
  assert.equal(checkUnrelated.section.toString(), unrelatedSection._id.toString());
  assert.equal(checkUnrelated.semester.toString(), unrelatedSemester._id.toString());
});

test('STAGE 3 — 7. Idempotency: Duplicate publishing is safe and does not create duplicate entries', async () => {
  const pubRes2 = await request(app)
    .post(`/api/v1/admin/timetable-generator/session/${activeSessionId}/publish`)
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(pubRes2.status, 200);
  assert.equal(pubRes2.body.success, true);
  assert.equal(pubRes2.body.data.status, 'PUBLISHED');

  // Verify count in DB did NOT double
  const liveTargetEntries = await TimetableEntry.find({
    semester: testSemester._id,
    status: 'ACTIVE'
  });
  assert.equal(liveTargetEntries.length, 14, 'Target entries count must remain exactly 14');
});

test('STAGE 3 — 8. Live Dashboard & Timetable Verification: Endpoints return newly published schedules', async () => {
  // Query timetable for Section Alpha
  const secRes = await request(app)
    .get(`/api/v1/admin/timetable?semester=${testSemester._id}&section=${sectionMCA1._id}`)
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(secRes.status, 200);
  assert.equal(secRes.body.data.length, 7);

  // Query timetable for Section Beta
  const sec2Res = await request(app)
    .get(`/api/v1/admin/timetable?semester=${testSemester._id}&section=${sectionMCA2._id}`)
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(sec2Res.status, 200);
  assert.equal(sec2Res.body.data.length, 7);

  // Query faculty weekly timetable for Dr. Alan Turing
  const facScheduleRes = await request(app)
    .get(`/api/v1/admin/faculty/${facultyDrAlan._id}/timetable`)
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(facScheduleRes.status, 200);
  // Dr. Alan teaches 3 sessions in Section Alpha + 4 sessions in Section Beta = 7 sessions
  assert.equal(facScheduleRes.body.data.timetable.length, 7);
});
