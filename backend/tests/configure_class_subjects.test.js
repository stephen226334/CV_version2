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
const FacultyAssignment = require('../src/models/FacultyAssignment');
const ClassTimingConfig = require('../src/models/ClassTimingConfig');

describe('Campus Synq — Super Prompt 1: Configure Class Subjects & Timing Test Suite', () => {
  let adminToken;
  let facultyToken;
  let testSemester1;
  let testSemester2;
  let testSection1A;
  let testSection1B;
  let testSection2A;
  let testFacultyAlan;
  let testFacultyGrace;
  let testSubjectTheory;
  let testSubjectLab;

  before(async () => {
    if (mongoose.connection.readyState === 0) {
      await connectDB();
    }

    // Clean up any previous test records
    await Admin.deleteMany({ email: /ccs_test_/i });
    await Faculty.deleteMany({ personalEmail: /ccs_test_/i });
    await Semester.deleteMany({ name: /^CCS-/i });
    await ClassSection.deleteMany({ name: /^CCS-/i });
    await Subject.deleteMany({ code: /^CCS-/i });
    await FacultyAssignment.deleteMany({});
    await ClassTimingConfig.deleteMany({});

    // 1. Create Admin
    const admin = new Admin({
      fullName: 'CCS Admin Tester',
      email: `ccs_test_admin_${Date.now()}@campussynq.com`,
      password: 'Password123'
    });
    await admin.save();

    const adminLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password: 'Password123' });
    adminToken = adminLoginRes.body.data.token;

    // 2. Create Faculty
    const fac = new Faculty({
      fullName: 'Dr. Alan Turing',
      facultyId: `CCS-FAC-${Date.now().toString().slice(-4)}`,
      personalEmail: `ccs_test_alan_${Date.now()}@gmail.com`,
      officialEmail: `alan_${Date.now()}@campussynq.com`,
      phone: '9876543210',
      designation: 'Professor',
      department: 'Computer Science',
      password: 'Password123'
    });
    await fac.save();
    testFacultyAlan = fac;

    const facGrace = new Faculty({
      fullName: 'Dr. Grace Hopper',
      facultyId: `CCS-FAC-${(Date.now() + 1).toString().slice(-4)}`,
      personalEmail: `ccs_test_grace_${Date.now()}@gmail.com`,
      officialEmail: `grace_${Date.now()}@campussynq.com`,
      phone: '9876543211',
      designation: 'Associate Professor',
      department: 'Computer Science',
      password: 'Password123'
    });
    await facGrace.save();
    testFacultyGrace = facGrace;

    const facLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: fac.officialEmail, password: 'Password123' });
    facultyToken = facLoginRes.body.data.token;

    // 3. Create Semesters (1st Year & 2nd Year)
    testSemester1 = await Semester.create({
      name: 'CCS-Semester 1',
      academicYear: '2026-2027'
    });

    testSemester2 = await Semester.create({
      name: 'CCS-Semester 3',
      academicYear: '2026-2027'
    });

    // 4. Create Sections
    testSection1A = await ClassSection.create({
      name: 'CCS-MCA 1A',
      semester: testSemester1._id
    });

    testSection1B = await ClassSection.create({
      name: 'CCS-MCA 1B',
      semester: testSemester1._id
    });

    testSection2A = await ClassSection.create({
      name: 'CCS-MCA 2A',
      semester: testSemester2._id
    });

    // 5. Create Subjects
    testSubjectTheory = await Subject.create({
      name: 'Advanced Software Engineering',
      code: 'CCS-CS101',
      semester: testSemester1._id,
      credits: 3,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom'
    });

    testSubjectLab = await Subject.create({
      name: 'Full Stack Development Lab',
      code: 'CCS-CS102L',
      semester: testSemester1._id,
      credits: 4,
      subjectType: 'Practical',
      requiredVenueType: 'Lab'
    });
  });

  after(async () => {
    await Admin.deleteMany({ email: /ccs_test_/i });
    await Faculty.deleteMany({ personalEmail: /ccs_test_/i });
    await Semester.deleteMany({ name: /^CCS-/i });
    await ClassSection.deleteMany({ name: /^CCS-/i });
    await Subject.deleteMany({ code: /^CCS-/i });
    await FacultyAssignment.deleteMany({});
    await ClassTimingConfig.deleteMany({});
    await mongoose.disconnect();
  });

  // --------------------------------------------------------------------------
  // 1. RBAC & Protected Endpoints
  // --------------------------------------------------------------------------
  test('1. RBAC: Unauthenticated requests to class timing config return 401', async () => {
    const res = await request(app).get('/api/v1/admin/class-timing-config');
    assert.equal(res.status, 401);
  });

  test('2. RBAC: Faculty cannot save class timing config (403 Forbidden)', async () => {
    const res = await request(app)
      .post('/api/v1/admin/class-timing-config')
      .set('Authorization', `Bearer ${facultyToken}`)
      .send({
        semester: testSemester1._id,
        startTime: '9:30 AM',
        endTime: '3:30 PM'
      });
    assert.equal(res.status, 403);
  });

  // --------------------------------------------------------------------------
  // 2. Direct Subject Creation & Persistence
  // --------------------------------------------------------------------------
  test('3. Subject Creation: Create new subject directly with credits, type & venue', async () => {
    const res = await request(app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Distributed Cloud Systems',
        code: 'CCS-CS103',
        semester: testSemester1._id,
        credits: 4,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom'
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.code, 'CCS-CS103');
    assert.equal(res.body.data.credits, 4);

    // Verify persistence in MongoDB
    const persisted = await Subject.findOne({ code: 'CCS-CS103' });
    assert.ok(persisted);
    assert.equal(persisted.name, 'Distributed Cloud Systems');
  });

  test('4. Subject Uniqueness: Duplicate subject code in same academic year is rejected with 409', async () => {
    const res = await request(app)
      .post('/api/v1/admin/subjects')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Duplicate Cloud Systems',
        code: 'CCS-CS103',
        semester: testSemester1._id,
        credits: 4
      });

    assert.equal(res.status, 409);
  });

  // --------------------------------------------------------------------------
  // 3. Faculty Binding & Combined-Class Configuration
  // --------------------------------------------------------------------------
  test('5. Faculty Binding: Map subject to eligible faculty for Section 1A', async () => {
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: testFacultyAlan._id,
        subject: testSubjectTheory._id,
        semester: testSemester1._id,
        section: testSection1A._id,
        credits: 3,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        weeklySessions: 3
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.faculty.fullName, 'Dr. Alan Turing');
  });

  test('6. Combined Class: Configure Full Stack Lab as shared event between Section 1A and Section 1B', async () => {
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: testFacultyGrace._id,
        subject: testSubjectLab._id,
        semester: testSemester1._id,
        section: testSection1A._id,
        credits: 4,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        weeklySessions: 2,
        sessionDurationMinutes: 100,
        periodsPerSession: 2,
        isCombinedClass: true,
        combinedSections: [testSection1B._id]
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.data.isCombinedClass, true);
    assert.equal(res.body.data.combinedSections.length, 1);
    const combinedSecId = res.body.data.combinedSections[0]._id || res.body.data.combinedSections[0];
    assert.equal(combinedSecId.toString(), testSection1B._id.toString());
  });

  test('7. Combined Class Incompatibility: Reject combined section from an unrelated semester', async () => {
    const res = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: testFacultyAlan._id,
        subject: testSubjectTheory._id,
        semester: testSemester1._id,
        section: testSection1A._id,
        credits: 3,
        isCombinedClass: true,
        combinedSections: [testSection2A._id] // testSection2A belongs to testSemester2!
      });

    assert.equal(res.status, 400);
    assert.match(res.body.message, /belong to a different semester/i);
  });

  // --------------------------------------------------------------------------
  // 4. Class Timing Configuration & Critical Duration Calculations
  // --------------------------------------------------------------------------
  test('8. 1st Year Timing Defaults: 9:30 AM to 3:30 PM (6.0 hrs teaching) succeeds', async () => {
    const res = await request(app)
      .post('/api/v1/admin/class-timing-config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYear: '2026-2027',
        semester: testSemester1._id,
        section: testSection1A._id,
        yearGroup: '1st Year',
        startTime: '9:30 AM',
        endTime: '3:30 PM',
        targetTeachingHours: 6,
        breakIntervals: [],
        periodDurationMinutes: 50,
        labContinuousMinutes: 100
      });

    assert.equal(res.status, 200);
    assert.equal(res.body.data.windowMinutes, 360);
    assert.equal(res.body.data.totalBreakMinutes, 0);
    assert.equal(res.body.data.effectiveTeachingMinutes, 360);
    assert.equal(res.body.data.targetTeachingMinutes, 360);
  });

  test('9. 2nd Year Duration Rule: Window 10:00 AM–4:30 PM (6.5 hrs) with 0 min break is REJECTED', async () => {
    // 390 min window without 30-min break must be rejected!
    const res = await request(app)
      .post('/api/v1/admin/class-timing-config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYear: '2026-2027',
        semester: testSemester2._id,
        section: testSection2A._id,
        yearGroup: '2nd Year',
        startTime: '10:00 AM',
        endTime: '4:30 PM',
        targetTeachingHours: 6,
        breakIntervals: [] // No break configured!
      });

    assert.equal(res.status, 400);
    assert.match(
      res.body.message,
      /at least 30 minutes of non-teaching break time/i
    );
  });

  test('10. 2nd Year Duration Rule: Window 10:00 AM–4:30 PM with 30-min lunch break SUCCEEDS', async () => {
    // 390 min window - 30 min break = 360 min = 6.0 teaching hours
    const res = await request(app)
      .post('/api/v1/admin/class-timing-config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYear: '2026-2027',
        semester: testSemester2._id,
        section: testSection2A._id,
        yearGroup: '2nd Year',
        startTime: '10:00 AM',
        endTime: '4:30 PM',
        targetTeachingHours: 6,
        breakIntervals: [
          {
            name: 'Lunch Break',
            startTime: '1:00 PM',
            endTime: '1:30 PM',
            durationMinutes: 30
          }
        ]
      });

    assert.equal(res.status, 200);
    assert.equal(res.body.data.windowMinutes, 390);
    assert.equal(res.body.data.totalBreakMinutes, 30);
    assert.equal(res.body.data.effectiveTeachingMinutes, 360);
  });

  test('11. Timing Validation: Start time equal to or after end time is rejected with 400', async () => {
    const res = await request(app)
      .post('/api/v1/admin/class-timing-config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYear: '2026-2027',
        semester: testSemester1._id,
        startTime: '4:00 PM',
        endTime: '9:00 AM'
      });

    assert.equal(res.status, 400);
    assert.match(res.body.message, /must precede end time/i);
  });

  // --------------------------------------------------------------------------
  // 5. Generator Summary & Prompt 2 Contract Endpoint
  // --------------------------------------------------------------------------
  test('12. Summary Contract: Returns full academic scope, assignments, combined classes and timing', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/configure-class-subjects/summary?semesterId=${testSemester1._id}&sectionId=${testSection1A._id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(res.status, 200);
    const data = res.body.data;
    assert.ok(data.academicContext);
    assert.equal(data.academicContext.academicYear, '2026-2027');
    assert.equal(data.academicContext.section.name, 'CCS-MCA 1A');

    // Timing config contract
    assert.ok(data.timingConfig);
    assert.equal(data.timingConfig.startTime, '9:30 AM');
    assert.equal(data.timingConfig.endTime, '3:30 PM');
    assert.equal(data.timingConfig.periodDurationMinutes, 50);
    assert.equal(data.timingConfig.labContinuousMinutes, 100);

    // Assignments contract
    assert.ok(Array.isArray(data.assignments));
    assert.equal(data.assignments.length, 2);

    // Validation status contract
    assert.ok(data.validationStatus);
    assert.equal(data.validationStatus.isConfigured, true);
    assert.equal(data.validationStatus.isReadyForGeneration, true);
    assert.equal(data.validationStatus.combinedClassCount, 1);
    assert.equal(data.validationStatus.totalCredits, 7);
  });
});
