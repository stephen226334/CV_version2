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
const { generateTimetableForSection } = require('../src/services/timetableGeneratorService');

let adminToken = '';
let sem1 = null;
let sem2 = null;
let secA = null;
let secB = null;
let secOtherSem = null;

let sub1_3cr = null;
let sub2_4cr = null;
let sub3_lab4cr = null;
let sub4_3cr = null;
let sub5_shared = null;
let subOtherSem = null;

let facAlpha = null;
let facBeta = null;
let classroom1 = null;
let lab1 = null;

test.before(async () => {
  if (mongoose.connection.readyState === 0) {
    await connectDB();
  }

  // Admin login
  let admin = await Admin.findOne({ email: 'admin@campussynq.com' });
  if (!admin) {
    admin = await Admin.create({
      fullName: 'System Administrator',
      email: 'admin@campussynq.com',
      password: 'Password123',
      role: 'ADMIN'
    });
  }

  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin@campussynq.com', password: 'Password123' });
  adminToken = loginRes.body.token || loginRes.body.data?.token;

  // Cleanup existing test records
  await Promise.all([
    FacultyAssignment.deleteMany({
      status: 'ACTIVE',
      $or: [
        { 'schedulingRestrictions.notes': 'MULTI_FAC_TEST' }
      ]
    }),
    Semester.deleteMany({ name: { $in: ['MULTI-SEM-1', 'MULTI-SEM-2'] } }),
    ClassSection.deleteMany({ name: { $in: ['SEC-MULTI-A', 'SEC-MULTI-B', 'SEC-MULTI-OTHER'] } }),
    Subject.deleteMany({ code: { $in: ['MTH1', 'MTH2', 'MLAB3', 'MTH4', 'MSHARE5', 'MOTH6'] } }),
    Faculty.deleteMany({ facultyId: { $in: ['FAC-MULTI-ALPHA', 'FAC-MULTI-BETA'] } }),
    Classroom.deleteMany({ roomNumber: 'CR-MULTI-101' }),
    Lab.deleteMany({ labNumber: 'LAB-MULTI-201' })
  ]);

  // Create Semesters
  sem1 = await Semester.create({
    name: 'MULTI-SEM-1',
    academicYear: '2026-2027',
    semesterNumber: 1,
    status: 'ACTIVE'
  });

  sem2 = await Semester.create({
    name: 'MULTI-SEM-2',
    academicYear: '2026-2027',
    semesterNumber: 2,
    status: 'ACTIVE'
  });

  // Create Sections
  secA = await ClassSection.create({
    name: 'SEC-MULTI-A',
    semester: sem1._id,
    capacity: 45,
    status: 'ACTIVE'
  });

  secB = await ClassSection.create({
    name: 'SEC-MULTI-B',
    semester: sem1._id,
    capacity: 45,
    status: 'ACTIVE'
  });

  secOtherSem = await ClassSection.create({
    name: 'SEC-MULTI-OTHER',
    semester: sem2._id,
    capacity: 40,
    status: 'ACTIVE'
  });

  // Create Faculty
  facAlpha = await Faculty.create({
    facultyId: 'FAC-MULTI-ALPHA',
    fullName: 'Dr. Multi Alpha',
    personalEmail: 'multi.alpha@gmail.com',
    officialEmail: 'multi.alpha@campussynq.com',
    phone: '9876543210',
    password: 'Password123',
    designation: 'Associate Professor',
    department: 'Computer Science',
    status: 'ACTIVE'
  });

  facBeta = await Faculty.create({
    facultyId: 'FAC-MULTI-BETA',
    fullName: 'Prof. Multi Beta',
    personalEmail: 'multi.beta@gmail.com',
    officialEmail: 'multi.beta@campussynq.com',
    phone: '9876543211',
    password: 'Password123',
    designation: 'Assistant Professor',
    department: 'Data Science',
    status: 'ACTIVE'
  });

  // Create Venues
  classroom1 = await Classroom.create({
    roomNumber: 'CR-MULTI-101',
    building: 'CS Block',
    floor: 1,
    capacity: 60,
    status: 'ACTIVE'
  });

  lab1 = await Lab.create({
    labNumber: 'LAB-MULTI-201',
    labName: 'Advanced Computing Lab',
    building: 'CS Block',
    floor: 2,
    capacity: 50,
    status: 'ACTIVE'
  });

  // Create Subjects
  sub1_3cr = await Subject.create({
    name: 'Theory Foundations',
    code: 'MTH1',
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    semester: sem1._id,
    status: 'ACTIVE'
  });

  sub2_4cr = await Subject.create({
    name: 'Machine Learning',
    code: 'MTH2',
    credits: 4,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    semester: sem1._id,
    status: 'ACTIVE'
  });

  sub3_lab4cr = await Subject.create({
    name: 'Machine Learning Lab',
    code: 'MLAB3',
    credits: 4,
    subjectType: 'Practical',
    requiredVenueType: 'Lab',
    semester: sem1._id,
    status: 'ACTIVE'
  });

  sub4_3cr = await Subject.create({
    name: 'Distributed Systems',
    code: 'MTH4',
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    semester: sem1._id,
    status: 'ACTIVE'
  });

  sub5_shared = await Subject.create({
    name: 'Cloud Computing Shared',
    code: 'MSHARE5',
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    semester: sem1._id,
    status: 'ACTIVE'
  });

  subOtherSem = await Subject.create({
    name: 'Spring Semester Subject',
    code: 'MOTH6',
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    semester: sem2._id,
    status: 'ACTIVE'
  });
});

test.after(async () => {
  // Cleanup test records
  await Promise.all([
    FacultyAssignment.deleteMany({
      $or: [
        { faculty: { $in: [facAlpha?._id, facBeta?._id] } },
        { section: { $in: [secA?._id, secB?._id, secOtherSem?._id] } }
      ]
    }),
    Semester.deleteMany({ name: { $in: ['MULTI-SEM-1', 'MULTI-SEM-2'] } }),
    ClassSection.deleteMany({ name: { $in: ['SEC-MULTI-A', 'SEC-MULTI-B', 'SEC-MULTI-OTHER'] } }),
    Subject.deleteMany({ code: { $in: ['MTH1', 'MTH2', 'MLAB3', 'MTH4', 'MSHARE5', 'MOTH6'] } }),
    Faculty.deleteMany({ facultyId: { $in: ['FAC-MULTI-ALPHA', 'FAC-MULTI-BETA'] } }),
    Classroom.deleteMany({ roomNumber: 'CR-MULTI-101' }),
    Lab.deleteMany({ labNumber: 'LAB-MULTI-201' })
  ]);
  await mongoose.disconnect();
});

test('Campus Synq — Multi-Subject Assignments & Combined Class Suite', async (suite) => {

  await suite.test('1. Scenario A: One faculty member teaches 3 different subjects in one section', async () => {
    // Dr. Multi Alpha assigned to Subject 1 (Theory 3cr)
    const res1 = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facAlpha._id,
        subject: sub1_3cr._id,
        semester: sem1._id,
        section: secA._id,
        credits: 3,
        subjectType: 'Theory',
        schedulingRestrictions: { notes: 'MULTI_FAC_TEST' }
      });
    assert.strictEqual(res1.status, 201);
    assert.strictEqual(res1.body.data.weeklySessions, 3);

    // Dr. Multi Alpha assigned to Subject 2 (Theory 4cr) in the SAME section!
    const res2 = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facAlpha._id,
        subject: sub2_4cr._id,
        semester: sem1._id,
        section: secA._id,
        credits: 4,
        subjectType: 'Theory',
        schedulingRestrictions: { notes: 'MULTI_FAC_TEST' }
      });
    assert.strictEqual(res2.status, 201, 'Same faculty can teach second subject in same section');
    assert.strictEqual(res2.body.data.weeklySessions, 4);

    // Dr. Multi Alpha assigned to Subject 3 (Practical 4cr) in the SAME section!
    const res3 = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facAlpha._id,
        subject: sub3_lab4cr._id,
        semester: sem1._id,
        section: secA._id,
        credits: 4,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        schedulingRestrictions: { notes: 'MULTI_FAC_TEST' }
      });
    assert.strictEqual(res3.status, 201, 'Same faculty can teach third subject (lab) in same section');
    assert.strictEqual(res3.body.data.weeklySessions, 2);
    assert.strictEqual(res3.body.data.sessionDurationMinutes, 100);

    // Verify Faculty model synchronized assignedSubjects
    const updatedFaculty = await Faculty.findById(facAlpha._id);
    assert.ok(updatedFaculty.assignedSubjects.some((s) => s.toString() === sub1_3cr._id.toString()));
    assert.ok(updatedFaculty.assignedSubjects.some((s) => s.toString() === sub2_4cr._id.toString()));
    assert.ok(updatedFaculty.assignedSubjects.some((s) => s.toString() === sub3_lab4cr._id.toString()));
  });

  await suite.test('2. Scenario B: One faculty member teaches different subjects across multiple sections', async () => {
    // Dr. Multi Alpha also teaches Subject 4 in Section B
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facAlpha._id,
        subject: sub4_3cr._id,
        semester: sem1._id,
        section: secB._id,
        credits: 3,
        subjectType: 'Theory',
        schedulingRestrictions: { notes: 'MULTI_FAC_TEST' }
      });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.data.weeklySessions, 3);
  });

  await suite.test('3. Scenario B2: Same faculty member teaches the same subject to two independently scheduled sections', async () => {
    // Prof. Multi Beta teaches sub4_3cr to Section A
    const res1 = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facBeta._id,
        subject: sub4_3cr._id,
        semester: sem1._id,
        section: secA._id,
        credits: 3,
        subjectType: 'Theory',
        isCombinedClass: false,
        schedulingRestrictions: { notes: 'MULTI_FAC_TEST' }
      });
    assert.strictEqual(res1.status, 201);

    // Prof. Multi Beta teaches sub2_4cr to Section B
    const res2 = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facBeta._id,
        subject: sub2_4cr._id,
        semester: sem1._id,
        section: secB._id,
        credits: 4,
        subjectType: 'Theory',
        isCombinedClass: false,
        schedulingRestrictions: { notes: 'MULTI_FAC_TEST' }
      });
    assert.strictEqual(res2.status, 201);
  });

  await suite.test('4. Scenario C: Valid combined class shared between Section A and Section B', async () => {
    // Prof. Multi Beta teaches sub5_shared combined across secA and secB
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facBeta._id,
        subject: sub5_shared._id,
        semester: sem1._id,
        section: secA._id,
        credits: 3,
        subjectType: 'Theory',
        isCombinedClass: true,
        combinedSections: [secA._id, secB._id],
        schedulingRestrictions: { notes: 'MULTI_FAC_TEST' }
      });

    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.data.isCombinedClass, true);
    assert.strictEqual(res.body.data.combinedSections.length, 1);

    // Querying assignments for Section A includes this shared class
    const resA = await request(app)
      .get(`/api/v1/admin/faculty-assignments?semester=${sem1._id}&section=${secA._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.strictEqual(resA.status, 200);
    assert.ok(resA.body.data.some((a) => (a.subject?._id || a.subject)?.toString() === sub5_shared._id.toString()));

    // Querying assignments for Section B ALSO includes this shared class!
    const resB = await request(app)
      .get(`/api/v1/admin/faculty-assignments?semester=${sem1._id}&section=${secB._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.strictEqual(resB.status, 200);
    assert.ok(resB.body.data.some((a) => (a.subject?._id || a.subject)?.toString() === sub5_shared._id.toString()),
      'Combined assignment must be visible when querying participating section B');
  });

  await suite.test('5. Scenario C2: Invalid combined class configuration with section from different semester is rejected', async () => {
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facBeta._id,
        subject: sub1_3cr._id,
        semester: sem1._id,
        section: secA._id,
        isCombinedClass: true,
        combinedSections: [secOtherSem._id] // Belongs to sem2
      });

    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.code, 'INVALID_COMBINED_CONFIGURATION');
    assert.ok(res.body.message.includes('cannot share this subject'));
  });

  await suite.test('6. Scenario D: Repeated autosave of the same assignment with idempotent: true succeeds without duplicate errors', async () => {
    // Send exact same assignment with idempotent: true
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facAlpha._id,
        subject: sub1_3cr._id,
        semester: sem1._id,
        section: secA._id,
        credits: 3,
        subjectType: 'Theory',
        idempotent: true,
        schedulingRestrictions: { notes: 'MULTI_FAC_TEST' }
      });

    assert.strictEqual(res.status, 200, 'Repeated autosave returns 200 idempotent update');
    assert.strictEqual(res.body.success, true);
    assert.ok(res.body.data._id);
  });

  await suite.test('7. Editing an existing assignment via PUT updates the existing record', async () => {
    const existing = await FacultyAssignment.findOne({
      faculty: facAlpha._id,
      subject: sub1_3cr._id,
      section: secA._id,
      status: 'ACTIVE'
    });
    assert.ok(existing);

    const res = await request(app)
      .put(`/api/v1/admin/faculty-assignments/${existing._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        credits: 4,
        subjectType: 'Theory',
        weeklySessions: 4
      });

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.data._id.toString(), existing._id.toString(), 'Must preserve stable _id');
    assert.strictEqual(res.body.data.weeklySessions, 4);

    // Verify database count has not increased
    const count = await FacultyAssignment.countDocuments({
      faculty: facAlpha._id,
      subject: sub1_3cr._id,
      section: secA._id,
      status: 'ACTIVE'
    });
    assert.strictEqual(count, 1, 'No duplicate record created');
  });

  await suite.test('8. Timetable Generator: Generates conflict-free weekly schedule for section with 3 subjects taught by same faculty', async () => {
    const result = await generateTimetableForSection({
      semesterId: sem1._id,
      sectionId: secA._id
    });

    if (!result.success) {
      console.log('Test 8 Generator Failure:', result.code, result.reason, result.diagnostics);
    }
    assert.strictEqual(result.success, true, 'Generator must succeed for section with multiple subjects per faculty');
    assert.ok(Array.isArray(result.draftEntries));

    // Check Dr. Multi Alpha sessions:
    // SUB1 (updated to 4cr = 4 sessions)
    // SUB2 (4cr = 4 sessions)
    // SUB3 (Lab 4cr = 2 continuous lab sessions = 4 periods)
    // SUB4 (Prof Beta, 3cr = 3 sessions)
    // SUB5 (Prof Beta, shared, 3cr = 3 sessions)
    const alphaEntries = result.draftEntries.filter(
      (e) => (e.faculty?._id || e.faculty)?.toString() === facAlpha._id.toString()
    );

    // Dr. Alpha teaches 4 + 4 + 4 = 12 periods
    assert.strictEqual(alphaEntries.length, 12, 'Dr. Multi Alpha must receive all 12 required periods');

    // Verify no period overlaps for Dr. Multi Alpha
    const alphaTimeSlots = new Set();
    for (const e of alphaEntries) {
      const slotKey = `${e.day}|${e.period?.periodNumber || e.period?.order}`;
      assert.ok(!alphaTimeSlots.has(slotKey), `Dr. Alpha cannot have two sessions at the same slot: ${slotKey}`);
      alphaTimeSlots.add(slotKey);
    }

    // Verify Saturday half-day constraint on generated entries:
    const satEntries = result.draftEntries.filter((e) => e.day === 'Saturday');
    assert.ok(satEntries.length <= 3, 'Saturday cannot exceed 3 teaching periods');
    satEntries.forEach((e) => {
      const pOrder = e.period?.order || 1;
      assert.ok(pOrder <= 3, 'Saturday periods must be P1-P3 only');
    });
  });

  await suite.test('9. Uncombining: Removing Section B from a combined class updates the shared assignment cleanly', async () => {
    const sharedAssign = await FacultyAssignment.findOne({
      subject: sub5_shared._id,
      isCombinedClass: true
    });
    assert.ok(sharedAssign);

    // Call DELETE with ?section=secB._id
    const res = await request(app)
      .delete(`/api/v1/admin/faculty-assignments/${sharedAssign._id}?section=${secB._id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.strictEqual(res.status, 200);

    const reloaded = await FacultyAssignment.findById(sharedAssign._id);
    assert.strictEqual(reloaded.isCombinedClass, false, 'Uncombining to single section sets isCombinedClass: false');
    assert.ok(!reloaded.combinedSections.some((s) => s.toString() === secB._id.toString()));
  });
});
