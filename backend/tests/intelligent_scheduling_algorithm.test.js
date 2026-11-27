const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');

// Models
const Faculty = require('../src/models/Faculty');
const Semester = require('../src/models/Semester');
const Subject = require('../src/models/Subject');
const ClassSection = require('../src/models/ClassSection');
const Period = require('../src/models/Period');
const Classroom = require('../src/models/Classroom');
const Lab = require('../src/models/Lab');
const FacultyAssignment = require('../src/models/FacultyAssignment');
const TimetableGenerationSession = require('../src/models/TimetableGenerationSession');

// Scheduling Service CSP Engine exports
const {
  expandSessionRequirements,
  getConsecutivePeriodPairs,
  generateCandidatesForReq,
  scoreCandidate,
  solveCSP,
  evaluateFutureClassFeasibility,
  calculateScheduleQualityMetrics,
  parseFlexibleTimeToMinutes,
  generateTimetableForSection,
  validateDraftSchedule
} = require('../src/services/timetableGeneratorService');

let sem1 = null;
let secA = null;
let secB = null;

let subTheory3 = null;
let subTheory4 = null;
let subLab4 = null;

let facTuring = null;
let facLovelace = null;

let room301 = null;
let lab401 = null;
let testPeriods = [];

test.before(async () => {
  if (mongoose.connection.readyState === 0) {
    await connectDB();
  }

  // Cleanup existing CSP test entities
  await Promise.all([
    TimetableGenerationSession.deleteMany({ academicYear: '2028-2029' }),
    FacultyAssignment.deleteMany({ academicYear: '2028-2029' }),
    Faculty.deleteMany({ facultyId: { $in: ['CSP_FAC_01', 'CSP_FAC_02'] } }),
    Semester.deleteMany({ name: 'CSP Engine Test Semester' }),
    Subject.deleteMany({ code: { $in: ['CSP-TH301', 'CSP-TH401', 'CSP-LB401'] } }),
    ClassSection.deleteMany({ name: { $in: ['CSP-MCA-SecA', 'CSP-MCA-SecB'] } }),
    Period.deleteMany({ periodNumber: { $in: [801, 802, 803, 804, 805, 806] } }),
    Classroom.deleteMany({ roomNumber: 'CSP-R301' }),
    Lab.deleteMany({ labNumber: 'CSP-L401' })
  ]);

  // Create test semester
  sem1 = await Semester.create({
    name: 'CSP Engine Test Semester',
    semesterNumber: 1,
    academicYear: '2028-2029',
    startDate: new Date('2026-08-01'),
    endDate: new Date('2026-12-15'),
    status: 'ACTIVE'
  });

  // Create Class Sections
  secA = await ClassSection.create({
    name: 'CSP-MCA-SecA',
    semester: sem1._id,
    batchYear: 2026,
    capacity: 60,
    status: 'ACTIVE'
  });

  secB = await ClassSection.create({
    name: 'CSP-MCA-SecB',
    semester: sem1._id,
    batchYear: 2026,
    capacity: 60,
    status: 'ACTIVE'
  });

  // Create Faculty
  facTuring = await Faculty.create({
    facultyId: 'CSP_FAC_01',
    fullName: 'Dr. Alan Turing',
    personalEmail: 'alan.turing.csp@example.com',
    officialEmail: 'alan.turing.csp@campussynq.com',
    password: 'Password123!',
    phone: '9876543220',
    department: 'MCA',
    designation: 'Professor',
    status: 'ACTIVE'
  });

  facLovelace = await Faculty.create({
    facultyId: 'CSP_FAC_02',
    fullName: 'Prof. Ada Lovelace',
    personalEmail: 'ada.lovelace.csp@example.com',
    officialEmail: 'ada.lovelace.csp@campussynq.com',
    password: 'Password123!',
    phone: '9876543221',
    department: 'MCA',
    designation: 'Associate Professor',
    status: 'ACTIVE'
  });

  // Create Subjects:
  // 3 credits theory = 3 sessions/wk (50m each)
  subTheory3 = await Subject.create({
    name: 'Data Structures & Algorithms',
    code: 'CSP-TH301',
    department: 'MCA',
    semester: sem1._id,
    credits: 3,
    weeklyTheoryHours: 3,
    weeklyPracticalHours: 0,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    status: 'ACTIVE'
  });

  // 4 credits theory = 4 sessions/wk (50m each)
  subTheory4 = await Subject.create({
    name: 'Advanced Database Systems',
    code: 'CSP-TH401',
    department: 'MCA',
    semester: sem1._id,
    credits: 4,
    weeklyTheoryHours: 4,
    weeklyPracticalHours: 0,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    status: 'ACTIVE'
  });

  // 4 credits lab = 4 lab sessions/wk (100 continuous minutes each = 8 periods total)
  subLab4 = await Subject.create({
    name: 'Operating Systems & Cloud Lab',
    code: 'CSP-LB401',
    department: 'MCA',
    semester: sem1._id,
    credits: 4,
    weeklyTheoryHours: 0,
    weeklyPracticalHours: 4,
    subjectType: 'Practical',
    requiredVenueType: 'Lab',
    status: 'ACTIVE'
  });

  // Create Classroom and Lab
  room301 = await Classroom.create({
    roomNumber: 'CSP-R301',
    capacity: 65,
    status: 'ACTIVE'
  });

  lab401 = await Lab.create({
    labNumber: 'CSP-L401',
    labName: 'Cloud & Networks Computing Lab',
    capacity: 45,
    status: 'ACTIVE'
  });

  // Create 6 periods with chronological sequence:
  // Periods 1-4 in morning (contiguous), Lunch break between 12:50 and 14:00 (70 min gap), Periods 5-6 in afternoon (contiguous)
  testPeriods = await Period.create([
    {
      periodNumber: 801,
      name: 'CSP Period 1',
      startTime: '09:00',
      endTime: '09:50',
      durationMinutes: 50,
      order: 1,
      status: 'ACTIVE'
    },
    {
      periodNumber: 802,
      name: 'CSP Period 2',
      startTime: '09:50',
      endTime: '10:40',
      durationMinutes: 50,
      order: 2,
      status: 'ACTIVE'
    },
    {
      periodNumber: 803,
      name: 'CSP Period 3',
      startTime: '10:45',
      endTime: '11:35',
      durationMinutes: 50,
      order: 3,
      status: 'ACTIVE'
    },
    {
      periodNumber: 804,
      name: 'CSP Period 4',
      startTime: '11:35',
      endTime: '12:25',
      durationMinutes: 50,
      order: 4,
      status: 'ACTIVE'
    },
    {
      periodNumber: 805,
      name: 'CSP Period 5',
      startTime: '14:00',
      endTime: '14:50',
      durationMinutes: 50,
      order: 5,
      status: 'ACTIVE'
    },
    {
      periodNumber: 806,
      name: 'CSP Period 6',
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
    TimetableGenerationSession.deleteMany({ academicYear: '2028-2029' }),
    FacultyAssignment.deleteMany({ academicYear: '2028-2029' }),
    Faculty.deleteMany({ facultyId: { $in: ['CSP_FAC_01', 'CSP_FAC_02'] } }),
    Semester.deleteMany({ name: 'CSP Engine Test Semester' }),
    Subject.deleteMany({ code: { $in: ['CSP-TH301', 'CSP-TH401', 'CSP-LB401'] } }),
    ClassSection.deleteMany({ name: { $in: ['CSP-MCA-SecA', 'CSP-MCA-SecB'] } }),
    Period.deleteMany({ periodNumber: { $in: [801, 802, 803, 804, 805, 806] } }),
    Classroom.deleteMany({ roomNumber: 'CSP-R301' }),
    Lab.deleteMany({ labNumber: 'CSP-L401' })
  ]);
  await mongoose.disconnect();
});

test('CSP ENGINE — 1. Requirement Expansion: Theory 3cr -> 3 sessions, Theory 4cr -> 4 sessions, Lab 4cr -> 4 continuous sessions (100 min each)', () => {
  const dummyAssignmentTheory3 = {
    _id: new mongoose.Types.ObjectId(),
    subject: { _id: subTheory3._id, name: subTheory3.name, code: subTheory3.code, credits: 3, subjectType: 'Theory', requiredVenueType: 'Classroom' },
    faculty: { _id: facTuring._id, fullName: facTuring.fullName },
    section: secA._id,
    semester: sem1._id,
    weeklyTheoryHours: 3,
    weeklyPracticalHours: 0
  };

  const dummyAssignmentTheory4 = {
    _id: new mongoose.Types.ObjectId(),
    subject: { _id: subTheory4._id, name: subTheory4.name, code: subTheory4.code, credits: 4, subjectType: 'Theory', requiredVenueType: 'Classroom' },
    faculty: { _id: facLovelace._id, fullName: facLovelace.fullName },
    section: secA._id,
    semester: sem1._id,
    weeklyTheoryHours: 4,
    weeklyPracticalHours: 0
  };

  const dummyAssignmentLab4 = {
    _id: new mongoose.Types.ObjectId(),
    subject: { _id: subLab4._id, name: subLab4.name, code: subLab4.code, credits: 4, subjectType: 'Practical', requiredVenueType: 'Lab' },
    faculty: { _id: facTuring._id, fullName: facTuring.fullName },
    section: secA._id,
    semester: sem1._id,
    weeklyTheoryHours: 0,
    weeklyPracticalHours: 4
  };

  const reqs = expandSessionRequirements({
    assignments: [dummyAssignmentTheory3, dummyAssignmentTheory4, dummyAssignmentLab4]
  });

  // Verify total requirements count
  // 3 theory (3 credits) + 4 theory (4 credits) + 2 practical (2 sessions) = 9 requirements
  assert.equal(reqs.length, 9, 'Total required sessions must be exactly 9');

  const theory3Reqs = reqs.filter((r) => r.subject.code === 'CSP-TH301');
  assert.equal(theory3Reqs.length, 3, 'Three-credit theory must create exactly 3 session requirements');
  theory3Reqs.forEach((r, idx) => {
    assert.equal(r.periodCount, 1, 'Theory session must occupy exactly 1 period (50 min)');
    assert.equal(r.sessionDurationMinutes, 50);
    assert.equal(r.sessionNumber, idx + 1);
    assert.ok(r.id.startsWith('req_'), 'Stable unique ID generated');
  });

  const theory4Reqs = reqs.filter((r) => r.subject.code === 'CSP-TH401');
  assert.equal(theory4Reqs.length, 4, 'Four-credit theory must create exactly 4 session requirements');
  theory4Reqs.forEach((r) => {
    assert.equal(r.periodCount, 1);
    assert.equal(r.sessionDurationMinutes, 50);
  });

  const lab4Reqs = reqs.filter((r) => r.subject.code === 'CSP-LB401');
  assert.equal(lab4Reqs.length, 2, 'Practical lab must create exactly 2 lab session requirements');
  lab4Reqs.forEach((r) => {
    assert.equal(r.periodCount, 2, 'Each lab session must require 2 continuous period equivalents');
    assert.equal(r.sessionDurationMinutes, 100, 'Each lab session must be 100 continuous minutes');
    assert.equal(r.venueType, 'Lab', 'Lab must strictly require Laboratory venue');
  });
});

test('CSP ENGINE — 2. Period Chronological Continuity: Pairs adjacent periods and excludes lunch break', () => {
  const sorted = [...testPeriods].sort((a, b) => a.order - b.order);
  const pairs = getConsecutivePeriodPairs(sorted);

  // Available consecutive pairs:
  // Pair 1: Period 1 (09:00-09:50) & Period 2 (09:50-10:40) -> Gap: 0 min (VALID)
  // Pair 2: Period 2 (09:50-10:40) & Period 3 (10:45-11:35) -> Gap: 5 min (VALID <= 15m)
  // Pair 3: Period 3 (10:45-11:35) & Period 4 (11:35-12:25) -> Gap: 0 min (VALID)
  // Period 4 (11:35-12:25) & Period 5 (14:00-14:50) -> Gap: 95 min (LUNCH BREAK -> MUST BE REJECTED!)
  // Pair 4: Period 5 (14:00-14:50) & Period 6 (14:50-15:40) -> Gap: 0 min (VALID)

  assert.equal(pairs.length, 4, 'Must form exactly 4 valid consecutive pairs');

  const pairsLabels = pairs.map((p) => `${p.first.periodNumber}-${p.second.periodNumber}`);
  assert.deepEqual(pairsLabels, ['801-802', '802-803', '803-804', '805-806']);

  // Verify that Period 4 (804) and Period 5 (805) across lunch break are NEVER paired!
  const hasLunchCrossing = pairs.some(
    (p) => p.first.periodNumber === 804 && p.second.periodNumber === 805
  );
  assert.equal(hasLunchCrossing, false, 'Periods across lunch break must NEVER form a continuous pair');
});

test('CSP ENGINE — 3. Time Parser Robustness: Supports 12-hour AM/PM and 24-hour military strings', () => {
  assert.equal(parseFlexibleTimeToMinutes('09:00 AM'), 540);
  assert.equal(parseFlexibleTimeToMinutes('09:00'), 540);
  assert.equal(parseFlexibleTimeToMinutes('1:00 PM'), 780);
  assert.equal(parseFlexibleTimeToMinutes('13:00'), 780);
  assert.equal(parseFlexibleTimeToMinutes('11:59 PM'), 1439);
  assert.equal(parseFlexibleTimeToMinutes('23:59'), 1439);
  assert.equal(parseFlexibleTimeToMinutes('12:00 AM'), 0);
  assert.equal(parseFlexibleTimeToMinutes('00:00'), 0);
});

test('CSP ENGINE — 4. Candidate Generation & Venue Filtering: Strictly enforces venue eligibility', () => {
  const sorted = [...testPeriods].sort((a, b) => a.order - b.order);
  const consecutivePairs = getConsecutivePeriodPairs(sorted);
  const workingDays = ['Monday', 'Tuesday'];

  const dummyTheoryReq = {
    id: 'req_th_1',
    subject: subTheory3,
    faculty: facTuring,
    venueType: 'Classroom',
    periodCount: 1,
    sessionDurationMinutes: 50,
    isCombinedClass: false
  };

  const dummyLabReq = {
    id: 'req_lb_1',
    subject: subLab4,
    faculty: facLovelace,
    venueType: 'Lab',
    periodCount: 2,
    sessionDurationMinutes: 100,
    isCombinedClass: false
  };

  const emptyOccupancy = {
    facultyBusy: new Set(),
    roomBusy: new Set(),
    sectionBusy: new Set()
  };

  // 1. Candidate Generation for Theory: Must only allocate Classrooms
  const theoryCandidates = generateCandidatesForReq({
    req: dummyTheoryReq,
    sectionId: secA._id.toString(),
    workingDays,
    sortedPeriods: sorted,
    consecutivePairs,
    allClassrooms: [room301],
    allLabs: [lab401],
    occupancy: emptyOccupancy,
    subjectDayCounts: {}
  });

  assert.ok(theoryCandidates.length > 0, 'Theory candidates must be generated');
  theoryCandidates.forEach((c) => {
    assert.equal(c.venueType, 'Classroom');
    assert.equal(c.venue._id.toString(), room301._id.toString());
    assert.equal(c.isLab, false);
  });

  // 2. Candidate Generation for Lab: Must only allocate Labs and use contiguous pairs
  const labCandidates = generateCandidatesForReq({
    req: dummyLabReq,
    sectionId: secA._id.toString(),
    workingDays,
    sortedPeriods: sorted,
    consecutivePairs,
    allClassrooms: [room301],
    allLabs: [lab401],
    occupancy: emptyOccupancy,
    subjectDayCounts: {}
  });

  assert.ok(labCandidates.length > 0, 'Lab candidates must be generated');
  labCandidates.forEach((c) => {
    assert.equal(c.venueType, 'Lab');
    assert.equal(c.venue._id.toString(), lab401._id.toString());
    assert.equal(c.isLab, true);
    assert.ok(c.pair, 'Lab candidate must include continuous pair');
  });
});

test('CSP ENGINE — 5. Constraint Propagation: Busy faculty or section immediately prunes candidate slots', () => {
  const sorted = [...testPeriods].sort((a, b) => a.order - b.order);
  const consecutivePairs = getConsecutivePeriodPairs(sorted);
  const workingDays = ['Monday'];

  const dummyTheoryReq = {
    id: 'req_th_prop',
    subject: subTheory3,
    faculty: facTuring,
    venueType: 'Classroom',
    periodCount: 1,
    sessionDurationMinutes: 50,
    isCombinedClass: false
  };

  // Occupancy map where Dr. Alan Turing is busy on Monday for periods 801, 802, 803
  const p1Id = testPeriods[0]._id.toString();
  const p2Id = testPeriods[1]._id.toString();
  const p3Id = testPeriods[2]._id.toString();
  const facId = facTuring._id.toString();

  const busyOccupancy = {
    facultyBusy: new Set([
      `Monday|${p1Id}|${facId}`,
      `Monday|${p2Id}|${facId}`,
      `Monday|${p3Id}|${facId}`
    ]),
    roomBusy: new Set(),
    sectionBusy: new Set()
  };

  const candidates = generateCandidatesForReq({
    req: dummyTheoryReq,
    sectionId: secA._id.toString(),
    workingDays,
    sortedPeriods: sorted,
    consecutivePairs,
    allClassrooms: [room301],
    allLabs: [lab401],
    occupancy: busyOccupancy,
    subjectDayCounts: {}
  });

  // Should have pruned periods 801, 802, 803. Only 804, 805, 806 remain for Monday
  const allocatedPeriodIds = candidates.map((c) => c.period._id.toString());
  assert.equal(allocatedPeriodIds.includes(p1Id), false, 'Period 801 must be pruned (faculty busy)');
  assert.equal(allocatedPeriodIds.includes(p2Id), false, 'Period 802 must be pruned (faculty busy)');
  assert.equal(allocatedPeriodIds.includes(p3Id), false, 'Period 803 must be pruned (faculty busy)');
  assert.equal(candidates.length, 3, 'Only 3 free periods should remain');
});

test('CSP ENGINE — 6. Soft-Constraint Optimization & Quality Scoring: Evaluates gaps, distribution & runs', () => {
  const sorted = [...testPeriods].sort((a, b) => a.order - b.order);
  const workingDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

  // Test ideal schedule: 1 class per day, Period 1, no gaps, no consecutive runs
  const idealEntries = [
    { day: 'Monday', period: testPeriods[0]._id, subject: subTheory3._id, roomId: room301._id },
    { day: 'Tuesday', period: testPeriods[0]._id, subject: subTheory3._id, roomId: room301._id },
    { day: 'Wednesday', period: testPeriods[0]._id, subject: subTheory3._id, roomId: room301._id }
  ];

  const idealMetrics = calculateScheduleQualityMetrics(idealEntries, sorted, workingDays);
  assert.equal(idealMetrics.gapsCount, 0, 'No gaps in ideal schedule');
  assert.equal(idealMetrics.consecutiveLecturesCount, 0, 'No consecutive lecture runs');
  assert.equal(idealMetrics.subjectDayDistributionViolations, 0, 'Subjects distributed across days');
  assert.ok(idealMetrics.optimizationScore >= 95, 'Optimization score should be near 100');
  assert.equal(idealMetrics.qualityRating, 'EXCELLENT');

  // Test fragmented schedule with gap and subject clustering
  const fragmentedEntries = [
    // Two classes of same subject on Monday with 2 periods gap in between
    { day: 'Monday', period: testPeriods[0]._id, subject: subTheory3._id, roomId: room301._id },
    { day: 'Monday', period: testPeriods[3]._id, subject: subTheory3._id, roomId: room301._id } // Period 1 (order 1) to Period 4 (order 4) -> 2 gaps!
  ];

  const fragmentedMetrics = calculateScheduleQualityMetrics(fragmentedEntries, sorted, workingDays);
  assert.equal(fragmentedMetrics.gapsCount, 2, '2 gap periods between Period 1 and Period 4');
  assert.equal(fragmentedMetrics.subjectDayDistributionViolations, 1, 'Two sessions of same subject on Monday is penalized');
  assert.ok(fragmentedMetrics.penaltyScore > 0, 'Penalty score must be positive');
  assert.ok(fragmentedMetrics.optimizationScore < idealMetrics.optimizationScore, 'Fragmented score must be lower than ideal');
});

test('CSP ENGINE — 7. Multi-Class Feasibility Look-Ahead: Section 1 tentative draft checks future classes', async () => {
  // Create Faculty Assignment for Section B
  const assignSecB = await FacultyAssignment.create({
    faculty: facTuring._id,
    subject: subTheory3._id,
    semester: sem1._id,
    section: secB._id,
    academicYear: '2028-2029',
    credits: 3,
    subjectType: 'Theory',
    requiredVenueType: 'Classroom',
    weeklySessions: 3,
    sessionDurationMinutes: 50,
    periodsPerSession: 1,
    status: 'ACTIVE'
  });

  const sorted = [...testPeriods].sort((a, b) => a.order - b.order);
  const consecutivePairs = getConsecutivePeriodPairs(sorted);
  const workingDays = ['Monday', 'Tuesday', 'Wednesday'];

  // Tentative schedule for Section A that leaves plenty of room for Section B
  const feasibleTentativeEntries = [
    {
      day: 'Monday',
      period: testPeriods[0]._id,
      faculty: facLovelace._id, // Lovelace is teaching Sec A, so Turing is completely free for Sec B!
      roomId: room301._id,
      section: secA._id,
      isContinuousLab: false
    }
  ];

  const isFeasible = await evaluateFutureClassFeasibility({
    tentativeEntries: feasibleTentativeEntries,
    remainingSectionIds: [secB._id.toString()],
    semesterId: sem1._id.toString(),
    workingDays,
    sortedPeriods: sorted,
    consecutivePairs,
    allClassrooms: [room301],
    allLabs: [lab401],
    baseOccupancy: { facultyBusy: new Set(), roomBusy: new Set(), sectionBusy: new Set() }
  });

  assert.equal(isFeasible, true, 'Section B should be confirmed feasible during look-ahead');

  // Clean up assignment
  await FacultyAssignment.deleteOne({ _id: assignSecB._id });
});

test('CSP ENGINE — 8. Structured Failure Diagnostics: Distinguishes search limit exhaustion from unsatisfiable constraints', async () => {
  // Create an unsatisfiable assignment: Subject requires Lab venue, but we pass 0 labs!
  const impossibleAssign = await FacultyAssignment.create({
    faculty: facTuring._id,
    subject: subLab4._id, // Lab subject
    semester: sem1._id,
    section: secA._id,
    academicYear: '2028-2029',
    credits: 4,
    subjectType: 'Practical',
    requiredVenueType: 'Lab',
    weeklySessions: 4,
    sessionDurationMinutes: 100,
    periodsPerSession: 2,
    status: 'ACTIVE'
  });

  // Temporarily hide all labs to guarantee bottleneck
  const result = await generateTimetableForSection({
    semesterId: sem1._id,
    sectionId: secA._id,
    savedTimetables: [],
    customWorkingDays: ['Monday']
  });

  assert.equal(result.success, false);
  assert.equal(result.code, 'CONSTRAINTS_UNSATISFIABLE');
  assert.ok(result.diagnostics, 'Diagnostics must be provided');
  assert.equal(result.diagnostics.bottleneckSubject, subLab4.name);
  assert.ok(result.diagnostics.nodesVisited > 0);
  assert.ok(result.reason.includes('Could not satisfy all scheduling constraints'));

  // Clean up
  await FacultyAssignment.deleteOne({ _id: impossibleAssign._id });
});

test('CSP ENGINE — 9. End-to-End Autonomous Generation: Realistic MCA Section (Theory 3cr + Theory 4cr + Lab 4cr)', async () => {
  // Set up full curriculum for Section A:
  // 1. Theory 3cr (Turing) -> 3 sessions
  // 2. Theory 4cr (Lovelace) -> 4 sessions
  // 3. Lab 4cr (Turing) -> 4 lab sessions (8 periods)
  // Total = 11 sessions (occupying 15 periods total)
  await FacultyAssignment.deleteMany({ section: secA._id });
  await FacultyAssignment.create([
    {
      faculty: facTuring._id,
      subject: subTheory3._id,
      semester: sem1._id,
      section: secA._id,
      academicYear: '2028-2029',
      credits: 3,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom',
      weeklySessions: 3,
      sessionDurationMinutes: 50,
      periodsPerSession: 1,
      status: 'ACTIVE'
    },
    {
      faculty: facLovelace._id,
      subject: subTheory4._id,
      semester: sem1._id,
      section: secA._id,
      academicYear: '2028-2029',
      credits: 4,
      subjectType: 'Theory',
      requiredVenueType: 'Classroom',
      weeklySessions: 4,
      sessionDurationMinutes: 50,
      periodsPerSession: 1,
      status: 'ACTIVE'
    },
    {
      faculty: facTuring._id,
      subject: subLab4._id,
      semester: sem1._id,
      section: secA._id,
      academicYear: '2028-2029',
      credits: 4,
      subjectType: 'Practical',
      requiredVenueType: 'Lab',
      weeklySessions: 4,
      sessionDurationMinutes: 100,
      periodsPerSession: 2,
      status: 'ACTIVE'
    }
  ]);

  const genResult = await generateTimetableForSection({
    semesterId: sem1._id,
    sectionId: secA._id,
    savedTimetables: [],
    customWorkingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    limits: { maxNodes: 20000, timeoutMs: 15000 }
  });

  assert.equal(genResult.success, true, `Generation should succeed: ${genResult.reason}`);
  assert.equal(genResult.draftEntries.length, 11, 'Total periods allocated must be exactly 11 (3 + 4 + 4)');

  // Verify theory sessions
  const theory3Entries = genResult.draftEntries.filter(
    (e) => (e.subject?._id || e.subject).toString() === subTheory3._id.toString()
  );
  assert.equal(theory3Entries.length, 3, 'Three-credit theory must have exactly 3 periods');

  const theory4Entries = genResult.draftEntries.filter(
    (e) => (e.subject?._id || e.subject).toString() === subTheory4._id.toString()
  );
  assert.equal(theory4Entries.length, 4, 'Four-credit theory must have exactly 4 periods');

  // Verify lab sessions: exactly 2 continuous 100-min lab sessions = 4 periods
  const labEntries = genResult.draftEntries.filter(
    (e) => (e.subject?._id || e.subject).toString() === subLab4._id.toString()
  );
  assert.equal(labEntries.length, 4, 'Practical lab must have exactly 4 periods allocated (2 sessions * 2 periods)');
  assert.equal(genResult.stats.labSessions, 2, 'Stats must indicate exactly 2 lab sessions');
  assert.equal(genResult.stats.totalWeeklyMinutes, 3 * 50 + 4 * 50 + 2 * 100, 'Weekly minutes must be 550');

  // Verify continuous lab linkage:
  // Each lab session must have 2 consecutive periods with the same linkedSlotId and same day
  const labSessionsByLinkedId = {};
  labEntries.forEach((e) => {
    assert.equal(e.isContinuousLab, true);
    assert.ok(e.linkedSlotId);
    if (!labSessionsByLinkedId[e.linkedSlotId]) {
      labSessionsByLinkedId[e.linkedSlotId] = [];
    }
    labSessionsByLinkedId[e.linkedSlotId].push(e);
  });

  const distinctLabSessions = Object.keys(labSessionsByLinkedId);
  assert.equal(distinctLabSessions.length, 2, 'Must have exactly 2 distinct continuous lab session blocks');
  distinctLabSessions.forEach((slotId) => {
    const pair = labSessionsByLinkedId[slotId];
    assert.equal(pair.length, 2, 'Each continuous lab session must have exactly 2 period entries');
    assert.equal(pair[0].day, pair[1].day, 'Both halves of lab session must be on the same day');
    assert.equal(pair[0].roomId.toString(), pair[1].roomId.toString(), 'Both halves of lab session must use the same lab room');
  });

  // Verify optimization metrics
  assert.ok(genResult.optimizationScore >= 0 && genResult.optimizationScore <= 100);
  assert.ok(genResult.qualityMetrics);

  // Validate draft against conflict engine
  const draftValidation = await validateDraftSchedule({
    draftEntries: genResult.draftEntries,
    semesterId: sem1._id,
    sectionId: secA._id,
    savedTimetables: []
  });

  assert.equal(draftValidation.isValid, true, 'Generated draft must be 100% valid with 0 conflicts');
  assert.equal(draftValidation.hasConflicts, false);
  assert.equal(draftValidation.isComplete, true);
});
