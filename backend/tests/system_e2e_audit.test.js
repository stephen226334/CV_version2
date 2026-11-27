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
let sectionMCA1 = null;
let sectionMCA2 = null;

let subjectTheory3 = null;
let subjectTheory4 = null;
let subjectLab4 = null;

let facultyProf1 = null;
let facultyProf2 = null;

let room101 = null;
let lab201 = null;
let testPeriods = [];
let activeSessionId = null;

test.before(async () => {
  if (mongoose.connection.readyState === 0) {
    await connectDB();
  }

  // Clean existing audit entities safely
  await Promise.all([
    TimetableGenerationSession.deleteMany({ academicYear: '2029-2030' }),
    FacultyAssignment.deleteMany({ academicYear: '2029-2030' }),
    Admin.deleteMany({ email: { $in: ['e2e_admin@campussynq.test', 'e2e_dean@campussynq.test'] } }),
    Faculty.deleteMany({ facultyId: { $in: ['AUDIT_FAC_01', 'AUDIT_FAC_02'] } }),
    Semester.deleteMany({ academicYear: '2029-2030' }),
    Subject.deleteMany({ code: { $in: ['AUD-CS301', 'AUD-CS401', 'AUD-LB401'] } }),
    ClassSection.deleteMany({ name: { $in: ['AUDIT-MCA-A', 'AUDIT-MCA-B'] } }),
    Period.deleteMany({ periodNumber: { $in: [901, 902, 903, 904, 905, 906] } }),
    Classroom.deleteMany({ roomNumber: 'AUD-R101' }),
    Lab.deleteMany({ labNumber: 'AUD-L201' })
  ]);

  // 1. Create Admin, Dean, and Faculty Accounts
  await Admin.create({
    fullName: 'System QA Administrator',
    email: 'e2e_admin@campussynq.test',
    password: 'Password123!',
    role: 'ADMIN'
  });

  await Admin.create({
    fullName: 'Academic Dean Oversight',
    email: 'e2e_dean@campussynq.test',
    password: 'Password123!',
    role: 'DEAN'
  });

  facultyProf1 = await Faculty.create({
    fullName: 'Dr. John von Neumann',
    facultyId: 'AUDIT_FAC_01',
    personalEmail: 'neumann.audit@example.com',
    officialEmail: 'neumann.audit@campussynq.com',
    password: 'Password123!',
    phone: '9876543111',
    designation: 'Professor',
    department: 'Computer Applications',
    status: 'ACTIVE'
  });

  facultyProf2 = await Faculty.create({
    fullName: 'Dr. Claude Shannon',
    facultyId: 'AUDIT_FAC_02',
    personalEmail: 'shannon.audit@example.com',
    officialEmail: 'shannon.audit@campussynq.com',
    password: 'Password123!',
    phone: '9876543112',
    designation: 'Associate Professor',
    department: 'Computer Applications',
    status: 'ACTIVE'
  });

  // Login and retrieve JWT Tokens
  const adminRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'e2e_admin@campussynq.test', password: 'Password123!' });
  adminToken = adminRes.body.data.token;

  const deanRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'e2e_dean@campussynq.test', password: 'Password123!' });
  deanToken = deanRes.body.data.token;

  const facultyRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'neumann.audit@campussynq.com', password: 'Password123!' });
  facultyToken = facultyRes.body.data.token;

  // 2. Create Master Data: Semester, Sections, Subjects, Venues, Periods
  testSemester = await Semester.create({
    name: 'E2E Full Audit Semester',
    academicYear: '2029-2030',
    semesterNumber: 1,
    startDate: new Date('2029-08-01'),
    endDate: new Date('2029-12-20'),
    status: 'ACTIVE'
  });

  sectionMCA1 = await ClassSection.create({
    name: 'AUDIT-MCA-A',
    semester: testSemester._id,
    capacity: 60,
    status: 'ACTIVE'
  });

  sectionMCA2 = await ClassSection.create({
    name: 'AUDIT-MCA-B',
    semester: testSemester._id,
    capacity: 60,
    status: 'ACTIVE'
  });

  // Theory 3 credits: 3 sessions/wk (50 min each)
  subjectTheory3 = await Subject.create({
    name: 'Data Structures and Algorithms',
    code: 'AUD-CS301',
    semester: testSemester._id,
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    status: 'ACTIVE'
  });

  // Theory 4 credits: 4 sessions/wk (50 min each)
  subjectTheory4 = await Subject.create({
    name: 'Operating System Internals',
    code: 'AUD-CS401',
    semester: testSemester._id,
    credits: 4,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    status: 'ACTIVE'
  });

  // Practical 4 credits: 4 lab sessions/wk (100 continuous min = 2 periods each)
  subjectLab4 = await Subject.create({
    name: 'Full-Stack Web & Cloud Laboratory',
    code: 'AUD-LB401',
    semester: testSemester._id,
    credits: 4,
    subjectType: 'Practical',
    requiredVenueType: 'Lab',
    status: 'ACTIVE'
  });

  room101 = await Classroom.create({
    roomNumber: 'AUD-R101',
    capacity: 65,
    status: 'ACTIVE'
  });

  lab201 = await Lab.create({
    labNumber: 'AUD-L201',
    labName: 'Cloud & Network Systems Lab',
    capacity: 45,
    status: 'ACTIVE'
  });

  testPeriods = await Period.create([
    {
      periodNumber: 901,
      name: 'Audit Period 1',
      startTime: '09:00',
      endTime: '09:50',
      durationMinutes: 50,
      order: 1,
      status: 'ACTIVE'
    },
    {
      periodNumber: 902,
      name: 'Audit Period 2',
      startTime: '09:50',
      endTime: '10:40',
      durationMinutes: 50,
      order: 2,
      status: 'ACTIVE'
    },
    {
      periodNumber: 903,
      name: 'Audit Period 3',
      startTime: '10:45',
      endTime: '11:35',
      durationMinutes: 50,
      order: 3,
      status: 'ACTIVE'
    },
    {
      periodNumber: 904,
      name: 'Audit Period 4',
      startTime: '11:35',
      endTime: '12:25',
      durationMinutes: 50,
      order: 4,
      status: 'ACTIVE'
    },
    {
      periodNumber: 905,
      name: 'Audit Period 5',
      startTime: '14:00',
      endTime: '14:50',
      durationMinutes: 50,
      order: 5,
      status: 'ACTIVE'
    },
    {
      periodNumber: 906,
      name: 'Audit Period 6',
      startTime: '14:50',
      endTime: '15:40',
      durationMinutes: 50,
      order: 6,
      status: 'ACTIVE'
    }
  ]);
});

test.after(async () => {
  await Promise.all([
    TimetableGenerationSession.deleteMany({ academicYear: '2029-2030' }),
    FacultyAssignment.deleteMany({ academicYear: '2029-2030' }),
    Admin.deleteMany({ email: { $in: ['e2e_admin@campussynq.test', 'e2e_dean@campussynq.test'] } }),
    Faculty.deleteMany({ facultyId: { $in: ['AUDIT_FAC_01', 'AUDIT_FAC_02'] } }),
    Semester.deleteMany({ academicYear: '2029-2030' }),
    Subject.deleteMany({ code: { $in: ['AUD-CS301', 'AUD-CS401', 'AUD-LB401'] } }),
    ClassSection.deleteMany({ name: { $in: ['AUDIT-MCA-A', 'AUDIT-MCA-B'] } }),
    Period.deleteMany({ periodNumber: { $in: [901, 902, 903, 904, 905, 906] } }),
    Classroom.deleteMany({ roomNumber: 'AUD-R101' }),
    Lab.deleteMany({ labNumber: 'AUD-L201' })
  ]);
  await mongoose.disconnect();
});

// ==========================================
// A. PROJECT HEALTH & SECURITY
// ==========================================
test('QA AUDIT — A.1 Health Check API: GET /api/v1/health returns online status and connected DB', async () => {
  const res = await request(app).get('/api/v1/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'online');
  assert.equal(res.body.product, 'Campus Synq');
  assert.equal(res.body.database.status, 'connected');
  assert.ok(res.body.timestamp);
});

test('QA AUDIT — A.2 Security Headers: x-powered-by hidden and security headers present', async () => {
  const res = await request(app).get('/api/v1/health');
  assert.equal(res.headers['x-powered-by'], undefined, 'x-powered-by header must be hidden');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-frame-options'], 'DENY');
});

// ==========================================
// B. AUTHENTICATION & ROLE-BASED ACCESS CONTROL
// ==========================================
test('QA AUDIT — B.1 Auth & RBAC: Valid login tokens issued with correct roles', async () => {
  assert.ok(adminToken, 'Admin token should be non-empty');
  assert.ok(deanToken, 'Dean token should be non-empty');
  assert.ok(facultyToken, 'Faculty token should be non-empty');
});

test('QA AUDIT — B.2 Auth Rejection: Invalid credentials return 401 Unauthorized', async () => {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'e2e_admin@campussynq.test', password: 'WrongPassword999!' });
  assert.equal(res.status, 401);
  assert.equal(res.body.success, false);
});

test('QA AUDIT — B.3 Protected Route Rejection: Missing token returns 401', async () => {
  const res = await request(app).get('/api/v1/admin/classrooms');
  assert.equal(res.status, 401);
});

test('QA AUDIT — B.4 RBAC Enforcement: Faculty user cannot access Admin management endpoints (403 Forbidden)', async () => {
  const res = await request(app)
    .get('/api/v1/admin/classrooms')
    .set('Authorization', `Bearer ${facultyToken}`);
  assert.equal(res.status, 403);
  assert.equal(res.body.success, false);
});

test('QA AUDIT — B.5 RBAC Enforcement: Faculty user cannot initiate timetable generation (403 Forbidden)', async () => {
  const res = await request(app)
    .post('/api/v1/admin/timetable-generator/session')
    .set('Authorization', `Bearer ${facultyToken}`)
    .send({ semesterId: testSemester._id });
  assert.equal(res.status, 403);
});

// ==========================================
// C. ACADEMIC MASTER DATA & REFERENTIAL INTEGRITY
// ==========================================
test('QA AUDIT — C.1 Master Data Verification: Configured entities exist and are queryable', async () => {
  const res = await request(app)
    .get('/api/v1/admin/semesters')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.data));
  const found = res.body.data.some((s) => s.academicYear === '2029-2030');
  assert.equal(found, true);
});

test('QA AUDIT — C.2 Referential Integrity: Deleting a Semester referenced by ClassSections is blocked (400)', async () => {
  const res = await request(app)
    .delete(`/api/v1/admin/semesters/${testSemester._id}`)
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(res.status, 400);
  assert.ok(res.body.message.includes('reference') || res.body.message.includes('section') || res.body.message.includes('associated'));
});

// ==========================================
// D. FACULTY ASSIGNMENTS & CAPACITY CALCULATION
// ==========================================
test('QA AUDIT — D.1 Faculty Assignments: Configure 3cr Theory, 4cr Theory, and 4cr Lab', async () => {
  // Section A Assignments:
  // 1. Dr. John von Neumann -> Data Structures (Theory 3cr -> 3 sessions)
  // 2. Dr. Claude Shannon -> Operating Systems (Theory 4cr -> 4 sessions)
  // 3. Dr. John von Neumann -> Cloud Lab (Practical 4cr -> 4 lab sessions of 100m, 8 periods)
  const assign1 = await FacultyAssignment.create({
    faculty: facultyProf1._id,
    subject: subjectTheory3._id,
    semester: testSemester._id,
    section: sectionMCA1._id,
    academicYear: '2029-2030',
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    weeklySessions: 3,
    sessionDurationMinutes: 50,
    periodsPerSession: 1,
    status: 'ACTIVE'
  });

  const assign2 = await FacultyAssignment.create({
    faculty: facultyProf2._id,
    subject: subjectTheory4._id,
    semester: testSemester._id,
    section: sectionMCA1._id,
    academicYear: '2029-2030',
    credits: 4,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    weeklySessions: 4,
    sessionDurationMinutes: 50,
    periodsPerSession: 1,
    status: 'ACTIVE'
  });

  const assign3 = await FacultyAssignment.create({
    faculty: facultyProf1._id,
    subject: subjectLab4._id,
    semester: testSemester._id,
    section: sectionMCA1._id,
    academicYear: '2029-2030',
    credits: 4,
    subjectType: 'Practical',
    requiredVenueType: 'Lab',
    weeklySessions: 4,
    sessionDurationMinutes: 100,
    periodsPerSession: 2,
    status: 'ACTIVE'
  });

  // Section B Assignment:
  // Dr. Claude Shannon -> Data Structures (Theory 3cr -> 3 sessions)
  const assign4 = await FacultyAssignment.create({
    faculty: facultyProf2._id,
    subject: subjectTheory3._id,
    semester: testSemester._id,
    section: sectionMCA2._id,
    academicYear: '2029-2030',
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    weeklySessions: 3,
    sessionDurationMinutes: 50,
    periodsPerSession: 1,
    status: 'ACTIVE'
  });

  assert.ok(assign1._id);
  assert.ok(assign2._id);
  assert.ok(assign3._id);
  assert.ok(assign4._id);
});

test('QA AUDIT — D.2 Dynamic Requirements API: POST /api/v1/admin/faculty-assignments/calculate-requirements', async () => {
  // Test practical 4 credits
  const labCalc = await request(app)
    .post('/api/v1/admin/faculty-assignments/calculate-requirements')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ credits: 4, subjectType: 'Practical' });

  assert.equal(labCalc.status, 200);
  assert.equal(labCalc.body.data.requirements.weeklySessions, 2);
  assert.equal(labCalc.body.data.requirements.sessionDurationMinutes, 100);
  assert.equal(labCalc.body.data.requirements.periodsPerSession, 2);
  assert.equal(labCalc.body.data.requirements.totalWeeklyPeriods, 4);
  assert.equal(labCalc.body.data.requirements.requiredVenueType, 'Lab');

  // Test theory 3 credits
  const theoryCalc = await request(app)
    .post('/api/v1/admin/faculty-assignments/calculate-requirements')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ credits: 3, subjectType: 'Theory' });

  assert.equal(theoryCalc.status, 200);
  assert.equal(theoryCalc.body.data.requirements.weeklySessions, 3);
  assert.equal(theoryCalc.body.data.requirements.sessionDurationMinutes, 50);
  assert.equal(theoryCalc.body.data.requirements.periodsPerSession, 1);
  assert.equal(theoryCalc.body.data.requirements.totalWeeklyPeriods, 3);
  assert.equal(theoryCalc.body.data.requirements.requiredVenueType, 'Classroom');
});

// ==========================================
// E. AUTOMATIC TIMETABLE GENERATION WORKFLOW
// ==========================================
test('QA AUDIT — E.1 Start Generation Session: Initializes queue and generates Class 1 draft', async () => {
  const res = await request(app)
    .post('/api/v1/admin/timetable-generator/session')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      academicYear: '2029-2030',
      semesterId: testSemester._id,
      orderedSectionIds: [sectionMCA1._id, sectionMCA2._id],
      forceNew: true
    });

  assert.equal(res.status, 201);
  assert.equal(res.body.success, true);
  const session = res.body.data.session;
  activeSessionId = session._id;

  assert.equal(session.sectionsQueue.length, 2);
  assert.equal(session.currentSectionIndex, 0);
  assert.equal(session.sectionsQueue[0].status, 'DRAFT_GENERATED');
  assert.ok(session.draftTimetable.length > 0, 'Class 1 draft must contain allocated periods');

  // Verify total allocated periods for Class 1:
  // Theory 3cr (3) + Theory 4cr (4) + Practical 4cr (4 periods = 2 lab sessions * 2 periods) = 11 periods total
  assert.equal(session.draftTimetable.length, 11, 'Total periods for Class 1 must be 11');
});

test('QA AUDIT — E.2 Draft Validation: Rejects invalid modifications and detects collisions', async () => {
  const sessionRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/session/${activeSessionId}`)
    .set('Authorization', `Bearer ${adminToken}`);

  const draft = sessionRes.body.data.draftTimetable;

  // Create an artificial conflict: duplicate period on same day for Section A
  const corruptedDraft = [...draft];
  corruptedDraft[1] = {
    ...corruptedDraft[1],
    day: corruptedDraft[0].day,
    period: corruptedDraft[0].period._id || corruptedDraft[0].period
  };

  const valRes = await request(app)
    .post('/api/v1/admin/timetable-generator/validate-draft')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sessionId: activeSessionId,
      sectionId: sectionMCA1._id,
      draftEntries: corruptedDraft
    });

  assert.equal(valRes.status, 200);
  assert.equal(valRes.body.data.hasConflicts, true, 'Corrupted draft must be flagged with conflicts');
  assert.equal(valRes.body.data.isValid, false);
});

test('QA AUDIT — E.3 Save & Continue: Validates Class 1, commits to savedTimetables, reserves slots, auto-generates Class 2', async () => {
  const sessionRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/session/${activeSessionId}`)
    .set('Authorization', `Bearer ${adminToken}`);

  const validDraft = sessionRes.body.data.draftTimetable;

  const saveRes = await request(app)
    .post('/api/v1/admin/timetable-generator/save-and-continue')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sessionId: activeSessionId,
      sectionId: sectionMCA1._id,
      draftEntries: validDraft
    });

  assert.equal(saveRes.status, 200);
  assert.equal(saveRes.body.success, true);
  assert.equal(saveRes.body.data.isLastClass, false);
  assert.equal(saveRes.body.data.nextSectionIndex, 1);

  // Verify Class 1 is in savedTimetables
  const session = saveRes.body.data.session;
  assert.equal(session.savedTimetables.length, 1);
  assert.equal(session.sectionsQueue[0].status, 'SAVED');

  // Verify Class 2 draft was automatically generated
  assert.equal(session.sectionsQueue[1].status, 'DRAFT_GENERATED');
  assert.ok(session.draftTimetable.length > 0);

  // Section B only has Theory 3cr -> exactly 3 periods
  assert.equal(session.draftTimetable.length, 3);
});

test('QA AUDIT — E.4 Slot Reservation & Non-Collision: Class 2 allocations never double-book Class 1 faculty or rooms', async () => {
  const sessionRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/session/${activeSessionId}`)
    .set('Authorization', `Bearer ${adminToken}`);

  const session = sessionRes.body.data;
  const class1Entries = session.savedTimetables[0].entries;
  const class2Entries = session.draftTimetable;

  // Build occupancy set for Class 1
  const class1FacultyOccupancy = new Set();
  const class1RoomOccupancy = new Set();

  for (const e of class1Entries) {
    const fId = (e.faculty?._id || e.faculty).toString();
    const rId = (e.roomId?._id || e.roomId).toString();
    const pId = (e.period?._id || e.period).toString();
    class1FacultyOccupancy.add(`${e.day}|${pId}|${fId}`);
    class1RoomOccupancy.add(`${e.day}|${pId}|${rId}`);
  }

  // Verify Class 2 does not collide with Class 1
  for (const e of class2Entries) {
    const fId = (e.faculty?._id || e.faculty).toString();
    const rId = (e.roomId?._id || e.roomId).toString();
    const pId = (e.period?._id || e.period).toString();

    assert.equal(
      class1FacultyOccupancy.has(`${e.day}|${pId}|${fId}`),
      false,
      `Class 2 faculty collision detected on ${e.day} period ${pId}`
    );
    assert.equal(
      class1RoomOccupancy.has(`${e.day}|${pId}|${rId}`),
      false,
      `Class 2 room collision detected on ${e.day} period ${pId}`
    );
  }
});

test('QA AUDIT — E.5 Final Class Save & Review Transition: Transitions session to READY_FOR_FINAL_REVIEW', async () => {
  const sessionRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/session/${activeSessionId}`)
    .set('Authorization', `Bearer ${adminToken}`);

  const class2Draft = sessionRes.body.data.draftTimetable;

  const saveRes = await request(app)
    .post('/api/v1/admin/timetable-generator/save-and-continue')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sessionId: activeSessionId,
      sectionId: sectionMCA2._id,
      draftEntries: class2Draft
    });

  assert.equal(saveRes.status, 200);
  assert.equal(saveRes.body.data.isLastClass, true);
  assert.equal(saveRes.body.data.session.status, 'READY_FOR_FINAL_REVIEW');
  assert.equal(saveRes.body.data.session.savedTimetables.length, 2);
});

test('QA AUDIT — E.6 Pre-Publish Scope Validation: Full session audit validates 0 cross-class conflicts', async () => {
  const auditRes = await request(app)
    .get(`/api/v1/admin/timetable-generator/session/${activeSessionId}/validate-scope`)
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(auditRes.status, 200);
  assert.equal(auditRes.body.data.canPublish, true, 'Scope must be 100% eligible for publication');
  assert.equal(auditRes.body.data.hasConflicts, false);
  assert.equal(auditRes.body.data.conflictsCount, 0);
  assert.equal(auditRes.body.data.savedSectionsCount, 2);
});

test('QA AUDIT — E.7 Controlled Atomic Publication: Dean/Admin publishes session into MongoDB TimetableEntry', async () => {
  const pubRes = await request(app)
    .post(`/api/v1/dean/timetable-generator/session/${activeSessionId}/publish`)
    .set('Authorization', `Bearer ${deanToken}`)
    .send({ remarks: 'E2E Autonomous Audit Release Sign-Off' });

  assert.equal(pubRes.status, 200);
  assert.equal(pubRes.body.success, true);
  assert.equal(pubRes.body.data.status, 'PUBLISHED');
  assert.equal(pubRes.body.data.totalSectionsPublished, 2);
  assert.equal(pubRes.body.data.totalEntriesPublished, 14); // 11 (Sec A) + 3 (Sec B)

  // Verify records in database
  const entriesSecA = await TimetableEntry.find({
    semester: testSemester._id,
    section: sectionMCA1._id,
    status: 'ACTIVE'
  });
  assert.equal(entriesSecA.length, 11, 'Section A must have exactly 11 active TimetableEntry documents');

  const entriesSecB = await TimetableEntry.find({
    semester: testSemester._id,
    section: sectionMCA2._id,
    status: 'ACTIVE'
  });
  assert.equal(entriesSecB.length, 3, 'Section B must have exactly 3 active TimetableEntry documents');
});

test('QA AUDIT — E.8 Publication Idempotency: Duplicate publish call is safe and does not double entries', async () => {
  const duplicatePub = await request(app)
    .post(`/api/v1/admin/timetable-generator/session/${activeSessionId}/publish`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({});

  assert.equal(duplicatePub.status, 200);
  assert.equal(duplicatePub.body.data.status, 'PUBLISHED');

  // Verify total count in DB didn't double
  const totalEntries = await TimetableEntry.countDocuments({
    semester: testSemester._id,
    status: 'ACTIVE'
  });
  assert.equal(totalEntries, 14, 'Total entries must remain exactly 14');
});

test('QA AUDIT — E.9 Consumer Verification: Student and Faculty schedules return published timetable', async () => {
  // Query section timetable
  const secTimetable = await request(app)
    .get(`/api/v1/admin/timetable?semester=${testSemester._id}&section=${sectionMCA1._id}`)
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(secTimetable.status, 200);
  assert.equal(secTimetable.body.data.length, 11);

  // Query faculty timetable
  const facTimetable = await request(app)
    .get(`/api/v1/admin/faculty/${facultyProf1._id}/timetable`)
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(facTimetable.status, 200);
  // Dr. John von Neumann teaches 3 theory sessions + 2 continuous lab sessions (4 periods) = 7 periods total
  assert.equal(facTimetable.body.data.timetable.length, 7);
});
