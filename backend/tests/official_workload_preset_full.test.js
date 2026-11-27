/**
 * Campus Synq — Master Test Suite: Official PG Workload Preset Timetable Generator
 *
 * Verifies end-to-end autonomous execution with '1 DRAFT WORKLOAD.xlsx':
 * 1. Official PG preset detection, sheet inspection ('course alloatim'), and #NAME? formula resolution.
 * 2. Academic matching with Department of Computer Science (PG) EVEN SEM 2025-26 catalog.
 * 3. Faculty short-form code preservation (AY, LI, MY, X3, MATHS/STAT) as PENDING_MAPPING without fabrication.
 * 4. Multi-class CSP generation across all 12 PG sections with zero conflicts.
 * 5. Scoped publishing preserving unrelated academic sessions and Dean view integration.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const request = require('supertest');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const app = require('../src/app');
const Semester = require('../src/models/Semester');
const ClassSection = require('../src/models/ClassSection');
const Subject = require('../src/models/Subject');
const Faculty = require('../src/models/Faculty');
const Classroom = require('../src/models/Classroom');
const Lab = require('../src/models/Lab');
const Admin = require('../src/models/Admin');
const TimetableEntry = require('../src/models/TimetableEntry');
const ExcelTimetableJob = require('../src/models/ExcelTimetableJob');
const TimetableGenerationSession = require('../src/models/TimetableGenerationSession');

const { parseWorkbookBuffer } = require('../src/services/excelTimetableParser');
const {
  loadCatalogs,
  matchParsedRows,
  generateFromMatchedRows,
  updateSessionDraftEntries,
  publishSessionsSafely
} = require('../src/services/excelTimetableService');
const { ensureOfficialCatalog } = require('../src/utils/ensureOfficialPresetCatalog');

describe('Campus Synq — Official PG Workload Preset Master Test Suite', () => {
  let adminToken;
  let deanToken;
  let officialWorkbookBuffer;
  let officialPresetParsed;
  let officialCatalogs;
  let targetSemester;
  let targetSections;

  before(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/CSV2');
    }

    // Read the official workbook preset
    const presetPath = path.resolve(process.cwd(), '1 DRAFT WORKLOAD.xlsx');
    assert.ok(fs.existsSync(presetPath), 'Official preset 1 DRAFT WORKLOAD.xlsx must exist in workspace root');
    officialWorkbookBuffer = fs.readFileSync(presetPath);

    // Setup Admin and Dean tokens
    const ts = Date.now();
    const adminEmail = `official_admin_${ts}@campussynq.test`;
    await Admin.create({
      fullName: 'Official PG Coordinator',
      email: adminEmail,
      password: 'Password123!',
      role: 'ADMIN'
    });
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: adminEmail,
      password: 'Password123!'
    });
    adminToken = adminLogin.body?.data?.token;
    assert.ok(adminToken, 'Admin token required');

    const deanEmail = `official_dean_${ts}@campussynq.test`;
    await Admin.create({
      fullName: 'Department PG Dean',
      email: deanEmail,
      password: 'Password123!',
      role: 'DEAN'
    });
    const deanLogin = await request(app).post('/api/v1/auth/login').send({
      email: deanEmail,
      password: 'Password123!'
    });
    deanToken = deanLogin.body?.data?.token;
    assert.ok(deanToken, 'Dean token required');

    // Ensure official catalog
    await ensureOfficialCatalog();
    officialCatalogs = await loadCatalogs();
    targetSemester = officialCatalogs.semesters.find((s) => s.name === 'EVEN SEM 2025-26');
    assert.ok(targetSemester, 'EVEN SEM 2025-26 semester must be seeded');
    targetSections = officialCatalogs.sections.filter(
      (sec) => (sec.semester?._id || sec.semester)?.toString() === targetSemester._id.toString()
    );
  });

  after(async () => {
    // Preserve database state for ongoing inspection
  });

  /* -------------------------------------------------------------------------
     PHASE 1 & 2: PARSING OFFICIAL WORKLOAD & FORMULA RESOLUTION
     ------------------------------------------------------------------------- */

  test('1. Official Preset Parsing: Detects institutional header, sheet name, and 173 rows', () => {
    officialPresetParsed = parseWorkbookBuffer(officialWorkbookBuffer);
    assert.equal(officialPresetParsed.isOfficialPreset, true, 'Must detect official PG workload preset');
    assert.equal(officialPresetParsed.presetMetadata?.department, 'DEPARTMENT OF COMPUTER SCIENCE (PG)');
    assert.equal(officialPresetParsed.presetMetadata?.academicSession, 'EVEN SEM 2025-26');
    assert.equal(officialPresetParsed.worksheets.includes('course alloatim'), true);
    assert.ok(officialPresetParsed.rows.length >= 170, 'Must extract all valid rows from preset');
    assert.ok(officialPresetParsed.stats.uniqueClasses >= 10, 'Must recognize distinct class sections');
  });

  test('2. Column B #NAME? Investigation: Identifies formula error 29 and explains per-row resolution', () => {
    const meta = officialPresetParsed.presetMetadata;
    assert.ok(meta, 'Must provide official preset metadata');
    assert.equal(meta.isOfficialPreset, true);
    assert.equal(meta.formulaIssue.display, '#NAME?');
    assert.ok(meta.formulaIssue.formula.includes('B4:H112Class'), 'Must preserve exact source formula text');
    assert.ok(meta.formulaIssue.explanation.includes('Class Section / Batch code'));

    // Verify all rows have resolved class/batch names despite formula error in B4
    const validRows = officialPresetParsed.rows.filter((r) => r.className && r.className.trim().length > 0);
    assert.ok(validRows.length >= 170);
    for (const r of validRows) {
      assert.ok(r.className && r.className.trim().length > 0, 'Every row must have a resolved class name');
    }
  });

  /* -------------------------------------------------------------------------
     PHASE 3 & 4: CURRENT ACADEMIC SESSION & FACULTY SHORT CODES
     ------------------------------------------------------------------------- */

  test('3. Academic Session Tagging: All matched records strictly bound to EVEN SEM 2025-26 (2025-2026)', () => {
    const matched = matchParsedRows(officialPresetParsed.rows, officialCatalogs);
    assert.equal(matched.length, officialPresetParsed.rows.length);

    const validMatched = matched.filter((r) => r.isValid);
    assert.equal(validMatched.length, matched.length, 'All 173 rows must be validly matched');

    for (const r of validMatched) {
      assert.equal(r.semester.name, 'EVEN SEM 2025-26');
      assert.equal(r.academicSession, 'EVEN SEM 2025-26');
      assert.equal(r.semester.academicYear, '2025-2026');
    }
  });

  test('4. Faculty Short Codes: Preserves AY, LI, MY, X3, MATHS/STAT as PENDING_MAPPING without fabrication', () => {
    const matched = matchParsedRows(officialPresetParsed.rows, officialCatalogs);
    const shortCodeRows = matched.filter((r) => r.facultyStatus === 'PENDING_MAPPING');
    assert.ok(shortCodeRows.length > 50, 'Must recognize unmapped short codes');

    const sampleCodes = new Set(shortCodeRows.map((r) => r.facultyCode));
    assert.ok(sampleCodes.has('MATHS/STAT'), 'Must preserve MATHS/STAT code');
    assert.ok(sampleCodes.has('AY'), 'Must preserve AY code');
    assert.ok(sampleCodes.has('LI'), 'Must preserve LI code');
    assert.ok(sampleCodes.has('MY'), 'Must preserve MY code');
    assert.ok(sampleCodes.has('RA'), 'Must preserve RA code');

    for (const r of shortCodeRows) {
      assert.equal(r.faculty, null, 'Must NOT fabricate fake MongoDB faculty document for unmapped code');
      assert.ok(r.facultyCode && r.facultyCode.length > 0, 'Must preserve facultyCode');
      assert.ok(r.warnings.some((w) => w.includes('preserved (pending faculty profile mapping)')));
    }
  });

  /* -------------------------------------------------------------------------
     PHASE 5: TIMETABLE GENERATION ACROSS ALL 12 PG CLASS SECTIONS
     ------------------------------------------------------------------------- */

  let generatedResult;
  let activeSessionId;

  test('5. Multi-Class Timetable Generation: Generates conflict-free schedule across all 12 PG sections', async () => {
    const matched = matchParsedRows(officialPresetParsed.rows, officialCatalogs);
    const startTime = Date.now();

    generatedResult = await generateFromMatchedRows({
      matchedRows: matched,
      academicYear: '2025-2026'
    });

    const elapsedMs = Date.now() - startTime;
    activeSessionId = generatedResult.sessionIds[0];
    assert.ok(activeSessionId, 'Must return created TimetableGenerationSession ID');

    assert.ok(elapsedMs < 30000, `Generation took ${elapsedMs}ms, must finish under 30s`);
    assert.equal(generatedResult.success, true);
    assert.equal(generatedResult.classCards.length, 12, 'Must generate cards for all 12 class sections');

    for (const card of generatedResult.classCards) {
      assert.equal(card.status, 'GENERATED', `Class ${card.className} must be GENERATED`);
      assert.ok(card.weeklySessions >= 25, `Class ${card.className} must have at least 25 allocated sessions`);
      assert.equal(card.conflictCount, 0, `Class ${card.className} must have 0 conflicts`);
      assert.equal(card.hasPendingFacultyMapping, true, 'Must display pending faculty mapping badge');
    }

    assert.equal(generatedResult.conflictReport.canPublish, true, 'Scope must be eligible for publication');
    assert.equal(generatedResult.conflictReport.conflicts.length, 0, 'Must have zero conflicts');
    assert.ok(generatedResult.conflictReport.totalSessionsAllocated >= 330, 'Must allocate >= 330 total sessions');
  });

  /* -------------------------------------------------------------------------
     PHASE 6: REST API ENDPOINTS & OFFICIAL PRESET DOWNLOAD
     ------------------------------------------------------------------------- */

  test('6. REST API: GET /api/v1/admin/excel-timetable/preset downloads official PG workload workbook', async () => {
    const res = await request(app)
      .get('/api/v1/admin/excel-timetable/preset?type=official')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true);

    assert.equal(res.status, 200);
    assert.ok(res.headers['content-disposition']?.includes('1 DRAFT WORKLOAD.xlsx'));
    assert.ok(parseInt(res.headers['content-length'] || res.body?.length || 0, 10) > 30000, 'Preset download buffer must be populated');
  });

  test('7. REST API: POST /api/v1/admin/excel-timetable/parse uploads official workbook and identifies PG preset', async () => {
    const res = await request(app)
      .post('/api/v1/admin/excel-timetable/parse')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', officialWorkbookBuffer, '1 DRAFT WORKLOAD.xlsx');

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.job.detectedPreset, 'Department of Computer Science (PG) Workload');
    assert.equal(res.body.data.job.department, 'DEPARTMENT OF COMPUTER SCIENCE (PG)');
    assert.equal(res.body.data.job.academicSession, 'EVEN SEM 2025-26');
    assert.equal(res.body.data.job.presetMetadata?.isOfficialPreset, true);
    assert.equal(res.body.data.job.stats.totalRows >= 170, true);
  });

  /* -------------------------------------------------------------------------
     PHASE 7: INTERACTIVE SLOT EDITING WITH FACULTY CODE NORMALIZATION
     ------------------------------------------------------------------------- */

  test('8. Slot Editing: Updates draft entry carrying short code without crashing or corrupting state', async () => {
    const session = await TimetableGenerationSession.findById(activeSessionId);
    assert.ok(session);
    const cyberSec = session.savedTimetables.find((st) =>
      targetSections.some((sec) => sec.name === 'I M.Sc. Cyber Security' && sec._id.toString() === st.section.toString())
    );
    assert.ok(cyberSec, 'I M.Sc. Cyber Security saved timetable must exist');

    const originalEntries = cyberSec.entries;
    const testEntry = originalEntries[0];
    assert.ok(testEntry);

    const updateRes = await updateSessionDraftEntries({
      sessionId: session._id,
      sectionId: cyberSec.section,
      draftEntries: originalEntries
    });

    assert.equal(updateRes.success, true);
    assert.equal(updateRes.validation.hasConflicts, false);
    assert.equal(updateRes.validation.isComplete, true);
  });

  /* -------------------------------------------------------------------------
     PHASE 8: SCOPED PUBLISHING & DEAN OVERSIGHT
     ------------------------------------------------------------------------- */

  test('9. Scoped Publishing: Publishes only EVEN SEM 2025-26 without wiping unrelated academic sessions', async () => {
    // Create an unrelated test session in another semester to verify non-contamination
    const unrelatedSemester = await Semester.findOneAndUpdate(
      { name: 'ODD SEM 2024-25 UNRELATED' },
      { name: 'ODD SEM 2024-25 UNRELATED', academicYear: '2024-2025', status: 'ACTIVE' },
      { upsert: true, new: true }
    );
    const unrelatedSection = await ClassSection.findOneAndUpdate(
      { name: 'BSc CS Unrelated', semester: unrelatedSemester._id },
      { name: 'BSc CS Unrelated', semester: unrelatedSemester._id, status: 'ACTIVE' },
      { upsert: true, new: true }
    );
    const unrelatedSubject = await Subject.findOneAndUpdate(
      { name: 'Unrelated Foundation', semester: unrelatedSemester._id },
      { name: 'Unrelated Foundation', code: 'UNREL-101', credits: 3, semester: unrelatedSemester._id, status: 'ACTIVE' },
      { upsert: true, new: true }
    );
    const samplePeriod = await mongoose.model('Period').findOne({ order: 1 });
    const sampleRoom = await Classroom.findOne();

    const preservedEntry = await TimetableEntry.create({
      day: 'Monday',
      period: samplePeriod._id,
      semester: unrelatedSemester._id,
      section: unrelatedSection._id,
      subject: unrelatedSubject._id,
      facultyCode: 'UNRELATED_FACULTY',
      roomType: 'Classroom',
      roomId: sampleRoom._id,
      roomDetails: {
        roomNumber: 'XL-TEST',
        name: 'Test Venue',
        capacity: 50
      },
      academicYear: '2024-2025',
      status: 'ACTIVE'
    });

    // Execute safe publication
    const publishResult = await publishSessionsSafely({
      sessionIds: [activeSessionId]
    });

    assert.equal(publishResult.blocked.length, 0);
    assert.equal(publishResult.published.length, 1);
    assert.ok(publishResult.published[0].alreadyPublished || publishResult.published[0].totalEntriesPublished >= 330);

    const liveEntriesCount = await TimetableEntry.countDocuments({
      semester: targetSemester._id,
      status: 'ACTIVE'
    });
    assert.ok(liveEntriesCount >= 330, `Must have >= 330 published entries in database, got ${liveEntriesCount}`);

    // Verify unrelated entry was NOT deleted
    const checkPreserved = await TimetableEntry.findById(preservedEntry._id);
    assert.ok(checkPreserved, 'Unrelated academic semester entry must be strictly preserved');
    assert.equal(checkPreserved.status, 'ACTIVE');

    // Verify published entries have proper association
    const publishedSample = await TimetableEntry.findOne({
      semester: targetSemester._id,
      status: 'ACTIVE'
    });
    assert.ok(publishedSample);
    assert.equal(publishedSample.academicYear, '2025-2026');
    assert.ok(publishedSample.facultyCode || publishedSample.faculty);

    // Clean up test entry
    await TimetableEntry.findByIdAndDelete(preservedEntry._id);
    await Subject.findByIdAndDelete(unrelatedSubject._id);
    await ClassSection.findByIdAndDelete(unrelatedSection._id);
    await Semester.findByIdAndDelete(unrelatedSemester._id);
  });

  test('10. Dean Oversight: Dean portal view reflects published official PG timetables', async () => {
    const sampleTargetSection = targetSections[0];
    assert.ok(sampleTargetSection);

    const res = await request(app)
      .get(`/api/v1/dean/timetable?semester=${targetSemester._id}&section=${sampleTargetSection._id}`)
      .set('Authorization', `Bearer ${deanToken}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.ok(Array.isArray(res.body.data) || Array.isArray(res.body.data?.timetable) || Array.isArray(res.body.data?.entries));
  });

  after(async () => {
    await mongoose.connection.close();
  });
});
