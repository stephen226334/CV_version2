const XLSX = require('xlsx');
const ExcelTimetableJob = require('../models/ExcelTimetableJob');
const TimetableGenerationSession = require('../models/TimetableGenerationSession');
const { parseWorkbookBuffer } = require('../services/excelTimetableParser');
const {
  loadCatalogs,
  matchParsedRows,
  summarizeMapping,
  generateFromMatchedRows,
  updateSessionDraftEntries,
  publishSessionsSafely
} = require('../services/excelTimetableService');
const { successResponse, errorResponse } = require('../utils/response');

const sanitizeCatalogs = (catalogs) => ({
  semesters: (catalogs.semesters || []).map((item) => ({
    _id: item._id,
    name: item.name,
    academicYear: item.academicYear
  })),
  sections: (catalogs.sections || []).map((item) => ({
    _id: item._id,
    name: item.name,
    semester: item.semester
  })),
  subjects: (catalogs.subjects || []).map((item) => ({
    _id: item._id,
    name: item.name,
    code: item.code,
    credits: item.credits,
    subjectType: item.subjectType,
    semester: item.semester
  })),
  faculties: (catalogs.faculties || []).map((item) => ({
    _id: item._id,
    fullName: item.fullName,
    facultyId: item.facultyId,
    designation: item.designation
  })),
  periods: catalogs.periods || [],
  classrooms: catalogs.classrooms || [],
  labs: catalogs.labs || [],
  auditoriums: catalogs.auditoriums || []
});

const populateJobSessions = async (job) => {
  if (!job.sessionIds || job.sessionIds.length === 0) return [];
  return TimetableGenerationSession.find({ _id: { $in: job.sessionIds } })
    .populate('semester', 'name academicYear status')
    .populate('sectionsQueue.section', 'name')
    .populate('sectionsQueue.draftEntries.subject', 'name code credits subjectType')
    .populate('sectionsQueue.draftEntries.faculty', 'fullName facultyId designation')
    .populate('sectionsQueue.draftEntries.period')
    .populate('savedTimetables.section', 'name')
    .populate('savedTimetables.entries.subject', 'name code credits subjectType')
    .populate('savedTimetables.entries.faculty', 'fullName facultyId designation')
    .populate('savedTimetables.entries.period');
};

const parseUpload = async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      return errorResponse(res, 'Upload an Excel workbook (.xlsx or .xls).', 400, null, {
        code: 'FILE_REQUIRED'
      });
    }

    const filename = req.file.originalname || 'academic-assignments.xlsx';
    const parsed = parseWorkbookBuffer(req.file.buffer, filename);
    if (!parsed.success) {
      return errorResponse(res, parsed.message, 400, null, {
        code: parsed.code,
        worksheets: parsed.worksheets,
        missingColumns: parsed.missingColumns,
        sheetResults: parsed.sheetResults
      });
    }

    if (parsed.isOfficialPreset) {
      const { ensureOfficialCatalog } = require('../utils/ensureOfficialPresetCatalog');
      await ensureOfficialCatalog();
    }

    const catalogs = await loadCatalogs();
    const matchedRows = matchParsedRows(parsed.rows, catalogs);
    const mappingSummary = summarizeMapping(matchedRows);

    const job = await ExcelTimetableJob.create({
      filename,
      worksheets: parsed.worksheets,
      status: 'MATCHED',
      stats: parsed.stats,
      rows: matchedRows,
      invalidRows: parsed.invalidRows,
      mappingSummary,
      academicSession: parsed.presetMetadata?.academicSession || 'EVEN SEM 2025-26',
      department: parsed.presetMetadata?.department || '',
      detectedPreset: parsed.detectedPreset || (parsed.isOfficialPreset ? 'Official PG Workload Preset' : ''),
      presetMetadata: parsed.presetMetadata || null,
      academicYear: parsed.presetMetadata?.academicYear || '2025-2026',
      createdByUser: req.user?._id
    });

    return successResponse(
      res,
      {
        job,
        catalogs: sanitizeCatalogs(catalogs)
      },
      'Excel workbook parsed and matched against Campus Synq records.'
    );
  } catch (error) {
    next(error);
  }
};

const getJob = async (req, res, next) => {
  try {
    const job = await ExcelTimetableJob.findById(req.params.id);
    if (!job) {
      return errorResponse(res, 'Excel timetable job not found.', 404);
    }
    const catalogs = await loadCatalogs();
    const sessions = await populateJobSessions(job);
    return successResponse(res, {
      job,
      sessions,
      catalogs: sanitizeCatalogs(catalogs)
    });
  } catch (error) {
    next(error);
  }
};

const updateRows = async (req, res, next) => {
  try {
    const job = await ExcelTimetableJob.findById(req.params.id);
    if (!job) {
      return errorResponse(res, 'Excel timetable job not found.', 404);
    }

    const incomingRows = Array.isArray(req.body.rows) ? req.body.rows : [];
    if (incomingRows.length === 0) {
      return errorResponse(res, 'Updated spreadsheet rows are required.', 400);
    }

    const catalogs = await loadCatalogs();
    const parsedLikeRows = incomingRows.map((row) => ({
      rowKey: row.rowKey,
      excelRowNumber: row.excelRowNumber,
      sheetName: row.sheetName,
      className: row.className,
      semesterLabel: row.semesterLabel,
      subjectName: row.subjectName,
      facultyName: row.facultyName,
      raw: row.raw,
      warnings: row.warnings || [],
      overrides: row.overrides || {}
    }));
    const matchedRows = matchParsedRows(parsedLikeRows, catalogs);
    job.rows = matchedRows;
    job.mappingSummary = summarizeMapping(matchedRows);
    job.status = 'MATCHED';
    await job.save();

    return successResponse(res, { job, catalogs: sanitizeCatalogs(catalogs) }, 'Spreadsheet rows updated and re-matched.');
  } catch (error) {
    next(error);
  }
};

const generateJob = async (req, res, next) => {
  try {
    const job = await ExcelTimetableJob.findById(req.params.id);
    if (!job) {
      return errorResponse(res, 'Excel timetable job not found.', 404);
    }

    const result = await generateFromMatchedRows({
      matchedRows: job.rows || [],
      academicYear: req.body.academicYear || job.academicYear,
      userId: req.user?._id
    });

    if (!result.success) {
      job.status = 'FAILED';
      await job.save();
      return errorResponse(res, result.message, 400, null, { code: result.code });
    }

    job.sessionIds = result.sessionIds;
    job.classCards = result.classCards;
    job.conflictReport = result.conflictReport;
    job.status = 'GENERATED';
    job.academicYear = req.body.academicYear || job.academicYear;
    await job.save();

    const sessions = await populateJobSessions(job);
    return successResponse(
      res,
      {
        job,
        sessions,
        catalogs: result.catalogs
      },
      'Weekly timetables generated from the Excel assignments.'
    );
  } catch (error) {
    next(error);
  }
};

const getLatestJob = async (req, res, next) => {
  try {
    const job = await ExcelTimetableJob.findOne().sort({ updatedAt: -1 });
    if (!job) {
      return successResponse(res, { job: null, sessions: [], catalogs: {} }, 'No recent timetable job found.');
    }
    const catalogs = await loadCatalogs();
    const sessions = await populateJobSessions(job);
    return successResponse(res, {
      job,
      sessions,
      catalogs: sanitizeCatalogs(catalogs)
    });
  } catch (error) {
    next(error);
  }
};

const listJobs = async (req, res, next) => {
  try {
    const jobs = await ExcelTimetableJob.find()
      .select('filename worksheets status stats mappingSummary academicYear createdAt updatedAt publishedAt')
      .sort({ updatedAt: -1 })
      .limit(20)
      .lean();
    return successResponse(res, { jobs });
  } catch (error) {
    next(error);
  }
};

const fs = require('fs');
const path = require('path');

const downloadSampleWorkbook = async (req, res, next) => {
  try {
    const isOfficial = req.query.type === 'official' || req.query.preset === 'official' || req.path.includes('preset');
    if (isOfficial) {
      const candidates = [
        path.resolve(process.cwd(), '1 DRAFT WORKLOAD.xlsx'),
        path.resolve(__dirname, '../../../1 DRAFT WORKLOAD.xlsx'),
        path.resolve(__dirname, '../../1 DRAFT WORKLOAD.xlsx')
      ];
      for (const p of candidates) {
        if (fs.existsSync(p)) {
          res.setHeader('Content-Disposition', 'attachment; filename="1 DRAFT WORKLOAD.xlsx"');
          res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
          return res.sendFile(p);
        }
      }
    }

    const wb = XLSX.utils.book_new();
    const sampleData = [
      {
        Class: 'MCA A',
        Semester: '1',
        'Subjects Names': 'Data Structures',
        Faculties: 'Dr. A. Kumar'
      },
      {
        Class: 'MCA A',
        Semester: '1',
        'Subjects Names': 'Database Systems',
        Faculties: 'Dr. Stephen Deepak'
      },
      {
        Class: 'MCA A',
        Semester: '1',
        'Subjects Names': 'Operating Systems',
        Faculties: 'Dr. R. Mehta'
      },
      {
        Class: 'MCA B',
        Semester: '1',
        'Subjects Names': 'Data Structures',
        Faculties: 'Dr. A. Kumar'
      },
      {
        Class: 'MCA B',
        Semester: '1',
        'Subjects Names': 'Database Systems',
        Faculties: 'Dr. Stephen Deepak'
      },
      {
        Class: 'MCA B',
        Semester: '1',
        'Subjects Names': 'Computer Networks',
        Faculties: 'Ms. P. Singh'
      }
    ];

    const ws = XLSX.utils.json_to_sheet(sampleData, {
      header: ['Class', 'Semester', 'Subjects Names', 'Faculties']
    });
    ws['!cols'] = [
      { wch: 18 },
      { wch: 12 },
      { wch: 28 },
      { wch: 24 }
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Academic Assignments');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader(
      'Content-Disposition',
      'attachment; filename="campus_synq_academic_assignments_sample.xlsx"'
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    return res.send(buffer);
  } catch (error) {
    next(error);
  }
};

const saveSectionEdits = async (req, res, next) => {
  try {
    const { sessionId, sectionId, draftEntries } = req.body;
    if (!sessionId || !sectionId || !Array.isArray(draftEntries)) {
      return errorResponse(res, 'sessionId, sectionId, and draftEntries are required.', 400);
    }

    const result = await updateSessionDraftEntries({ sessionId, sectionId, draftEntries });
    if (!result.success) {
      return errorResponse(res, result.message, 400, null, {
        code: result.code,
        validation: result.validation
      });
    }

    const job = await ExcelTimetableJob.findById(req.params.id);
    if (job) {
      job.status = 'DRAFT_SAVED';
      if (Array.isArray(job.classCards)) {
        const cardIndex = job.classCards.findIndex(
          (c) => (c.sectionId?._id || c.sectionId)?.toString() === sectionId.toString()
        );
        if (cardIndex >= 0) {
          job.classCards[cardIndex].weeklySessions = draftEntries.length;
          job.classCards[cardIndex].status = result.validation?.hasConflicts ? 'CONFLICT_DETECTED' : 'GENERATED';
          job.classCards[cardIndex].conflictCount = result.validation?.conflicts?.length || 0;
          job.classCards[cardIndex].conflicts = result.validation?.conflicts || [];
        }
      }
      await job.save();
    }

    return successResponse(res, { session: result.session, validation: result.validation, job }, 'Timetable edits saved after conflict validation.');
  } catch (error) {
    next(error);
  }
};

const publishJob = async (req, res, next) => {
  try {
    const job = await ExcelTimetableJob.findById(req.params.id);
    if (!job) {
      return errorResponse(res, 'Excel timetable job not found.', 404);
    }
    if (!job.sessionIds || job.sessionIds.length === 0) {
      return errorResponse(res, 'Generate and save the timetable before publishing.', 400);
    }

    const result = await publishSessionsSafely({
      sessionIds: job.sessionIds,
      user: req.user
    });

    if (result.published.length === 0) {
      return errorResponse(
        res,
        'Publishing was blocked because one or more generated schedules still have conflicts.',
        400,
        null,
        { code: 'PUBLICATION_VALIDATION_FAILED', blocked: result.blocked }
      );
    }

    if (result.blocked.length === 0) {
      job.status = 'PUBLISHED';
      job.publishedAt = new Date();
      if (Array.isArray(job.classCards)) {
        job.classCards.forEach((c) => {
          c.status = 'PUBLISHED';
        });
      }
      await job.save();
    }

    return successResponse(
      res,
      {
        job,
        published: result.published,
        blocked: result.blocked
      },
      result.blocked.length === 0
        ? 'Generated timetables were published into the live academic schedule.'
        : 'Some semesters published successfully; others remain blocked until conflicts are resolved.'
    );
  } catch (error) {
    next(error);
  }
};

module.exports = {
  parseUpload,
  getJob,
  getLatestJob,
  listJobs,
  downloadSampleWorkbook,
  updateRows,
  generateJob,
  saveSectionEdits,
  publishJob
};
