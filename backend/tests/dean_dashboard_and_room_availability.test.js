const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const Admin = require('../src/models/Admin');
const Faculty = require('../src/models/Faculty');
const Period = require('../src/models/Period');
const Semester = require('../src/models/Semester');
const ClassSection = require('../src/models/ClassSection');
const Subject = require('../src/models/Subject');
const Classroom = require('../src/models/Classroom');
const Lab = require('../src/models/Lab');
const Auditorium = require('../src/models/Auditorium');
const TimetableEntry = require('../src/models/TimetableEntry');
const connectDB = require('../src/config/db');
const seedFacultyPortalData = require('../src/utils/seedFacultyData');

describe('Campus Synq — Dean Dashboard, Workload & Room Availability Suite', () => {
  let deanToken;
  let adminToken;
  let testPeriod1;
  let testPeriod2;
  let testSemester;
  let testSection;
  let testSubjectTheory;
  let testSubjectPractical;
  let testFaculty;
  let activeClassroom;
  let inactiveClassroom;
  let activeLab;
  let createdTimetableEntry;

  before(async () => {
    if (mongoose.connection.readyState === 0) {
      await connectDB();
    }
    await seedFacultyPortalData();

    // 1. Authenticate Dean
    const deanRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'dean@campussynq.com', password: 'Password123' });

    assert.equal(deanRes.status, 200);
    assert.equal(deanRes.body.data.user.role, 'DEAN');
    deanToken = deanRes.body.data.token;

    // 2. Authenticate Admin
    const adminRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@campussynq.com', password: 'Password123' });

    assert.equal(adminRes.status, 200);
    assert.equal(adminRes.body.data.user.role, 'ADMIN');
    adminToken = adminRes.body.data.token;

    // 3. Setup test fixtures
    testSemester = await Semester.findOne({ status: 'ACTIVE' });
    testSection = await ClassSection.findOne({ semester: testSemester._id });
    testFaculty = await Faculty.findOne({ status: 'ACTIVE' });

    // Periods
    testPeriod1 = await Period.findOne({ periodNumber: 'P1' });
    if (!testPeriod1) {
      testPeriod1 = await Period.create({
        periodNumber: 'P1',
        startTime: '9:00 AM',
        endTime: '9:50 AM',
        order: 1,
        status: 'ACTIVE'
      });
    }

    testPeriod2 = await Period.findOne({ periodNumber: 'P2' });
    if (!testPeriod2) {
      testPeriod2 = await Period.create({
        periodNumber: 'P2',
        startTime: '9:50 AM',
        endTime: '10:40 AM',
        order: 2,
        status: 'ACTIVE'
      });
    }

    // Subjects: Theory and Practical
    testSubjectTheory = await Subject.findOne({ semester: testSemester._id, subjectType: 'Theory' });
    if (!testSubjectTheory) {
      testSubjectTheory = await Subject.create({
        name: 'Advanced Algorithms',
        code: 'CS701',
        semester: testSemester._id,
        credits: 4,
        subjectType: 'Theory',
        status: 'ACTIVE'
      });
    }

    testSubjectPractical = await Subject.findOne({ semester: testSemester._id, subjectType: { $in: ['Practical', 'Lab'] } });
    if (!testSubjectPractical) {
      testSubjectPractical = await Subject.create({
        name: 'Algorithms Lab',
        code: 'CS701L',
        semester: testSemester._id,
        credits: 2,
        subjectType: 'Practical',
        status: 'ACTIVE'
      });
    }

    // Classrooms: Active and Inactive
    activeClassroom = await Classroom.findOne({ status: 'ACTIVE' });
    if (!activeClassroom) {
      activeClassroom = await Classroom.create({
        roomNumber: 'CR-101',
        capacity: 60,
        status: 'ACTIVE'
      });
    }

    inactiveClassroom = await Classroom.findOne({ status: 'INACTIVE' });
    if (!inactiveClassroom) {
      inactiveClassroom = await Classroom.create({
        roomNumber: 'CR-999',
        capacity: 40,
        status: 'INACTIVE'
      });
    }

    activeLab = await Lab.findOne({ status: 'ACTIVE' });
    if (!activeLab) {
      activeLab = await Lab.create({
        labNumber: 'LAB-201',
        labName: 'Systems Lab',
        capacity: 45,
        status: 'ACTIVE'
      });
    }

    // Create a known timetable entry for testing
    await TimetableEntry.deleteMany({ day: 'Friday', period: testPeriod1._id });

    createdTimetableEntry = await TimetableEntry.create({
      day: 'Friday',
      period: testPeriod1._id,
      semester: testSemester._id,
      section: testSection._id,
      subject: testSubjectTheory._id,
      faculty: testFaculty._id,
      roomType: 'Classroom',
      roomId: activeClassroom._id,
      roomDetails: {
        roomNumber: activeClassroom.roomNumber,
        name: `Classroom ${activeClassroom.roomNumber}`,
        capacity: activeClassroom.capacity
      },
      status: 'ACTIVE'
    });
  });

  describe('1. Dean RBAC — Timetable Generation Removed from Dean Mode', () => {
    test('Dean CANNOT access /api/v1/dean/timetable-generator (returns 404 - unmounted for Dean)', async () => {
      const res = await request(app)
        .post('/api/v1/dean/timetable-generator/generate')
        .set('Authorization', `Bearer ${deanToken}`)
        .send({});

      assert.equal(res.status, 404);
    });

    test('Dean CANNOT access /api/v1/dean/excel-timetable (returns 404 - unmounted for Dean)', async () => {
      const res = await request(app)
        .post('/api/v1/dean/excel-timetable/upload')
        .set('Authorization', `Bearer ${deanToken}`)
        .send({});

      assert.equal(res.status, 404);
    });

    test('Admin PRESERVES access to /api/v1/admin/timetable-generator', async () => {
      const res = await request(app)
        .get('/api/v1/admin/timetable-generator/active-session')
        .set('Authorization', `Bearer ${adminToken}`);

      // Route exists for admin (200 or 400 with valid structure, NOT 404)
      assert.notEqual(res.status, 404);
    });
  });

  describe('2. Dean Timetable Review & Slot Management', () => {
    test('GET /api/v1/dean/timetable returns sorted timetable entries', async () => {
      const res = await request(app)
        .get('/api/v1/dean/timetable?day=Friday')
        .set('Authorization', `Bearer ${deanToken}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.ok(Array.isArray(res.body.data));
      assert.ok(res.body.data.length >= 1);
    });

    test('GET /api/v1/dean/timetable-filters returns all master filter options', async () => {
      const res = await request(app)
        .get('/api/v1/dean/timetable-filters')
        .set('Authorization', `Bearer ${deanToken}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.ok(res.body.data.semesters);
      assert.ok(res.body.data.sections);
      assert.ok(res.body.data.faculty);
      assert.ok(res.body.data.subjects);
      assert.ok(res.body.data.classrooms);
    });

    test('PUT /api/v1/dean/timetable/:id allows Dean to edit a timetable slot', async () => {
      const res = await request(app)
        .put(`/api/v1/dean/timetable/${createdTimetableEntry._id}`)
        .set('Authorization', `Bearer ${deanToken}`)
        .send({
          day: 'Friday',
          period: testPeriod1._id.toString(),
          semester: testSemester._id.toString(),
          section: testSection._id.toString(),
          subject: testSubjectTheory._id.toString(),
          faculty: testFaculty._id.toString(),
          roomType: 'Classroom',
          roomId: activeClassroom._id.toString()
        });

      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);
      assert.equal(res.body.data._id.toString(), createdTimetableEntry._id.toString());
    });
  });

  describe('3. Room Conflict Checking & Inactive Room Prevention', () => {
    test('Assigning an INACTIVE room is strictly rejected with ROOM_UNAVAILABLE', async () => {
      const res = await request(app)
        .post('/api/v1/dean/timetable')
        .set('Authorization', `Bearer ${deanToken}`)
        .send({
          day: 'Thursday',
          period: testPeriod2._id.toString(),
          semester: testSemester._id.toString(),
          section: testSection._id.toString(),
          subject: testSubjectTheory._id.toString(),
          faculty: testFaculty._id.toString(),
          roomType: 'Classroom',
          roomId: inactiveClassroom._id.toString()
        });

      assert.equal(res.status, 409);
      assert.equal(res.body.success, false);
      assert.equal(res.body.details?.conflictType, 'ROOM_UNAVAILABLE');
      assert.ok(res.body.message.includes('INACTIVE'));
    });

    test('Double-booking an occupied room during overlapping period is rejected with ROOM conflict', async () => {
      // Find a different section or create a secondary section
      let anotherSection = await ClassSection.findOne({ _id: { $ne: testSection._id } });
      if (!anotherSection) {
        anotherSection = await ClassSection.create({
          name: 'MCA Batch B',
          semester: testSemester._id,
          capacity: 40,
          status: 'ACTIVE'
        });
      }

      // Find a different faculty
      let anotherFaculty = await Faculty.findOne({ _id: { $ne: testFaculty._id }, status: 'ACTIVE' });
      if (!anotherFaculty) {
        anotherFaculty = await Faculty.create({
          fullName: 'Dr. Second Faculty',
          facultyId: 'FAC998',
          personalEmail: 'fac998@test.com',
          officialEmail: 'fac998@campussynq.com',
          phone: '9876543210',
          designation: 'Assistant Professor',
          password: 'Password123',
          role: 'FACULTY'
        });
      }

      // Attempt to schedule another class in the same activeClassroom during Friday P1
      const res = await request(app)
        .post('/api/v1/dean/timetable')
        .set('Authorization', `Bearer ${deanToken}`)
        .send({
          day: 'Friday',
          period: testPeriod1._id.toString(),
          semester: testSemester._id.toString(),
          section: anotherSection._id.toString(),
          subject: testSubjectTheory._id.toString(),
          faculty: anotherFaculty._id.toString(),
          roomType: 'Classroom',
          roomId: activeClassroom._id.toString()
        });

      assert.equal(res.status, 409);
      assert.equal(res.body.success, false);
      assert.equal(res.body.details?.conflictType, 'ROOM');
      assert.ok(res.body.message.includes('already allocated') || res.body.message.includes('Room'));
    });
  });

  describe('4. Faculty Weekly Workload Report & Breakdown', () => {
    test('GET /api/v1/dean/faculty-workload returns summary cards, table, and theory/practical breakdown', async () => {
      const res = await request(app)
        .get('/api/v1/dean/faculty-workload')
        .set('Authorization', `Bearer ${deanToken}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);

      const { summary, facultyWorkloads, chartData } = res.body.data;

      // Summary Cards
      assert.ok(summary.totalFaculty >= 1);
      assert.ok(summary.totalWeeklyHours !== undefined);
      assert.ok(summary.avgWeeklyHours !== undefined);
      assert.ok(summary.highestWorkloadFaculty !== undefined);
      assert.ok(summary.lowestWorkloadFaculty !== undefined);

      // Workload Table Records
      assert.ok(Array.isArray(facultyWorkloads));
      assert.ok(facultyWorkloads.length >= 1);

      const first = facultyWorkloads[0];
      assert.ok(first.fullName);
      assert.ok(first.facultyId);
      assert.ok(first.totalHours !== undefined);
      assert.ok(first.theoryHours !== undefined);
      assert.ok(first.practicalHours !== undefined);
      assert.ok(first.assignedClassesCount !== undefined);
      assert.ok(first.assignedSubjectsCount !== undefined);

      // Chart dataset
      assert.ok(Array.isArray(chartData));
    });

    test('GET /api/v1/dean/faculty-workload/:id returns detailed allocation table and calculation explanation', async () => {
      const res = await request(app)
        .get(`/api/v1/dean/faculty-workload/${testFaculty._id}`)
        .set('Authorization', `Bearer ${deanToken}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);

      const { faculty, summary, allocations, calculationExplanation } = res.body.data;
      assert.equal(faculty._id.toString(), testFaculty._id.toString());
      assert.ok(summary.totalHours !== undefined);
      assert.ok(summary.theoryHours !== undefined);
      assert.ok(summary.practicalHours !== undefined);
      assert.ok(Array.isArray(allocations));
      assert.ok(calculationExplanation);
      assert.ok(calculationExplanation.toLowerCase().includes('workload'));
    });
  });

  describe('5. Room Availability Report & Status Categorization', () => {
    test('GET /api/v1/dean/room-availability accurately categorizes Available, Occupied, and Unavailable', async () => {
      const res = await request(app)
        .get(`/api/v1/dean/room-availability?day=Friday&periodId=${testPeriod1._id}`)
        .set('Authorization', `Bearer ${deanToken}`);

      assert.equal(res.status, 200);
      assert.equal(res.body.success, true);

      const { summary, venues, periods } = res.body.data;

      // Summary counts
      assert.ok(summary.totalRooms >= 2);
      assert.ok(summary.occupiedRooms >= 1);
      assert.ok(summary.availableRooms >= 1);
      assert.ok(summary.unavailableRooms >= 1);

      // Verify activeClassroom is OCCUPIED during Friday P1
      const occRoom = venues.find((v) => v._id.toString() === activeClassroom._id.toString());
      assert.ok(occRoom, 'Active classroom should be present in venues list');
      assert.equal(occRoom.currentStatus, 'OCCUPIED');
      assert.ok(occRoom.assignedClass);
      assert.equal(occRoom.assignedClass.faculty, testFaculty.fullName);

      // Verify inactiveClassroom is UNAVAILABLE
      const inactRoom = venues.find((v) => v._id.toString() === inactiveClassroom._id.toString());
      assert.ok(inactRoom, 'Inactive classroom should be present in venues list');
      assert.equal(inactRoom.currentStatus, 'UNAVAILABLE');
      assert.equal(inactRoom.isAvailable, false);
      assert.ok(inactRoom.reason.includes('Inactive'));

      // Verify activeLab with no session is AVAILABLE and has free periods
      const freeLab = venues.find((v) => v._id.toString() === activeLab._id.toString());
      if (freeLab) {
        assert.equal(freeLab.currentStatus, 'AVAILABLE');
        assert.ok(Array.isArray(freeLab.freePeriods));
      }
    });
  });
});
