const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const Semester = require('../src/models/Semester');
const ClassSection = require('../src/models/ClassSection');
const Faculty = require('../src/models/Faculty');
const Subject = require('../src/models/Subject');
const FacultyAssignment = require('../src/models/FacultyAssignment');
const Period = require('../src/models/Period');
const Classroom = require('../src/models/Classroom');
const Lab = require('../src/models/Lab');
const Admin = require('../src/models/Admin');
const TimetableGenerationSession = require('../src/models/TimetableGenerationSession');

test('Campus Synq — Fix Complete Weekly Generation & MCA C Error Verification', async (t) => {
  let adminToken;
  let sem3;
  let secMscCS;
  let secMscDS;
  let secMcaC;
  let facRavi;
  let facStephen;
  let facSatheesh;

  t.before(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/CSV2');
    }

    // 1. Authenticate Admin
    let admin = await Admin.findOne({ email: 'admin@campussynq.com' });
    if (!admin) {
      admin = new Admin({
        fullName: 'Master Scheduler Admin',
        email: 'admin@campussynq.com',
        password: 'Password123'
      });
      await admin.save();
    }

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@campussynq.com', password: 'Password123' });
    assert.equal(loginRes.status, 200);
    adminToken = loginRes.body.data.token;

    // 2. Fetch Semester III and its sections
    sem3 = await Semester.findOne({ name: 'semester III' });
    assert.ok(sem3, 'semester III must exist in database');

    secMscCS = await ClassSection.findOne({ name: 'MSc CS', semester: sem3._id });
    secMscDS = await ClassSection.findOne({ name: 'MSc DS', semester: sem3._id });
    secMcaC = await ClassSection.findOne({ name: 'MCA C', semester: sem3._id });

    assert.ok(secMscCS, 'MSc CS section must exist');
    assert.ok(secMcaC, 'MCA C section must exist');

    // Fetch active faculty
    facRavi = await Faculty.findOne({ fullName: 'Prof. Ravi' });
    facStephen = await Faculty.findOne({ fullName: /Stephen Deepak/i });
    facSatheesh = await Faculty.findOne({ fullName: /Satheesh Kumar/i });
  });

  await t.test('1. Sourced Scope & Downstream Isolation: Generating MSc CS succeeds without failing on unconfigured MCA C', async () => {
    // Delete any previous generation session for sem3 to test fresh creation
    await TimetableGenerationSession.deleteMany({ semester: sem3._id });
    // Ensure MCA C has no assignments in this test to test downstream unconfigured isolation
    await FacultyAssignment.deleteMany({ section: secMcaC._id });

    // Set up MSc CS with a standard valid 19-period curriculum (4 subjects: 3 theory + 1 lab)
    await FacultyAssignment.deleteMany({ section: secMscCS._id });
    const subCBT = await Subject.findOne({ name: 'Component Based Technology', semester: sem3._id });
    const subOE = await Subject.findOne({ name: 'Open Elective', semester: sem3._id });
    const subRM = await Subject.findOne({ name: 'Research Methodology', semester: sem3._id });
    const subCBTPractical = await Subject.findOne({ name: 'Component Based Technology Practical', semester: sem3._id });

    if (subCBT && subOE && subCBTPractical) {
      await FacultyAssignment.create([
        {
          faculty: facSatheesh._id,
          subject: subCBT._id,
          semester: sem3._id,
          section: secMscCS._id,
          credits: 4,
          subjectType: 'Theory',
          requiredVenueType: 'Classroom',
          weeklySessions: 4
        },
        {
          faculty: facStephen._id,
          subject: subOE._id,
          semester: sem3._id,
          section: secMscCS._id,
          credits: 3,
          subjectType: 'Theory',
          requiredVenueType: 'Classroom',
          weeklySessions: 3
        },
        ...(subRM ? [{
          faculty: facRavi._id,
          subject: subRM._id,
          semester: sem3._id,
          section: secMscCS._id,
          credits: 4,
          subjectType: 'Theory',
          requiredVenueType: 'Classroom',
          weeklySessions: 4
        }] : []),
        {
          faculty: facSatheesh._id,
          subject: subCBTPractical._id,
          semester: sem3._id,
          section: secMscCS._id,
          credits: 4,
          subjectType: 'Practical',
          requiredVenueType: 'Lab',
          weeklySessions: 4
        }
      ]);
    }

    // Request session targeting MSc CS
    const res = await request(app)
      .post('/api/v1/admin/timetable-generator/session')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYear: sem3.academicYear || '2025-2027',
        semesterId: sem3._id,
        sectionId: secMscCS._id,
        orderedSectionIds: [secMscCS._id, secMscDS?._id, secMcaC._id].filter(Boolean),
        forceNew: true
      });

    assert.equal(res.status, 201, `Expected 201 Created but got ${res.status}: ${JSON.stringify(res.body)}`);
    assert.ok(res.body.data.session, 'Session must be created');
    const session = res.body.data.session;

    // Class 1 must be MSc CS
    assert.equal(session.sectionsQueue[0].section._id.toString(), secMscCS._id.toString());
    assert.equal(session.sectionsQueue[0].status, 'DRAFT_GENERATED');

    // Complete weekly timetable must be generated and populated in draftTimetable!
    assert.ok(session.draftTimetable.length > 0, 'draftTimetable must contain full weekly schedule');
    assert.ok(session.draftTimetable.length >= 15, `Expected >= 15 sessions for MSc CS, got ${session.draftTimetable.length}`);

    // Downstream unconfigured sections (MCA C and MSc DS) must be marked PENDING without failing the session
    const mcaCQueueItem = session.sectionsQueue.find(
      (q) => (q.section?._id || q.section).toString() === secMcaC._id.toString()
    );
    assert.ok(mcaCQueueItem);
    assert.equal(mcaCQueueItem.status, 'PENDING');
  });

  await t.test('2. Unconfigured Validation: Targeting unconfigured MCA C returns actionable NO_ASSIGNMENTS_CONFIGURED error', async () => {
    // Clean any assignments for MCA C
    await FacultyAssignment.deleteMany({ section: secMcaC._id });

    const res = await request(app)
      .post('/api/v1/admin/timetable-generator/session')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYear: sem3.academicYear || '2025-2027',
        semesterId: sem3._id,
        sectionId: secMcaC._id,
        orderedSectionIds: [secMcaC._id, secMscCS._id],
        forceNew: true
      });

    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
    assert.ok(
      res.body.message.includes("Class section 'MCA C' has no active course-faculty assignments"),
      `Expected message to include 'Class section MCA C has no active course-faculty assignments', got: ${res.body.message}`
    );
  });

  await t.test('3. End-to-End Workflow for MCA C: Configure subjects, save, and generate complete weekly timetable', async () => {
    // 1. Fetch subjects in semester III to assign to MCA C
    const subDevops = await Subject.findOne({ name: 'Devops', semester: sem3._id });
    const subOPS = await Subject.findOne({ name: 'OPS', semester: sem3._id });
    const subMLPractical = await Subject.findOne({ name: 'Machine Learning Practical', semester: sem3._id });
    const subOpenElective = await Subject.findOne({ name: 'Open Elective', semester: sem3._id });

    assert.ok(subDevops, 'Devops subject must exist in semester III');
    assert.ok(subOPS, 'OPS subject must exist in semester III');
    assert.ok(subMLPractical, 'Machine Learning Practical must exist in semester III');
    assert.ok(subOpenElective, 'Open Elective must exist in semester III');

    // 2. Configure assignments for MCA C (simulating Configure Class Subjects UI autosave/save)
    await FacultyAssignment.deleteMany({ section: secMcaC._id });

    const createAssignRes1 = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facSatheesh._id,
        subject: subDevops._id,
        semester: sem3._id,
        section: secMcaC._id,
        credits: 4,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        weeklySessions: 4
      });
    assert.equal(createAssignRes1.status, 201);

    const createAssignRes2 = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facStephen._id,
        subject: subOPS._id,
        semester: sem3._id,
        section: secMcaC._id,
        credits: 4,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        weeklySessions: 4
      });
    assert.equal(createAssignRes2.status, 201);

    const createAssignRes3 = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facRavi._id,
        subject: subOpenElective._id,
        semester: sem3._id,
        section: secMcaC._id,
        credits: 3,
        subjectType: 'Theory',
        requiredVenueType: 'Classroom',
        weeklySessions: 3
      });
    assert.equal(createAssignRes3.status, 201);

    const createAssignRes4 = await request(app)
      .post('/api/v1/admin/faculty-assignments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        faculty: facRavi._id,
        subject: subMLPractical._id,
        semester: sem3._id,
        section: secMcaC._id,
        credits: 4,
        subjectType: 'Practical',
        requiredVenueType: 'Lab',
        weeklySessions: 2
      });
    assert.equal(createAssignRes4.status, 201);

    // 3. Verify Persistence: Reload assignments for MCA C from API
    const verifyAssignmentsRes = await request(app)
      .get(`/api/v1/admin/faculty-assignments?semester=${sem3._id}&section=${secMcaC._id}`)
      .set('Authorization', `Bearer ${adminToken}`);

    assert.equal(verifyAssignmentsRes.status, 200);
    assert.equal(verifyAssignmentsRes.body.data.length, 4, 'MCA C must have exactly 4 persisted assignments');

    // 4. Generate Timetable for MCA C!
    const genSessionRes = await request(app)
      .post('/api/v1/admin/timetable-generator/session')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYear: sem3.academicYear || '2025-2027',
        semesterId: sem3._id,
        sectionId: secMcaC._id,
        orderedSectionIds: [secMcaC._id, secMscCS._id],
        forceNew: true
      });

    assert.equal(genSessionRes.status, 201, `Generation failed: ${JSON.stringify(genSessionRes.body)}`);
    const mcaSession = genSessionRes.body.data.session;
    assert.ok(mcaSession, 'Session must be returned');

    // Check Class 1 is MCA C
    assert.equal(mcaSession.sectionsQueue[0].section._id.toString(), secMcaC._id.toString());
    assert.equal(mcaSession.sectionsQueue[0].status, 'DRAFT_GENERATED');

    const draftEntries = mcaSession.draftTimetable;
    assert.ok(draftEntries && draftEntries.length > 0, 'draftTimetable must be populated');

    // 4 credits Devops (4 sessions) + 4 credits OPS (4 sessions) + 3 credits Open Elective (3 sessions)
    // + 4 credits Practical (2 sessions * 2 periods = 4 periods)
    // Total periods = 4 + 4 + 3 + 4 = 15 periods!
    assert.equal(draftEntries.length, 15, `Expected exactly 15 periods scheduled for MCA C, got ${draftEntries.length}`);

    // Check Practical blocks: exactly 2 continuous pairs (4 periods total in Lab)
    const labEntries = draftEntries.filter((e) => e.roomType === 'Lab');
    assert.equal(labEntries.length, 4);
    const linkedIds = new Set(labEntries.map((e) => e.linkedSlotId).filter(Boolean));
    assert.equal(linkedIds.size, 2, 'Must have exactly 2 continuous paired lab sessions');

    // Check Hard 6-period daily limit
    const dailyCounts = {};
    for (const e of draftEntries) {
      dailyCounts[e.day] = (dailyCounts[e.day] || 0) + 1;
    }
    for (const [day, count] of Object.entries(dailyCounts)) {
      assert.ok(count <= 6, `Day ${day} must not exceed 6 periods, got ${count}`);
    }

    // 5. Save Draft for MCA C
    const saveDraftRes = await request(app)
      .post('/api/v1/admin/timetable-generator/save-draft')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId: mcaSession._id,
        sectionId: secMcaC._id,
        draftEntries
      });
    assert.equal(saveDraftRes.status, 200);

    // 6. Save & Continue to next class (MSc CS)
    const saveAndContinueRes = await request(app)
      .post('/api/v1/admin/timetable-generator/save-and-continue')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sessionId: mcaSession._id,
        sectionId: secMcaC._id,
        draftEntries
      });

    assert.equal(saveAndContinueRes.status, 200);
    assert.equal(saveAndContinueRes.body.data.isLastClass, false);
    assert.ok(saveAndContinueRes.body.data.session.savedTimetables.some(
      (s) => (s.section?._id || s.section).toString() === secMcaC._id.toString()
    ), 'MCA C must be saved in savedTimetables reserving its slots');
  });

  t.after(async () => {
    await mongoose.disconnect();
  });
});
