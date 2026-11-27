const mongoose = require('mongoose');
const ClassTimingConfig = require('../models/ClassTimingConfig');
const Semester = require('../models/Semester');
const ClassSection = require('../models/ClassSection');
const FacultyAssignment = require('../models/FacultyAssignment');
const Subject = require('../models/Subject');
const Faculty = require('../models/Faculty');
const Period = require('../models/Period');
const { successResponse, errorResponse } = require('../utils/response');
const { parseTimeToMinutes } = require('../utils/timetableSort');

/**
 * Determine default timing settings based on semester / year group
 */
const getDefaultTimingForSemester = (semesterDoc) => {
  const name = semesterDoc ? semesterDoc.name.toLowerCase() : '';
  const isSecondYear =
    name.includes('3') ||
    name.includes('4') ||
    name.includes('2nd') ||
    name.includes('second');

  // Institutional schedule defaults: P1 through P7 (9:00 AM - 4:30 PM), lunch break (12:50 PM - 1:40 PM), Monday - Saturday
  return {
    yearGroup: isSecondYear ? '2nd Year' : '1st Year',
    startTime: '9:00 AM',
    endTime: '4:30 PM',
    targetTeachingHours: 6,
    targetTeachingMinutes: 360,
    windowMinutes: 450,
    totalBreakMinutes: 50,
    effectiveTeachingMinutes: 400,
    breakIntervals: [
      {
        name: 'Lunch Break',
        startTime: '12:50 PM',
        endTime: '1:40 PM',
        durationMinutes: 50
      }
    ],
    workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    periodDurationMinutes: 50,
    labContinuousMinutes: 100,
    isDefault: true
  };
};

/**
 * Get timing configuration for semester & section
 * GET /api/v1/admin/class-timing-config
 */
const getTimingConfig = async (req, res, next) => {
  try {
    const { semesterId, sectionId } = req.query;

    if (!semesterId) {
      return errorResponse(res, 'Semester ID is required', 400);
    }

    const semesterDoc = await Semester.findById(semesterId);
    if (!semesterDoc) {
      return errorResponse(res, 'Semester not found', 404);
    }

    // 1. Try to find section-specific config
    let config = null;
    if (sectionId) {
      config = await ClassTimingConfig.findOne({
        semester: semesterId,
        section: sectionId,
        status: 'ACTIVE'
      })
        .populate('startPeriod')
        .populate('endPeriod')
        .lean();
    }

    // 2. Fallback to semester-wide config (section: null)
    if (!config) {
      config = await ClassTimingConfig.findOne({
        semester: semesterId,
        section: null,
        status: 'ACTIVE'
      })
        .populate('startPeriod')
        .populate('endPeriod')
        .lean();
    }

    // 3. Fallback to smart academic defaults
    if (!config) {
      const defaults = getDefaultTimingForSemester(semesterDoc);
      return successResponse(
        res,
        {
          academicYear: semesterDoc.academicYear || '2026-2027',
          semester: semesterDoc._id,
          section: sectionId || null,
          ...defaults
        },
        'Default class timing configuration retrieved'
      );
    }

    return successResponse(res, config, 'Class timing configuration retrieved');
  } catch (error) {
    next(error);
  }
};

/**
 * Save or update timing configuration
 * POST /api/v1/admin/class-timing-config
 */
const saveTimingConfig = async (req, res, next) => {
  try {
    const {
      academicYear,
      semester,
      section = null,
      yearGroup = '1st Year',
      startTime = '9:00 AM',
      endTime = '4:30 PM',
      startPeriod = null,
      endPeriod = null,
      targetTeachingHours = 6,
      breakIntervals = [],
      workingDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      periodDurationMinutes = 50,
      labContinuousMinutes = 100
    } = req.body;

    if (!semester) {
      return errorResponse(res, 'Semester reference is required', 400);
    }

    const semesterDoc = await Semester.findById(semester);
    if (!semesterDoc) {
      return errorResponse(res, 'Semester not found', 404);
    }

    let resolvedStartTime = startTime;
    let resolvedEndTime = endTime;
    let validStartPeriod = null;
    let validEndPeriod = null;

    if (startPeriod || endPeriod) {
      const [spDoc, epDoc] = await Promise.all([
        startPeriod ? Period.findById(startPeriod).lean() : null,
        endPeriod ? Period.findById(endPeriod).lean() : null
      ]);

      if (spDoc && epDoc) {
        if ((spDoc.order || 1) > (epDoc.order || 1)) {
          return errorResponse(
            res,
            `Start Period '${spDoc.periodNumber}' (${spDoc.startTime}) cannot be after End Period '${epDoc.periodNumber}' (${epDoc.endTime}).`,
            400
          );
        }
        resolvedStartTime = spDoc.startTime;
        resolvedEndTime = epDoc.endTime;
        validStartPeriod = spDoc._id;
        validEndPeriod = epDoc._id;
      } else if (spDoc) {
        resolvedStartTime = spDoc.startTime;
        validStartPeriod = spDoc._id;
      } else if (epDoc) {
        resolvedEndTime = epDoc.endTime;
        validEndPeriod = epDoc._id;
      }
    }

    const filter = {
      semester,
      section: section || null
    };

    const updateData = {
      academicYear: academicYear || semesterDoc.academicYear || '2026-2027',
      semester,
      section: section || null,
      yearGroup,
      startPeriod: validStartPeriod,
      endPeriod: validEndPeriod,
      startTime: resolvedStartTime,
      endTime: resolvedEndTime,
      targetTeachingHours: Number(targetTeachingHours) || 6,
      breakIntervals: Array.isArray(breakIntervals) ? breakIntervals : [],
      workingDays: Array.isArray(workingDays) && workingDays.length > 0 ? workingDays : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      periodDurationMinutes: Number(periodDurationMinutes) || 50,
      labContinuousMinutes: Number(labContinuousMinutes) || 100,
      status: 'ACTIVE'
    };

    // Use document save to trigger validation hook
    let doc = await ClassTimingConfig.findOne(filter);
    if (doc) {
      Object.assign(doc, updateData);
    } else {
      doc = new ClassTimingConfig(updateData);
    }

    await doc.save();
    const populatedDoc = await ClassTimingConfig.findById(doc._id)
      .populate('startPeriod')
      .populate('endPeriod')
      .lean();

    return successResponse(res, populatedDoc, 'Class timing configuration saved successfully', 200);
  } catch (error) {
    if (
      error.name === 'ValidationError' ||
      error.name === 'Error' ||
      (error.message && (
        error.message.includes('precede end time') ||
        error.message.includes('cannot meet') ||
        error.message.includes('at least 30 minutes') ||
        error.message.includes('entirely within') ||
        error.message.includes('Invalid')
      ))
    ) {
      return errorResponse(res, error.message, 400);
    }
    next(error);
  }
};

/**
 * Configure Class Subjects Summary & Prompt 2 Contract
 * GET /api/v1/admin/configure-class-subjects/summary
 */
const getConfigureClassSubjectsSummary = async (req, res, next) => {
  try {
    const { semesterId, sectionId } = req.query;

    if (!semesterId) {
      return errorResponse(res, 'Semester ID is required', 400);
    }

    const semesterDoc = await Semester.findById(semesterId).lean();
    if (!semesterDoc) {
      return errorResponse(res, 'Semester not found', 404);
    }

    let sectionDoc = null;
    if (sectionId) {
      sectionDoc = await ClassSection.findById(sectionId).lean();
    }

    // Fetch faculty assignments for section
    const assignmentQuery = {
      semester: semesterId,
      status: 'ACTIVE'
    };
    if (sectionId) {
      assignmentQuery.$or = [
        { section: sectionId },
        { combinedSections: sectionId }
      ];
    }

    const assignments = await FacultyAssignment.find(assignmentQuery)
      .populate('faculty', 'fullName facultyId officialEmail designation department')
      .populate('subject', 'name code credits subjectType requiredVenueType')
      .populate('section', 'name')
      .populate('combinedSections', 'name')
      .lean();

    // Fetch timing config or defaults
    let timingDoc = null;
    if (sectionId) {
      timingDoc = await ClassTimingConfig.findOne({
        semester: semesterId,
        section: sectionId,
        status: 'ACTIVE'
      })
        .populate('startPeriod')
        .populate('endPeriod')
        .lean();
    }
    if (!timingDoc) {
      timingDoc = await ClassTimingConfig.findOne({
        semester: semesterId,
        section: null,
        status: 'ACTIVE'
      })
        .populate('startPeriod')
        .populate('endPeriod')
        .lean();
    }
    if (!timingDoc) {
      const defaults = getDefaultTimingForSemester(semesterDoc);
      timingDoc = {
        academicYear: semesterDoc.academicYear || '2026-2027',
        semester: semesterDoc._id,
        section: sectionId || null,
        startPeriod: null,
        endPeriod: null,
        ...defaults
      };
    }

    // Evaluate readiness and issues
    const issues = [];
    const warnings = [];

    if (!sectionDoc && sectionId) {
      issues.push(`Selected section '${sectionId}' was not found.`);
    }

    if (assignments.length === 0) {
      issues.push(
        `No class subjects or faculty assignments configured for ${
          sectionDoc ? `section '${sectionDoc.name}'` : 'this class'
        }.`
      );
    }

    let totalCredits = 0;
    let totalWeeklySessions = 0;
    let totalWeeklyPeriods = 0;
    let combinedClassCount = 0;

    assignments.forEach((a, idx) => {
      const isLab = a.subjectType === 'Practical' || a.subjectType === 'Lab';
      const cr = Number(a.credits) || 3;
      const sess = isLab ? 2 : (a.weeklySessions || cr);
      const periods = isLab ? sess * 2 : sess;

      totalCredits += cr;
      totalWeeklySessions += sess;
      totalWeeklyPeriods += periods;
      if (a.isCombinedClass) {
        combinedClassCount++;
      }
      if (!a.faculty) {
        issues.push(`Row ${idx + 1}: Subject '${a.subject?.name || 'Unknown'}' has no assigned faculty member.`);
      }
      if (!a.subject) {
        issues.push(`Row ${idx + 1}: Missing subject reference in assignment.`);
      }
    });

    // Timing validation
    const startM = parseTimeToMinutes(timingDoc.startTime);
    const endM = parseTimeToMinutes(timingDoc.endTime);
    const windowMinutes = endM - startM;
    const totalBreakMinutes = (timingDoc.breakIntervals || []).reduce(
      (acc, b) => acc + (b.durationMinutes || 0),
      0
    );
    const effectiveTeachingMinutes = windowMinutes - totalBreakMinutes;
    const targetTeachingMinutes = (timingDoc.targetTeachingHours || 6) * 60;
    const isReadyForGeneration = issues.length === 0 && assignments.length > 0;

    const summaryPayload = {
      academicContext: {
        academicYear: semesterDoc.academicYear || '2026-2027',
        semester: {
          _id: semesterDoc._id,
          name: semesterDoc.name
        },
        section: sectionDoc
          ? {
              _id: sectionDoc._id,
              name: sectionDoc.name
            }
          : null,
        yearGroup: timingDoc.yearGroup || '1st Year'
      },
      timingConfig: {
        startTime: timingDoc.startTime,
        endTime: timingDoc.endTime,
        startPeriod: timingDoc.startPeriod || null,
        endPeriod: timingDoc.endPeriod || null,
        targetTeachingHours: timingDoc.targetTeachingHours,
        targetTeachingMinutes,
        windowMinutes,
        totalBreakMinutes,
        effectiveTeachingMinutes,
        breakIntervals: timingDoc.breakIntervals || [],
        workingDays: timingDoc.workingDays || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
        periodDurationMinutes: timingDoc.periodDurationMinutes || 50,
        labContinuousMinutes: timingDoc.labContinuousMinutes || 100
      },
      assignments,
      validationStatus: {
        isConfigured: assignments.length > 0,
        isReadyForGeneration,
        totalCredits,
        totalWeeklySessions,
        totalWeeklyPeriods,
        combinedClassCount,
        issues,
        warnings
      }
    };

    return successResponse(res, summaryPayload, 'Class configuration summary retrieved');
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getTimingConfig,
  saveTimingConfig,
  getConfigureClassSubjectsSummary
};
