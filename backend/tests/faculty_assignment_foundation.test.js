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
const TimetableEntry = require('../src/models/TimetableEntry');
const Classroom = require('../src/models/Classroom');
const Lab = require('../src/models/Lab');
const FacultyAssignment = require('../src/models/FacultyAssignment');
const { calculateSessionRequirements, validateWorkloadCapacity } = require('../src/services/academicRulesService');

let adminToken = '';
let facultyToken = '';
let deanToken = '';

let semester1 = null;
let semester2 = null;
let sectionA = null;
let sectionB = null;
let sectionSem2 = null;

let theorySub3Cr = null;
let theorySub4Cr = null;
let labSub4Cr = null;
let otherSemSub = null;

let facultyDrAlan = null;
let facultyProfGrace = null;

test.before(async () => {
  if (mongoose.connection.readyState === 0) {
    await connectDB();
  }

  // Clean existing test entities
  await Promise.all([
    FacultyAssignment.deleteMany({}),
    Admin.deleteMany({ email: { $in: ['test_assign_admin@campussynq.test', 'dean.hamilton@campussynq.test'] } }),
    Faculty.deleteMany({ facultyId: { $in: ['TEST_FAC_ALAN', 'TEST_FAC_GRACE', 'TEST_FAC_DEAN'] } }),
    Semester.deleteMany({ name: { $in: ['Test Sem Fall 2026', 'Test Sem Spring 2027'] } }),
    Subject.deleteMany({ code: { $in: ['TEST-TH3', 'TEST-TH4', 'TEST-LAB4', 'TEST-OTHER'] } }),
    ClassSection.deleteMany({ name: { $in: ['Test Section Alpha', 'Test Section Beta', 'Test Section Sem2'] } }),
    TimetableEntry.deleteMany({ day: 'Monday', 'roomDetails.roomNumber': 'TEST-R99' })
  ]);

  // 1. Create Admin & get token
  await Admin.create({
    fullName: 'Test Assign Admin',
    email: 'test_assign_admin@campussynq.test',
    password: 'Password123!',
    role: 'ADMIN'
  });

  const adminLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'test_assign_admin@campussynq.test', password: 'Password123!' });
  adminToken = adminLogin.body.data.token;

  // 2. Create Faculty & get token
  facultyDrAlan = await Faculty.create({
    fullName: 'Dr. Alan Turing',
    facultyId: 'TEST_FAC_ALAN',
    personalEmail: 'alan.turing.test@example.com',
    officialEmail: 'alan.turing@campussynq.com',
    phone: '9876543210',
    designation: 'Professor',
    password: 'Password123!',
    role: 'FACULTY',
    status: 'ACTIVE'
  });

  facultyProfGrace = await Faculty.create({
    fullName: 'Prof. Grace Hopper',
    facultyId: 'TEST_FAC_GRACE',
    personalEmail: 'grace.hopper.test@example.com',
    officialEmail: 'grace.hopper@campussynq.com',
    phone: '9876543211',
    designation: 'Associate Professor',
    password: 'Password123!',
    role: 'FACULTY',
    status: 'ACTIVE'
  });

  await Admin.create({
    fullName: 'Dean Margaret Hamilton',
    email: 'dean.hamilton@campussynq.test',
    password: 'Password123!',
    role: 'DEAN'
  });

  const facultyLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'alan.turing@campussynq.com', password: 'Password123!' });
  facultyToken = facultyLogin.body.data.token;

  const deanLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'dean.hamilton@campussynq.test', password: 'Password123!' });
  deanToken = deanLogin.body.data.token;

  // 3. Create Semesters
  semester1 = await Semester.create({
    name: 'Test Sem Fall 2026',
    academicYear: '2026-2027',
    status: 'ACTIVE'
  });

  semester2 = await Semester.create({
    name: 'Test Sem Spring 2027',
    academicYear: '2026-2027',
    status: 'ACTIVE'
  });

  // 4. Create Sections
  sectionA = await ClassSection.create({
    name: 'Test Section Alpha',
    semester: semester1._id,
    status: 'ACTIVE'
  });

  sectionB = await ClassSection.create({
    name: 'Test Section Beta',
    semester: semester1._id,
    status: 'ACTIVE'
  });

  sectionSem2 = await ClassSection.create({
    name: 'Test Section Sem2',
    semester: semester2._id,
    status: 'ACTIVE'
  });

  // 5. Create Subjects (Theory 3cr, Theory 4cr, Lab 4cr, Sem2 sub)
  theorySub3Cr = await Subject.create({
    name: 'Test Algorithms',
    code: 'TEST-TH3',
    semester: semester1._id,
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    status: 'ACTIVE'
  });

  theorySub4Cr = await Subject.create({
    name: 'Test Operating Systems',
    code: 'TEST-TH4',
    semester: semester1._id,
    credits: 4,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    status: 'ACTIVE'
  });

  labSub4Cr = await Subject.create({
    name: 'Test Advanced OS Lab',
    code: 'TEST-LAB4',
    semester: semester1._id,
    credits: 4,
    subjectType: 'Practical',
    requiredVenueType: 'Lab',
    status: 'ACTIVE'
  });

  otherSemSub = await Subject.create({
    name: 'Test Compilers',
    code: 'TEST-OTHER',
    semester: semester2._id,
    credits: 4,
    subjectType: 'Theory',
    status: 'ACTIVE'
  });
});

test.after(async () => {
  if (mongoose.connection.readyState === 1) {
    await Promise.all([
      FacultyAssignment.deleteMany({}),
      Admin.deleteMany({ email: { $in: ['test_assign_admin@campussynq.test', 'dean.hamilton@campussynq.test'] } }),
      Faculty.deleteMany({ facultyId: { $in: ['TEST_FAC_ALAN', 'TEST_FAC_GRACE', 'TEST_FAC_DEAN'] } }),
      Semester.deleteMany({ name: { $in: ['Test Sem Fall 2026', 'Test Sem Spring 2027'] } }),
      Subject.deleteMany({ code: { $in: ['TEST-TH3', 'TEST-TH4', 'TEST-LAB4', 'TEST-OTHER'] } }),
      ClassSection.deleteMany({ name: { $in: ['Test Section Alpha', 'Test Section Beta', 'Test Section Sem2'] } })
    ]);
    await mongoose.disconnect();
  }
});

test('Campus Synq — Faculty Assignment & Academic Rules Foundation Suite', async (t) => {

  await t.test('1. Academic Rules Service: Theory 3 credits calculates 3 classes/week of 50 min (1 period)', () => {
    const rules = calculateSessionRequirements({ credits: 3, subjectType: 'Theory' });
    assert.strictEqual(rules.credits, 3);
    assert.strictEqual(rules.subjectType, 'Theory');
    assert.strictEqual(rules.weeklySessions, 3, 'Theory 3 credits must yield 3 weekly sessions');
    assert.strictEqual(rules.sessionDurationMinutes, 50, 'Theory class must occupy 50 continuous minutes');
    assert.strictEqual(rules.periodsPerSession, 1, 'Theory class must occupy 1 period');
    assert.strictEqual(rules.totalWeeklyMinutes, 150);
    assert.strictEqual(rules.totalWeeklyPeriods, 3);
    assert.strictEqual(rules.requiredVenueType, 'Classroom');
  });

  await t.test('2. Academic Rules Service: Theory 4 credits calculates 4 classes/week of 50 min (1 period)', () => {
    const rules = calculateSessionRequirements({ credits: 4, subjectType: 'Theory' });
    assert.strictEqual(rules.credits, 4);
    assert.strictEqual(rules.weeklySessions, 4, 'Theory 4 credits must yield 4 weekly sessions');
    assert.strictEqual(rules.sessionDurationMinutes, 50);
    assert.strictEqual(rules.periodsPerSession, 1);
    assert.strictEqual(rules.totalWeeklyMinutes, 200);
    assert.strictEqual(rules.totalWeeklyPeriods, 4);
    assert.strictEqual(rules.requiredVenueType, 'Classroom');
  });

  await t.test('3. Academic Rules Service: Lab 4 credits calculates exactly 2 lab classes/week, 100 continuous minutes (2 consecutive periods) each', () => {
    const rules = calculateSessionRequirements({ credits: 4, subjectType: 'Practical' });
    assert.strictEqual(rules.credits, 4);
    assert.strictEqual(rules.subjectType, 'Practical');
    assert.strictEqual(rules.isLab, true);
    assert.strictEqual(rules.weeklySessions, 2, 'Practical subjects must receive exactly 2 weekly sessions on distinct weekdays');
    assert.strictEqual(rules.sessionDurationMinutes, 100, 'Each lab session must occupy 100 continuous minutes');
    assert.strictEqual(rules.periodsPerSession, 2, 'Each lab session requires 2 consecutive periods');
    assert.strictEqual(rules.totalWeeklyMinutes, 200, 'Total lab contact time is 200 minutes');
    assert.strictEqual(rules.totalWeeklyPeriods, 4, 'Total lab period equivalents must be 4');
    assert.strictEqual(rules.requiredVenueType, 'Lab');
    assert.strictEqual(rules.canSplitAcrossPeriods, false, '100-minute lab session must never be split');
  });

  await t.test('4. Academic Rules Service: Workload capacity validation reports capacity issue when available days cannot accommodate sessions', () => {
    // 4 lab sessions required, but only 3 days available with max 1 session per day
    const check = validateWorkloadCapacity({
      weeklySessions: 4,
      periodsPerSession: 2,
      availableDaysCount: 3,
      maxSessionsPerDay: 1
    });

    assert.strictEqual(check.isFeasible, false, 'Should fail feasibility when sessions exceed day capacity');
    assert.strictEqual(check.code, 'INSUFFICIENT_WORKING_DAYS');
    assert.ok(check.message.includes('Workload capacity issue'));
    assert.ok(check.capacityDetails.deficit > 0);
  });

  let createdAssignmentId = '';

  await t.test('5. POST /api/v1/admin/faculty-assignments creates a valid Theory 3-credit assignment', async () => {
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facultyDrAlan._id,
        subject: theorySub3Cr._id,
        semester: semester1._id,
        section: sectionA._id,
        credits: 3,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        schedulingRestrictions: {
          maxSessionsPerDay: 2,
          notes: 'Prefer morning periods'
        }
      });

    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.weeklySessions, 3);
    assert.strictEqual(res.body.data.sessionDurationMinutes, 50);
    assert.strictEqual(res.body.data.periodsPerSession, 1);
    assert.strictEqual(res.body.data.requiredVenueType, 'Classroom');
    createdAssignmentId = res.body.data._id;

    // Verify Faculty record was synced
    const updatedFaculty = await Faculty.findById(facultyDrAlan._id);
    assert.ok(updatedFaculty.assignedSubjects.some((s) => s.toString() === theorySub3Cr._id.toString()));
    assert.ok(updatedFaculty.assignedSections.some((sec) => sec.toString() === sectionA._id.toString()));
  });

  await t.test('6. POST /api/v1/admin/faculty-assignments creates a 4-credit Lab assignment with 2 sessions of 100 min', async () => {
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facultyProfGrace._id,
        subject: labSub4Cr._id,
        semester: semester1._id,
        section: sectionA._id,
        credits: 4,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        schedulingRestrictions: {
          maxSessionsPerDay: 1,
          preferredDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday']
        }
      });

    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.weeklySessions, 2, 'Must create 2 weekly lab sessions');
    assert.strictEqual(res.body.data.sessionDurationMinutes, 100, 'Must occupy 100 continuous minutes');
    assert.strictEqual(res.body.data.periodsPerSession, 2, 'Must require 2 consecutive periods');
    assert.strictEqual(res.body.data.requiredVenueType, 'Lab');
  });

  await t.test('7. Validation: Duplicate assignment (exact same subject, section, semester, faculty) is rejected with 409', async () => {
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facultyDrAlan._id,
        subject: theorySub3Cr._id,
        semester: semester1._id,
        section: sectionA._id
      });

    assert.strictEqual(res.status, 409);
    assert.strictEqual(res.body.success, false);
    assert.ok(res.body.message.includes('Duplicate assignment'));
  });

  await t.test('8. Validation: Assigning a different faculty to already assigned section & subject without combined class is rejected with 409', async () => {
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facultyProfGrace._id,
        subject: theorySub3Cr._id,
        semester: semester1._id,
        section: sectionA._id
      });

    assert.strictEqual(res.status, 409);
    assert.strictEqual(res.body.success, false);
    assert.ok(res.body.message.includes('already assigned'));
  });

  await t.test('9. Validation: Subject belonging to a different semester is rejected with 400', async () => {
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facultyDrAlan._id,
        subject: otherSemSub._id, // Belongs to semester2
        semester: semester1._id,  // semester1
        section: sectionA._id
      });

    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.success, false);
    assert.ok(res.body.message.includes('does not belong to the selected semester'));
  });

  await t.test('10. Validation: Section belonging to a different semester is rejected with 400', async () => {
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facultyDrAlan._id,
        subject: theorySub3Cr._id,
        semester: semester1._id,
        section: sectionSem2._id // Belongs to semester2
      });

    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.success, false);
    assert.ok(res.body.message.includes('does not belong to the selected semester'));
  });

  await t.test('11. Multi-Semester & Multi-Subject: One faculty teaching multiple subjects across different semesters is supported', async () => {
    // Dr. Alan assigned to otherSemSub in semester2 for sectionSem2
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facultyDrAlan._id,
        subject: otherSemSub._id,
        semester: semester2._id,
        section: sectionSem2._id,
        credits: 4,
        subjectType: 'Theory'
      });

    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.data.weeklySessions, 4);

    // Dr. Alan also assigned to sectionB in semester1
    const res2 = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facultyDrAlan._id,
        subject: theorySub4Cr._id,
        semester: semester1._id,
        section: sectionB._id,
        credits: 4,
        subjectType: 'Theory'
      });

    assert.strictEqual(res2.status, 201);
    assert.strictEqual(res2.body.success, true);
  });

  await t.test('12. Combined Classes: Explicitly configured combined class assignment succeeds', async () => {
    // Dr. Alan teaches sectionA & sectionB combined
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facultyProfGrace._id,
        subject: theorySub4Cr._id,
        semester: semester1._id,
        section: sectionA._id,
        credits: 4,
        subjectType: 'Theory',
        isCombinedClass: true,
        combinedSections: [sectionB._id]
      });

    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.data.isCombinedClass, true);
    assert.strictEqual(res.body.data.combinedSections.length, 1);
  });

  await t.test('13. Workload Capacity Rejection: Insufficient days for lab sessions returns 400 with capacityDetails', async () => {
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facultyProfGrace._id,
        subject: labSub4Cr._id,
        semester: semester1._id,
        section: sectionB._id,
        credits: 4,
        subjectType: 'Practical',
        availableDaysCount: 1, // Only 1 day available
        schedulingRestrictions: {
          maxSessionsPerDay: 1 // Max 1 per day -> can only fit 1 session, but 2 required
        }
      });

    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.success, false);
    assert.ok(res.body.message.includes('Workload capacity issue'));
  });

  await t.test('14. Dynamic Calculation Endpoint: POST /api/v1/admin/faculty-assignments/calculate-requirements', async () => {
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments/calculate-requirements')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        credits: 4,
        subjectType: 'Practical',
        availableDaysCount: 5,
        periodsPerDayCount: 7
      });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.requirements.weeklySessions, 2);
    assert.strictEqual(res.body.data.requirements.sessionDurationMinutes, 100);
    assert.strictEqual(res.body.data.requirements.periodsPerSession, 2);
    assert.strictEqual(res.body.data.requirements.totalWeeklyPeriods, 4);
    assert.strictEqual(res.body.data.capacity.isFeasible, true);
  });

  await t.test('15. Capacity Summary Endpoint: GET /api/v1/admin/faculty-assignments/capacity-summary', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/faculty-assignments/capacity-summary?semester=${semester1._id}&section=${sectionA._id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.ok(res.body.data.totalAssignmentsCount >= 1);
    assert.ok(res.body.data.totalWeeklySessions >= 3);
    assert.ok(res.body.data.breakdown.theorySessions >= 3);
  });

  await t.test('16. PUT /api/v1/admin/faculty-assignments/:id updates credits & recalculates session requirements', async () => {
    const res = await request(app)
      .put(`/api/v1/admin/faculty-assignments/${createdAssignmentId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        credits: 4,
        subjectType: 'Theory'
      });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.weeklySessions, 4);
    assert.strictEqual(res.body.data.credits, 4);
  });

  await t.test('17. PATCH /api/v1/admin/faculty-assignments/:id/status toggles status', async () => {
    const res = await request(app)
      .patch(`/api/v1/admin/faculty-assignments/${createdAssignmentId}/status`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data.status, 'INACTIVE');

    // Toggle back
    const res2 = await request(app)
      .patch(`/api/v1/admin/faculty-assignments/${createdAssignmentId}/status`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.strictEqual(res2.status, 200);
    assert.strictEqual(res2.body.data.status, 'ACTIVE');
  });

  await t.test('18. Role Permissions: Unauthenticated returns 401, FACULTY role returns 403, DEAN returns 200', async () => {
    // Unauthenticated
    const resUnauth = await request(app)
      .get('/api/v1/admin/faculty-assignments');
    assert.strictEqual(resUnauth.status, 401);

    // FACULTY role (unauthorized for admin assignments)
    const resFaculty = await request(app)
      .get('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${facultyToken}`);
    assert.strictEqual(resFaculty.status, 403);

    // DEAN role (authorized)
    const resDean = await request(app)
      .get('/api/v1/dean/faculty-assignments')
      .set('Authorization', `Bearer ${deanToken}`);
    assert.strictEqual(resDean.status, 200);
    assert.strictEqual(resDean.body.success, true);
  });

  await t.test('19. DELETE /api/v1/admin/faculty-assignments/:id deletes assignment cleanly when no timetable entries exist', async () => {
    const res = await request(app)
      .delete(`/api/v1/admin/faculty-assignments/${createdAssignmentId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);

    const check = await FacultyAssignment.findById(createdAssignmentId);
    assert.strictEqual(check, null);
  });
});
