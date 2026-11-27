/**
 * Campus Synq — Master Test Suite: Gap-Free Timetable Generation
 *
 * Verifies:
 * 1. inspectDailyScheduleGaps helper detects leading, internal, and total gaps accurately.
 * 2. optimizeScheduleCompactness shifts sessions to earliest available period (starting at P1).
 * 3. optimizeScheduleCompactness eliminates internal gaps between occupied periods.
 * 4. optimizeScheduleCompactness preserves 2-period continuous practical session continuity.
 * 5. optimizeScheduleCompactness respects Rule 4 (max 2 consecutive practical periods).
 * 6. optimizeScheduleCompactness respects external faculty and room busy constraints.
 * 7. End-to-end generateTimetableForSection generates compact, gap-free schedules starting from P1.
 * 8. validateDraftSchedule reports scheduleCompactness audit and detects zero avoidable gaps.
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
  inspectDailyScheduleGaps,
  optimizeScheduleCompactness,
  generateTimetableForSection,
  validateDraftSchedule,
  calculateScheduleQualityMetrics
} = require('../src/services/timetableGeneratorService');

describe('Campus Synq — Gap-Free Timetable Generation Suite', () => {
  let testSemester;
  let testSection;
  let testFacultyA;
  let testFacultyB;
  let testTheorySub1;
  let testTheorySub2;
  let testLabSub;
  let testClassroom;
  let testLab;
  let testPeriods = [];
  let createdPeriods = [];

  before(async () => {
    const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/CSV2';
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(mongoUri);
    }

    // Clean up test collections for this suite
    const ts = Date.now();
    testSemester = await Semester.create({
      name: `Semester GapFree ${ts}`,
      academicYear: '2026-2027',
      startDate: new Date('2026-07-01'),
      endDate: new Date('2026-12-31'),
      status: 'ACTIVE'
    });

    testSection = await ClassSection.create({
      name: `MCA-GapFree-${ts}`,
      semester: testSemester._id,
      capacity: 60,
      status: 'ACTIVE'
    });

    testFacultyA = await Faculty.create({
      fullName: `Dr. Compact Theory ${ts}`,
      officialEmail: `compact.theory.${ts}@campussynq.com`,
      personalEmail: `compact.theory.${ts}@gmail.com`,
      phone: '9876543210',
      password: 'Password@123',
      facultyId: `FAC-COMP-T-${ts}`,
      department: 'Computer Applications',
      designation: 'Associate Professor',
      role: 'FACULTY',
      status: 'ACTIVE'
    });

    testFacultyB = await Faculty.create({
      fullName: `Prof. Compact Lab ${ts}`,
      officialEmail: `compact.lab.${ts}@campussynq.com`,
      personalEmail: `compact.lab.${ts}@gmail.com`,
      phone: '9876543211',
      password: 'Password@123',
      facultyId: `FAC-COMP-L-${ts}`,
      department: 'Computer Applications',
      designation: 'Assistant Professor',
      role: 'FACULTY',
      status: 'ACTIVE'
    });

    testTheorySub1 = await Subject.create({
      name: `Database Systems ${ts}`,
      code: `CS-DB-${ts}`,
      department: 'Computer Applications',
      semester: testSemester._id,
      credits: 4,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom',
      status: 'ACTIVE'
    });

    testTheorySub2 = await Subject.create({
      name: `Algorithms ${ts}`,
      code: `CS-ALGO-${ts}`,
      department: 'Computer Applications',
      semester: testSemester._id,
      credits: 3,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom',
      status: 'ACTIVE'
    });

    testLabSub = await Subject.create({
      name: `Programming Lab ${ts}`,
      code: `CS-LAB-${ts}`,
      department: 'Computer Applications',
      semester: testSemester._id,
      credits: 4,
      subjectType: 'Practical',
      requiredVenueType: 'Lab',
      durationMinutes: 100,
      periodsPerSession: 2,
      status: 'ACTIVE'
    });

    testClassroom = await Classroom.create({
      roomNumber: `CR-GAP-${ts}`,
      name: `Lecture Hall Gap-${ts}`,
      capacity: 70,
      building: 'Academic Block',
      floor: 2,
      status: 'ACTIVE'
    });

    testLab = await Lab.create({
      labNumber: `LAB-GAP-${ts}`,
      labName: `Computing Lab Gap-${ts}`,
      capacity: 40,
      status: 'ACTIVE'
    });

    // Reuse existing active institutional periods (avoiding duplicate order collisions)
    const existingPeriods = await Period.find({ status: 'ACTIVE', isBreak: { $ne: true } })
      .sort({ order: 1 })
      .lean();

    if (existingPeriods.length >= 6) {
      testPeriods = existingPeriods.slice(0, 6);
    } else {
      const periodConfigs = [
        { num: 'P1', start: '09:00', end: '09:50', order: 1 },
        { num: 'P2', start: '09:50', end: '10:40', order: 2 },
        { num: 'P3', start: '10:55', end: '11:45', order: 3 },
        { num: 'P4', start: '11:45', end: '12:35', order: 4 },
        { num: 'P5', start: '13:15', end: '14:05', order: 5 },
        { num: 'P6', start: '14:05', end: '14:55', order: 6 }
      ];

      for (const p of periodConfigs) {
        const doc = await Period.create({
          periodNumber: `${p.num}-${ts}`,
          startTime: p.start,
          endTime: p.end,
          order: p.order,
          isBreak: false,
          status: 'ACTIVE'
        });
        testPeriods.push(doc);
        createdPeriods.push(doc);
      }
    }
  });

  after(async () => {
    // Teardown created test data
    if (testSemester) {
      await FacultyAssignment.deleteMany({ semester: testSemester._id });
      await TimetableEntry.deleteMany({ semester: testSemester._id });
      await ClassSection.deleteMany({ semester: testSemester._id });
      await Semester.findByIdAndDelete(testSemester._id);
    }
    if (testFacultyA) await Faculty.findByIdAndDelete(testFacultyA._id);
    if (testFacultyB) await Faculty.findByIdAndDelete(testFacultyB._id);
    if (testTheorySub1) await Subject.findByIdAndDelete(testTheorySub1._id);
    if (testTheorySub2) await Subject.findByIdAndDelete(testTheorySub2._id);
    if (testLabSub) await Subject.findByIdAndDelete(testLabSub._id);
    if (testClassroom) await Classroom.findByIdAndDelete(testClassroom._id);
    if (testLab) await Lab.findByIdAndDelete(testLab._id);
    for (const p of createdPeriods) {
      await Period.findByIdAndDelete(p._id);
    }

    await mongoose.disconnect();
  });

  test('1. Helper logic: inspectDailyScheduleGaps accurately detects leading, internal, and total gaps', () => {
    const dummyPeriods = [
      { _id: new mongoose.Types.ObjectId(), order: 1, periodNumber: 'P1' },
      { _id: new mongoose.Types.ObjectId(), order: 2, periodNumber: 'P2' },
      { _id: new mongoose.Types.ObjectId(), order: 3, periodNumber: 'P3' },
      { _id: new mongoose.Types.ObjectId(), order: 4, periodNumber: 'P4' },
      { _id: new mongoose.Types.ObjectId(), order: 5, periodNumber: 'P5' },
      { _id: new mongoose.Types.ObjectId(), order: 6, periodNumber: 'P6' }
    ];

    // Case A: Compact day [P1, P2, P3] -> 0 gaps
    const compactEntries = [
      { day: 'Monday', period: dummyPeriods[0], periodOrder: 1 },
      { day: 'Monday', period: dummyPeriods[1], periodOrder: 2 },
      { day: 'Monday', period: dummyPeriods[2], periodOrder: 3 }
    ];
    const reportA = inspectDailyScheduleGaps(compactEntries, dummyPeriods, ['Monday']);
    assert.strictEqual(reportA.hasGaps, false);
    assert.strictEqual(reportA.totalGaps, 0);
    assert.strictEqual(reportA.leadingGaps, 0);
    assert.strictEqual(reportA.internalGaps, 0);
    assert.strictEqual(reportA.isGapFree, true);

    // Case B: Leading gap [P2, P3, P4] (P1 is empty)
    const leadingGapEntries = [
      { day: 'Monday', period: dummyPeriods[1], periodOrder: 2 },
      { day: 'Monday', period: dummyPeriods[2], periodOrder: 3 },
      { day: 'Monday', period: dummyPeriods[3], periodOrder: 4 }
    ];
    const reportB = inspectDailyScheduleGaps(leadingGapEntries, dummyPeriods, ['Monday']);
    assert.strictEqual(reportB.hasGaps, true);
    assert.strictEqual(reportB.leadingGaps, 1);
    assert.strictEqual(reportB.internalGaps, 0);
    assert.strictEqual(reportB.totalGaps, 1);

    // Case C: Internal gap [P1, P3, P4] (P2 is empty)
    const internalGapEntries = [
      { day: 'Monday', period: dummyPeriods[0], periodOrder: 1 },
      { day: 'Monday', period: dummyPeriods[2], periodOrder: 3 },
      { day: 'Monday', period: dummyPeriods[3], periodOrder: 4 }
    ];
    const reportC = inspectDailyScheduleGaps(internalGapEntries, dummyPeriods, ['Monday']);
    assert.strictEqual(reportC.hasGaps, true);
    assert.strictEqual(reportC.leadingGaps, 0);
    assert.strictEqual(reportC.internalGaps, 1);
    assert.strictEqual(reportC.totalGaps, 1);

    // Case D: Both leading and internal gaps [P2, P4, P6] (P1 empty, P3 empty, P5 empty)
    const mixedGapEntries = [
      { day: 'Monday', period: dummyPeriods[1], periodOrder: 2 },
      { day: 'Monday', period: dummyPeriods[3], periodOrder: 4 },
      { day: 'Monday', period: dummyPeriods[5], periodOrder: 6 }
    ];
    const reportD = inspectDailyScheduleGaps(mixedGapEntries, dummyPeriods, ['Monday']);
    assert.strictEqual(reportD.hasGaps, true);
    assert.strictEqual(reportD.leadingGaps, 1); // P1
    assert.strictEqual(reportD.internalGaps, 2); // P3 and P5
    assert.strictEqual(reportD.totalGaps, 3);
  });

  test('2. Optimizer logic: Shifts [P2, P3, P4] leftward to [P1, P2, P3] (eliminates leading gap)', () => {
    const p1 = testPeriods[0];
    const p2 = testPeriods[1];
    const p3 = testPeriods[2];
    const p4 = testPeriods[3];

    const entries = [
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Monday',
        period: p2._id,
        periodOrder: 2,
        subject: testTheorySub1._id,
        faculty: testFacultyA._id,
        roomId: testClassroom._id,
        roomType: 'Classroom',
        isContinuousLab: false
      },
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Monday',
        period: p3._id,
        periodOrder: 3,
        subject: testTheorySub2._id,
        faculty: testFacultyB._id,
        roomId: testClassroom._id,
        roomType: 'Classroom',
        isContinuousLab: false
      },
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Monday',
        period: p4._id,
        periodOrder: 4,
        subject: testTheorySub1._id,
        faculty: testFacultyA._id,
        roomId: testClassroom._id,
        roomType: 'Classroom',
        isContinuousLab: false
      }
    ];

    const compacted = optimizeScheduleCompactness({
      entries,
      sortedPeriods: testPeriods,
      workingDays: ['Monday']
    });

    const orders = compacted.map((e) => e.periodOrder).sort((a, b) => a - b);
    assert.deepStrictEqual(orders, [1, 2, 3], 'Entries should be shifted to [P1, P2, P3]');

    const report = inspectDailyScheduleGaps(compacted, testPeriods, ['Monday']);
    assert.strictEqual(report.isGapFree, true, 'Compacted schedule should have 0 gaps');
    assert.strictEqual(report.totalGaps, 0);
  });

  test('3. Optimizer logic: Shifts [P1, P3, P4] to [P1, P2, P3] (eliminates internal gap)', () => {
    const p1 = testPeriods[0];
    const p3 = testPeriods[2];
    const p4 = testPeriods[3];

    const entries = [
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Tuesday',
        period: p1._id,
        periodOrder: 1,
        subject: testTheorySub1._id,
        faculty: testFacultyA._id,
        roomId: testClassroom._id,
        roomType: 'Classroom',
        isContinuousLab: false
      },
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Tuesday',
        period: p3._id,
        periodOrder: 3,
        subject: testTheorySub2._id,
        faculty: testFacultyB._id,
        roomId: testClassroom._id,
        roomType: 'Classroom',
        isContinuousLab: false
      },
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Tuesday',
        period: p4._id,
        periodOrder: 4,
        subject: testTheorySub1._id,
        faculty: testFacultyA._id,
        roomId: testClassroom._id,
        roomType: 'Classroom',
        isContinuousLab: false
      }
    ];

    const compacted = optimizeScheduleCompactness({
      entries,
      sortedPeriods: testPeriods,
      workingDays: ['Tuesday']
    });

    const orders = compacted.map((e) => e.periodOrder).sort((a, b) => a - b);
    assert.deepStrictEqual(orders, [1, 2, 3], 'Entries should be compacted to [P1, P2, P3]');

    const report = inspectDailyScheduleGaps(compacted, testPeriods, ['Tuesday']);
    assert.strictEqual(report.isGapFree, true);
    assert.strictEqual(report.totalGaps, 0);
  });

  test('4. Optimizer logic: Preserves 2-period practical block continuity while compacting', () => {
    const p2 = testPeriods[1];
    const p3 = testPeriods[2];
    const p5 = testPeriods[4];
    const linkedId = new mongoose.Types.ObjectId().toString();

    // Lab scheduled at P2-P3, Theory scheduled at P5 (P1 empty, P4 empty)
    const entries = [
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Wednesday',
        period: p2._id,
        periodOrder: 2,
        subject: testLabSub._id,
        faculty: testFacultyB._id,
        roomId: testLab._id,
        roomType: 'Lab',
        isContinuousLab: true,
        linkedSlotId: linkedId,
        labPeriodIndex: 1
      },
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Wednesday',
        period: p3._id,
        periodOrder: 3,
        subject: testLabSub._id,
        faculty: testFacultyB._id,
        roomId: testLab._id,
        roomType: 'Lab',
        isContinuousLab: true,
        linkedSlotId: linkedId,
        labPeriodIndex: 2
      },
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Wednesday',
        period: p5._id,
        periodOrder: 5,
        subject: testTheorySub1._id,
        faculty: testFacultyA._id,
        roomId: testClassroom._id,
        roomType: 'Classroom',
        isContinuousLab: false
      }
    ];

    const compacted = optimizeScheduleCompactness({
      entries,
      sortedPeriods: testPeriods,
      workingDays: ['Wednesday']
    });

    const orders = compacted.map((e) => e.periodOrder).sort((a, b) => a - b);
    assert.deepStrictEqual(orders, [1, 2, 3], 'All sessions should be compacted into contiguous [1, 2, 3]');

    // Verify lab pair remains contiguous (2 consecutive periods)
    const labEntries = compacted.filter((e) => e.isContinuousLab);
    assert.strictEqual(labEntries.length, 2);
    const labOrders = labEntries.map((e) => e.periodOrder).sort((a, b) => a - b);
    assert.strictEqual(labOrders[1], labOrders[0] + 1, 'Lab entries must remain adjacent consecutive periods');

    const report = inspectDailyScheduleGaps(compacted, testPeriods, ['Wednesday']);
    assert.strictEqual(report.isGapFree, true);
    assert.strictEqual(report.totalGaps, 0);
  });

  test('5. Optimizer logic: Respects Rule 4 (prevents creating 3 or more consecutive practical periods)', () => {
    // If a day has 2 separate lab sessions (each 2 periods), they must NOT be merged into 4 consecutive practicals!
    const p1 = testPeriods[0];
    const p2 = testPeriods[1];
    const p3 = testPeriods[2];
    const p4 = testPeriods[3];
    const p5 = testPeriods[4];

    const lab1Id = new mongoose.Types.ObjectId().toString();
    const lab2Id = new mongoose.Types.ObjectId().toString();

    // Lab 1: P1-P2
    // Theory: P3
    // Lab 2: P4-P5
    const entries = [
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Thursday',
        period: p1._id,
        periodOrder: 1,
        subject: testLabSub._id,
        faculty: testFacultyB._id,
        roomId: testLab._id,
        roomType: 'Lab',
        isContinuousLab: true,
        linkedSlotId: lab1Id,
        labPeriodIndex: 1
      },
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Thursday',
        period: p2._id,
        periodOrder: 2,
        subject: testLabSub._id,
        faculty: testFacultyB._id,
        roomId: testLab._id,
        roomType: 'Lab',
        isContinuousLab: true,
        linkedSlotId: lab1Id,
        labPeriodIndex: 2
      },
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Thursday',
        period: p3._id,
        periodOrder: 3,
        subject: testTheorySub1._id,
        faculty: testFacultyA._id,
        roomId: testClassroom._id,
        roomType: 'Classroom',
        isContinuousLab: false
      },
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Thursday',
        period: p4._id,
        periodOrder: 4,
        subject: testLabSub._id,
        faculty: testFacultyB._id,
        roomId: testLab._id,
        roomType: 'Lab',
        isContinuousLab: true,
        linkedSlotId: lab2Id,
        labPeriodIndex: 1
      },
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Thursday',
        period: p5._id,
        periodOrder: 5,
        subject: testLabSub._id,
        faculty: testFacultyB._id,
        roomId: testLab._id,
        roomType: 'Lab',
        isContinuousLab: true,
        linkedSlotId: lab2Id,
        labPeriodIndex: 2
      }
    ];

    const compacted = optimizeScheduleCompactness({
      entries,
      sortedPeriods: testPeriods,
      workingDays: ['Thursday']
    });

    // Check practical streak
    const labEntries = compacted.filter((e) => e.isContinuousLab);
    const labOrders = labEntries.map((e) => e.periodOrder).sort((a, b) => a - b);
    let streak = 0;
    let prev = null;
    for (const o of labOrders) {
      if (prev !== null && o === prev + 1) streak++;
      else streak = 1;
      assert.ok(streak <= 2, `Rule 4 violated: practical streak is ${streak}`);
      prev = o;
    }
  });

  test('6. Optimizer logic: Respects external faculty and room busy constraints during compaction', () => {
    const p1 = testPeriods[0];
    const p2 = testPeriods[1];
    const p3 = testPeriods[2];
    const p4 = testPeriods[3];

    // External occupancy: Faculty A is busy at P1 on Friday in another class
    const externalOccupancy = {
      facultyBusy: new Set([`Friday|${p1._id.toString()}|${testFacultyA._id.toString()}`]),
      roomBusy: new Set(),
      sectionBusy: new Set()
    };

    // Class has Theory (Faculty A) at P3, and Theory 2 (Faculty B) at P4
    const entries = [
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Friday',
        period: p3._id,
        periodOrder: 3,
        subject: testTheorySub1._id,
        faculty: testFacultyA._id,
        roomId: testClassroom._id,
        roomType: 'Classroom',
        isContinuousLab: false
      },
      {
        _id: new mongoose.Types.ObjectId(),
        day: 'Friday',
        period: p4._id,
        periodOrder: 4,
        subject: testTheorySub2._id,
        faculty: testFacultyB._id,
        roomId: testClassroom._id,
        roomType: 'Classroom',
        isContinuousLab: false
      }
    ];

    const compacted = optimizeScheduleCompactness({
      entries,
      sortedPeriods: testPeriods,
      workingDays: ['Friday'],
      baseOccupancy: externalOccupancy
    });

    // Verify Faculty A was NOT placed in P1 (since Faculty A is busy at P1)
    const facAEntry = compacted.find((e) => e.faculty.toString() === testFacultyA._id.toString());
    assert.notStrictEqual(facAEntry.periodOrder, 1, 'Faculty A must not be scheduled at P1 due to external conflict');

    // But overall schedule is compacted as far left as permitted
    const orders = compacted.map((e) => e.periodOrder).sort((a, b) => a - b);
    // Can Faculty B take P1 and Faculty A take P2?
    // If Faculty B is free at P1, Faculty B moves to P1, Faculty A to P2 -> [1, 2]!
    if (facAEntry.periodOrder === 2) {
      assert.deepStrictEqual(orders, [1, 2], 'Permutation places Faculty B at P1 and Faculty A at P2 safely');
    } else {
      // Or if [2, 3]
      assert.ok(orders[0] <= 2);
    }
  });

  test('7. End-to-end Generator: Generates compact, gap-free timetable starting from earliest period (P1)', async () => {
    // Configure faculty assignments for testSection
    await FacultyAssignment.create([
      {
        semester: testSemester._id,
        section: testSection._id,
        subject: testTheorySub1._id,
        faculty: testFacultyA._id,
        subjectType: 'Theory',
        credits: 4,
        weeklySessions: 4,
        periodsPerSession: 1,
        status: 'ACTIVE'
      },
      {
        semester: testSemester._id,
        section: testSection._id,
        subject: testTheorySub2._id,
        faculty: testFacultyB._id,
        subjectType: 'Theory',
        credits: 3,
        weeklySessions: 3,
        periodsPerSession: 1,
        status: 'ACTIVE'
      },
      {
        semester: testSemester._id,
        section: testSection._id,
        subject: testLabSub._id,
        faculty: testFacultyB._id,
        subjectType: 'Practical',
        credits: 4,
        weeklySessions: 2,
        periodsPerSession: 2,
        status: 'ACTIVE'
      }
    ]);

    const result = await generateTimetableForSection({
      semesterId: testSemester._id,
      sectionId: testSection._id,
      customWorkingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
    });

    assert.strictEqual(result.success, true, `Generator should succeed: ${result.reason}`);
    assert.ok(result.draftEntries && result.draftEntries.length > 0);

    // Group draft entries by day
    const entriesByDay = {};
    for (const e of result.draftEntries) {
      if (!entriesByDay[e.day]) entriesByDay[e.day] = [];
      entriesByDay[e.day].push(e);
    }

    // Inspect each day:
    // 1. Must start from P1 (order 1)
    // 2. Must be contiguous without any internal gaps
    for (const day in entriesByDay) {
      const orders = entriesByDay[day]
        .map((e) => e.periodOrder || e.period?.order || 1)
        .sort((a, b) => a - b);

      assert.strictEqual(
        orders[0],
        1,
        `Daily schedule on ${day} must start at P1 (order 1), but started at P${orders[0]}`
      );

      // Verify no gaps between occupied periods: orders must be exactly [1, 2, ..., N]
      for (let i = 0; i < orders.length; i++) {
        assert.strictEqual(
          orders[i],
          i + 1,
          `Gap detected on ${day}: expected period order ${i + 1} but found ${orders[i]}. Orders: [${orders.join(', ')}]`
        );
      }
    }

    // Verify total gaps across working days is 0
    const gapReport = inspectDailyScheduleGaps(
      result.draftEntries,
      testPeriods,
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
    );

    assert.strictEqual(gapReport.isGapFree, true, 'Entire timetable must be gap-free');
    assert.strictEqual(gapReport.totalGaps, 0);
    assert.strictEqual(gapReport.leadingGaps, 0);
    assert.strictEqual(gapReport.internalGaps, 0);

    // Quality metrics check
    assert.ok(result.qualityMetrics.optimizationScore >= 80, `Optimization score should be >= 80, got ${result.qualityMetrics.optimizationScore}`);
  });

  test('8. Draft Validation: validateDraftSchedule includes scheduleCompactness audit and detects zero conflicts', async () => {
    const genResult = await generateTimetableForSection({
      semesterId: testSemester._id,
      sectionId: testSection._id,
      customWorkingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']
    });

    assert.strictEqual(genResult.success, true);

    const valResult = await validateDraftSchedule({
      draftEntries: genResult.draftEntries,
      semesterId: testSemester._id,
      sectionId: testSection._id,
      savedTimetables: []
    });

    assert.strictEqual(valResult.isValid, true, `Draft should be valid: ${valResult.summary}`);
    assert.strictEqual(valResult.hasConflicts, false);
    assert.strictEqual(valResult.conflicts.length, 0);
    assert.ok(valResult.scheduleCompactness, 'scheduleCompactness audit should be present');
    assert.strictEqual(valResult.scheduleCompactness.isGapFree, true);
    assert.strictEqual(valResult.scheduleCompactness.totalGaps, 0);
  });
});
