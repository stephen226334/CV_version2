/**
 * Campus Synq — Master Test Suite: Practical Session Consecutive Limit
 *
 * Verifies:
 * 1. Acceptance of 2 consecutive practical periods (e.g. P1-P2).
 * 2. Rejection of 3 consecutive practical periods (e.g. P1-P2-P3) with exact message:
 *    "Maximum two consecutive practical periods are allowed. Please select another period or day."
 * 3. Acceptance of two practical blocks separated by theory or free period (e.g. P1-P2 Lab 1, P3 Theory, P4-P5 Lab 2).
 * 4. Rejection of different practical subjects combining into >= 3 consecutive periods.
 * 5. Practical session requiring > 2 consecutive periods flagged for administrator review
 *    with code 'EXCEEDS_CONSECUTIVE_PRACTICAL_LIMIT' without silent split or modification.
 * 6. CSP Timetable Generator enforces <= 2 consecutive practical limit and distributes across working days.
 * 7. Manual timetable editing and conflictService validateTimetableConflicts prevents bypassing the restriction.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Semester = require('../src/models/Semester');
const ClassSection = require('../src/models/ClassSection');
const Subject = require('../src/models/Subject');
const Faculty = require('../src/models/Faculty');
const Period = require('../src/models/Period');
const Classroom = require('../src/models/Classroom');
const Lab = require('../src/models/Lab');
const FacultyAssignment = require('../src/models/FacultyAssignment');
const TimetableEntry = require('../src/models/TimetableEntry');

const {
  wouldExceedConsecutivePracticalLimit,
  calculateSessionRequirements
} = require('../src/services/academicRulesService');

const {
  validateDraftSchedule,
  generateTimetableForSection
} = require('../src/services/timetableGeneratorService');

const {
  validateTimetableConflicts
} = require('../src/services/conflictService');

describe('Campus Synq — Practical Session Consecutive Limit Suite', () => {
  let testSemester;
  let testSection;
  let testFaculty;
  let testLabSubject1;
  let testLabSubject2;
  let testTheorySubject;
  let testPeriods = [];
  let testLabVenue;
  let testClassroom;

  before(async () => {
    const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/campus_synq';
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(mongoUri);
    }

    // 1. Setup Semester & Section
    testSemester = await Semester.findOneAndUpdate(
      { name: 'Semester 1 - Practical Limit Test', academicYear: '2026-2027' },
      {
        name: 'Semester 1 - Practical Limit Test',
        academicYear: '2026-2027',
        status: 'ACTIVE'
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    testSection = await ClassSection.findOneAndUpdate(
      { name: 'MCA-Practical-Limit-A', semester: testSemester._id },
      {
        name: 'MCA-Practical-Limit-A',
        semester: testSemester._id,
        capacity: 60,
        status: 'ACTIVE'
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // 2. Setup Faculty
    testFaculty = await Faculty.findOneAndUpdate(
      { officialEmail: 'faculty.prac.limit@campussynq.edu' },
      {
        fullName: 'Prof. Practical Test Instructor',
        facultyId: 'FAC_PRAC_001',
        officialEmail: 'faculty.prac.limit@campussynq.edu',
        personalEmail: 'faculty.prac.limit@gmail.com',
        password: '$2a$10$abcdefghijklmnopqrstuv',
        designation: 'Assistant Professor',
        department: 'Department of Computer Science (PG)',
        role: 'FACULTY',
        status: 'ACTIVE'
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // 3. Setup Subjects
    testLabSubject1 = await Subject.findOneAndUpdate(
      { code: 'CSL801' },
      {
        name: 'Advanced Database Lab',
        code: 'CSL801',
        credits: 4,
        semester: testSemester._id,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        status: 'ACTIVE'
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    testLabSubject2 = await Subject.findOneAndUpdate(
      { code: 'CSL802' },
      {
        name: 'Web Technologies Lab',
        code: 'CSL802',
        credits: 4,
        semester: testSemester._id,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        status: 'ACTIVE'
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    testTheorySubject = await Subject.findOneAndUpdate(
      { code: 'CST801' },
      {
        name: 'Software Architecture Theory',
        code: 'CST801',
        credits: 3,
        semester: testSemester._id,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        status: 'ACTIVE'
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // 4. Setup Venues
    testLabVenue = await Lab.findOneAndUpdate(
      { labNumber: 'LAB-PL-101' },
      {
        labNumber: 'LAB-PL-101',
        labName: 'Software Engineering Lab',
        capacity: 40,
        status: 'ACTIVE'
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    testClassroom = await Classroom.findOneAndUpdate(
      { roomNumber: 'CR-PL-201' },
      {
        roomNumber: 'CR-PL-201',
        name: 'Classroom PL 201',
        capacity: 60,
        status: 'ACTIVE'
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // 5. Setup 6 standard daily periods (P1 to P6)
    const periodData = [
      { periodNumber: 'P1', order: 1, startTime: '09:00 AM', endTime: '09:50 AM' },
      { periodNumber: 'P2', order: 2, startTime: '09:50 AM', endTime: '10:40 AM' },
      { periodNumber: 'P3', order: 3, startTime: '11:00 AM', endTime: '11:50 AM' },
      { periodNumber: 'P4', order: 4, startTime: '11:50 AM', endTime: '12:40 PM' },
      { periodNumber: 'P5', order: 5, startTime: '01:30 PM', endTime: '02:20 PM' },
      { periodNumber: 'P6', order: 6, startTime: '02:20 PM', endTime: '03:10 PM' }
    ];

    testPeriods = [];
    for (const pd of periodData) {
      const p = await Period.findOneAndUpdate(
        { periodNumber: pd.periodNumber },
        { ...pd, status: 'ACTIVE', isBreak: false },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      testPeriods.push(p);
    }
    testPeriods.sort((a, b) => a.order - b.order);
  });

  after(async () => {
    // Cleanup test data
    await TimetableEntry.deleteMany({ section: testSection._id });
    await FacultyAssignment.deleteMany({ section: testSection._id });
  });

  // ==========================================
  // 1. wouldExceedConsecutivePracticalLimit Helper Unit Tests
  // ==========================================
  test('1. Helper logic: Accepts 1 or 2 consecutive practical periods, rejects 3 or more', () => {
    // Empty initial: adding [1, 2] is valid (streak = 2)
    assert.strictEqual(wouldExceedConsecutivePracticalLimit(new Set(), [1, 2]), false);

    // Initial has [1, 2]: adding [3] creates streak [1, 2, 3] -> invalid!
    assert.strictEqual(wouldExceedConsecutivePracticalLimit(new Set([1, 2]), [3]), true);

    // Initial has [1, 2]: adding [4, 5] separated by period 3 -> valid!
    assert.strictEqual(wouldExceedConsecutivePracticalLimit(new Set([1, 2]), [4, 5]), false);

    // Initial has [1, 2]: adding [3, 4] -> streak 4 -> invalid!
    assert.strictEqual(wouldExceedConsecutivePracticalLimit(new Set([1, 2]), [3, 4]), true);

    // Initial has [2, 3]: adding [1] -> streak [1, 2, 3] -> invalid!
    assert.strictEqual(wouldExceedConsecutivePracticalLimit(new Set([2, 3]), [1]), true);

    // Initial has [1, 3]: adding [2] bridges to [1, 2, 3] -> invalid!
    assert.strictEqual(wouldExceedConsecutivePracticalLimit(new Set([1, 3]), [2]), true);

    // Initial has [1, 2] and [5, 6]: adding [4] creates [4, 5, 6] -> invalid!
    assert.strictEqual(wouldExceedConsecutivePracticalLimit(new Set([1, 2, 5, 6]), [4]), true);
  });

  // ==========================================
  // 2. Draft Schedule Validation Tests
  // ==========================================
  test('2. Draft Schedule: Accepts 2 consecutive practical periods (P1 & P2)', async () => {
    const draftEntries = [
      {
        day: 'Monday',
        period: testPeriods[0]._id, // P1 (order 1)
        periodOrder: 1,
        subject: testLabSubject1,
        faculty: testFaculty,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        isContinuousLab: true,
        labPeriodIndex: 1
      },
      {
        day: 'Monday',
        period: testPeriods[1]._id, // P2 (order 2)
        periodOrder: 2,
        subject: testLabSubject1,
        faculty: testFaculty,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        isContinuousLab: true,
        labPeriodIndex: 2
      }
    ];

    const result = await validateDraftSchedule({
      draftEntries,
      semesterId: testSemester._id,
      sectionId: testSection._id,
      savedTimetables: []
    });

    const practicalConflict = result.conflicts.find((c) => c.type === 'CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED');
    assert.strictEqual(practicalConflict, undefined, '2 consecutive practical periods must not trigger conflict');
  });

  test('3. Draft Schedule: Rejects 3 consecutive practical periods (P1, P2, P3) with exact message', async () => {
    const draftEntries = [
      {
        day: 'Monday',
        period: testPeriods[0]._id, // P1
        periodOrder: 1,
        subject: testLabSubject1,
        faculty: testFaculty,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        isContinuousLab: true
      },
      {
        day: 'Monday',
        period: testPeriods[1]._id, // P2
        periodOrder: 2,
        subject: testLabSubject1,
        faculty: testFaculty,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        isContinuousLab: true
      },
      {
        day: 'Monday',
        period: testPeriods[2]._id, // P3 (Creates 3 consecutive practical periods!)
        periodOrder: 3,
        subject: testLabSubject1,
        faculty: testFaculty,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        isContinuousLab: true
      }
    ];

    const result = await validateDraftSchedule({
      draftEntries,
      semesterId: testSemester._id,
      sectionId: testSection._id,
      savedTimetables: []
    });

    const practicalConflict = result.conflicts.find((c) => c.type === 'CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED');
    assert.ok(practicalConflict, 'Must detect CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED');
    assert.strictEqual(practicalConflict.severity, 'ERROR');
    assert.strictEqual(
      practicalConflict.message,
      'Maximum two consecutive practical periods are allowed. Please select another period or day.'
    );
  });

  test('4. Draft Schedule: Accepts two practical blocks separated by theory/free period on same day', async () => {
    // Lab 1 at P1-P2 (2 periods), Theory at P3, Lab 2 at P4-P5 (2 periods)
    const draftEntries = [
      {
        day: 'Monday',
        period: testPeriods[0]._id, // P1
        periodOrder: 1,
        subject: testLabSubject1,
        faculty: testFaculty,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        isContinuousLab: true
      },
      {
        day: 'Monday',
        period: testPeriods[1]._id, // P2
        periodOrder: 2,
        subject: testLabSubject1,
        faculty: testFaculty,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        isContinuousLab: true
      },
      {
        day: 'Monday',
        period: testPeriods[2]._id, // P3 (Theory break between practical blocks)
        periodOrder: 3,
        subject: testTheorySubject,
        faculty: testFaculty,
        roomType: 'Classroom',
        roomId: testClassroom._id,
        isContinuousLab: false
      },
      {
        day: 'Monday',
        period: testPeriods[3]._id, // P4
        periodOrder: 4,
        subject: testLabSubject2,
        faculty: testFaculty,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        isContinuousLab: true
      },
      {
        day: 'Monday',
        period: testPeriods[4]._id, // P5
        periodOrder: 5,
        subject: testLabSubject2,
        faculty: testFaculty,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        isContinuousLab: true
      }
    ];

    const result = await validateDraftSchedule({
      draftEntries,
      semesterId: testSemester._id,
      sectionId: testSection._id,
      savedTimetables: []
    });

    const practicalConflict = result.conflicts.find((c) => c.type === 'CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED');
    assert.strictEqual(practicalConflict, undefined, 'Two 2-period practical blocks separated by theory must be accepted');
  });

  test('5. Draft Schedule: Rejects different practical subjects combining into 3 consecutive periods', async () => {
    // Lab 1 at P1-P2 (2 periods) immediately followed by Lab 2 at P3 (1 period)
    const draftEntries = [
      {
        day: 'Tuesday',
        period: testPeriods[0]._id, // P1 (Lab 1)
        periodOrder: 1,
        subject: testLabSubject1,
        faculty: testFaculty,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        isContinuousLab: true
      },
      {
        day: 'Tuesday',
        period: testPeriods[1]._id, // P2 (Lab 1)
        periodOrder: 2,
        subject: testLabSubject1,
        faculty: testFaculty,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        isContinuousLab: true
      },
      {
        day: 'Tuesday',
        period: testPeriods[2]._id, // P3 (Lab 2 directly adjacent!)
        periodOrder: 3,
        subject: testLabSubject2,
        faculty: testFaculty,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        isContinuousLab: true
      }
    ];

    const result = await validateDraftSchedule({
      draftEntries,
      semesterId: testSemester._id,
      sectionId: testSection._id,
      savedTimetables: []
    });

    const practicalConflict = result.conflicts.find((c) => c.type === 'CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED');
    assert.ok(practicalConflict, 'Combining different practical subjects into 3 consecutive periods must be rejected');
    assert.strictEqual(
      practicalConflict.message,
      'Maximum two consecutive practical periods are allowed. Please select another period or day.'
    );
  });

  test('6. Academic requirement: Practical requiring > 2 consecutive periods flagged for administrator review', async () => {
    // calculateSessionRequirements with customConsecutivePeriods = 3
    const reqs = calculateSessionRequirements({
      credits: 4,
      subjectType: 'Practical',
      customConsecutivePeriods: 3
    });

    assert.strictEqual(reqs.hasConflict, true);
    assert.match(reqs.conflictMessage, /exceeds the maximum limit of two consecutive practical periods/i);
    assert.match(reqs.conflictMessage, /Flagged for administrator review/i);

    // FacultyAssignment with periodsPerSession = 3 in validateDraftSchedule
    await FacultyAssignment.deleteMany({ section: testSection._id });
    const invalidAssignment = await FacultyAssignment.create({
      semester: testSemester._id,
      section: testSection._id,
      subject: testLabSubject1._id,
      faculty: testFaculty._id,
      subjectType: 'Practical',
      credits: 4,
      weeklySessions: 2,
      periodsPerSession: 3, // Requires 3 consecutive periods!
      status: 'ACTIVE'
    });

    const result = await validateDraftSchedule({
      draftEntries: [],
      semesterId: testSemester._id,
      sectionId: testSection._id,
      savedTimetables: []
    });

    const exceedConflict = result.conflicts.find((c) => c.type === 'EXCEEDS_CONSECUTIVE_PRACTICAL_LIMIT');
    assert.ok(exceedConflict, 'Must flag EXCEEDS_CONSECUTIVE_PRACTICAL_LIMIT');
    assert.match(exceedConflict.message, /exceeds the maximum limit of two consecutive practical periods/i);
    assert.match(exceedConflict.message, /Flagged for administrator review/i);

    // Also verify generateTimetableForSection catches it and does not silently split
    const genResult = await generateTimetableForSection({
      semesterId: testSemester._id,
      sectionId: testSection._id
    });

    assert.strictEqual(genResult.success, false);
    assert.strictEqual(genResult.code, 'EXCEEDS_CONSECUTIVE_PRACTICAL_LIMIT');
    assert.match(genResult.reason, /exceeds the maximum limit of two consecutive practical periods/i);

    // Cleanup invalid assignment
    await FacultyAssignment.findByIdAndDelete(invalidAssignment._id);
  });

  // ==========================================
  // 7. Manual Entry / Conflict Service Validation
  // ==========================================
  test('7. Conflict Service: Rejects manual addition of 3rd consecutive practical period', async () => {
    // Clear section entries
    await TimetableEntry.deleteMany({ section: testSection._id });

    // Pre-populate Section with 2 practical periods on Wednesday (P1 and P2)
    await TimetableEntry.create([
      {
        academicYear: '2026-2027',
        semester: testSemester._id,
        section: testSection._id,
        subject: testLabSubject1._id,
        faculty: testFaculty._id,
        day: 'Wednesday',
        period: testPeriods[0]._id, // P1 (order 1)
        periodOrder: 1,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        roomDetails: {
          roomNumber: testLabVenue.labNumber,
          name: testLabVenue.labName,
          capacity: testLabVenue.capacity
        },
        isContinuousLab: true,
        status: 'ACTIVE'
      },
      {
        academicYear: '2026-2027',
        semester: testSemester._id,
        section: testSection._id,
        subject: testLabSubject1._id,
        faculty: testFaculty._id,
        day: 'Wednesday',
        period: testPeriods[1]._id, // P2 (order 2)
        periodOrder: 2,
        roomType: 'Lab',
        roomId: testLabVenue._id,
        roomDetails: {
          roomNumber: testLabVenue.labNumber,
          name: testLabVenue.labName,
          capacity: testLabVenue.capacity
        },
        isContinuousLab: true,
        status: 'ACTIVE'
      }
    ]);

    // Attempt to manually allocate P3 on Wednesday as a practical period
    const conflictResult = await validateTimetableConflicts({
      day: 'Wednesday',
      periodId: testPeriods[2]._id, // P3 (order 3)
      facultyId: testFaculty._id,
      roomId: testLabVenue._id,
      roomType: 'Lab',
      sectionId: testSection._id,
      subjectId: testLabSubject2._id // Even a different practical subject
    });

    assert.strictEqual(conflictResult.hasConflict, true);
    assert.strictEqual(conflictResult.conflictType, 'CONSECUTIVE_PRACTICAL_LIMIT');
    assert.strictEqual(conflictResult.canOverride, false);
    assert.strictEqual(
      conflictResult.message,
      'Maximum two consecutive practical periods are allowed. Please select another period or day.'
    );

    // Attempt to allocate P4 (leaving P3 as free period) -> Valid!
    const validP4Result = await validateTimetableConflicts({
      day: 'Wednesday',
      periodId: testPeriods[3]._id, // P4 (order 4)
      facultyId: testFaculty._id,
      roomId: testLabVenue._id,
      roomType: 'Lab',
      sectionId: testSection._id,
      subjectId: testLabSubject2._id
    });

    assert.strictEqual(validP4Result.hasConflict, false, 'P4 practical separated by P3 free period must be valid');

    // Attempt to allocate P3 as a THEORY period -> Valid!
    const theoryAtP3Result = await validateTimetableConflicts({
      day: 'Wednesday',
      periodId: testPeriods[2]._id, // P3 (order 3)
      facultyId: testFaculty._id,
      roomId: testClassroom._id,
      roomType: 'Classroom',
      sectionId: testSection._id,
      subjectId: testTheorySubject._id
    });

    assert.strictEqual(theoryAtP3Result.hasConflict, false, 'Theory at P3 is valid and separates practical blocks');

    // Cleanup entries
    await TimetableEntry.deleteMany({ section: testSection._id });
  });

  // ==========================================
  // 8. Timetable Generator Engine: Allocates Practical Subjects in <= 2 Consecutive Blocks
  // ==========================================
  test('8. Automatic Timetable Generator: Generates conflict-free timetable satisfying Rule 4', async () => {
    await FacultyAssignment.deleteMany({ section: testSection._id });

    // Configure 1 Practical subject (4 credits -> 2 sessions of 2 periods = 4 periods total)
    // and 2 Theory subjects (3 credits -> 3 periods each)
    await FacultyAssignment.create([
      {
        semester: testSemester._id,
        section: testSection._id,
        subject: testLabSubject1._id,
        faculty: testFaculty._id,
        subjectType: 'Practical',
        credits: 4,
        weeklySessions: 2,
        periodsPerSession: 2,
        status: 'ACTIVE'
      },
      {
        semester: testSemester._id,
        section: testSection._id,
        subject: testTheorySubject._id,
        faculty: testFaculty._id,
        subjectType: 'Theory',
        credits: 3,
        weeklySessions: 3,
        periodsPerSession: 1,
        status: 'ACTIVE'
      }
    ]);

    const result = await generateTimetableForSection({
      semesterId: testSemester._id,
      sectionId: testSection._id
    });

    assert.strictEqual(result.success, true, `Generator should succeed: ${result.reason}`);
    assert.ok(result.draftEntries && result.draftEntries.length > 0);

    // Verify all practical entries for this section on any day have maximum 2 consecutive periods
    const entriesByDay = {};
    for (const entry of result.draftEntries) {
      if (!entriesByDay[entry.day]) entriesByDay[entry.day] = [];
      entriesByDay[entry.day].push(entry);
    }

    for (const day in entriesByDay) {
      const dayLabs = entriesByDay[day].filter((e) => e.isContinuousLab || e.roomType === 'Lab');
      if (dayLabs.length > 0) {
        const orders = dayLabs.map((e) => e.periodOrder || e.period?.order || 1).sort((a, b) => a - b);
        let streak = 0;
        let prev = null;
        for (const o of orders) {
          if (prev !== null && o === prev + 1) {
            streak++;
          } else {
            streak = 1;
          }
          assert.ok(
            streak <= 2,
            `Practical streak on ${day} exceeded 2: streak=${streak}, orders=${orders.join(',')}`
          );
          prev = o;
        }
      }
    }

    // Verify draft validation passes Rule 4 with zero CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED
    const valResult = await validateDraftSchedule({
      draftEntries: result.draftEntries,
      semesterId: testSemester._id,
      sectionId: testSection._id,
      savedTimetables: []
    });

    const pracLimitConflict = valResult.conflicts.find((c) => c.type === 'CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED');
    assert.strictEqual(pracLimitConflict, undefined);
  });
});
