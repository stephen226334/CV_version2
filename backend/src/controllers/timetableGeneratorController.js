const mongoose = require('mongoose');
const TimetableGenerationSession = require('../models/TimetableGenerationSession');
const Semester = require('../models/Semester');
const ClassSection = require('../models/ClassSection');
const Subject = require('../models/Subject');
const Faculty = require('../models/Faculty');
const Period = require('../models/Period');
const Classroom = require('../models/Classroom');
const Lab = require('../models/Lab');
const TimetableEntry = require('../models/TimetableEntry');
const {
  buildOccupancyMap,
  generateTimetableForSection,
  generateGlobalPlanForScope,
  validateDraftSchedule,
  validateEntireSessionScope,
  optimizeScheduleCompactness,
  inspectDailyScheduleGaps
} = require('../services/timetableGeneratorService');
const { academicEvents, ACADEMIC_EVENTS } = require('../utils/eventEmitter');
const { successResponse, errorResponse } = require('../utils/response');

/**
 * Helper to populate session references
 */
const populateSession = async (sessionDoc) => {
  return await TimetableGenerationSession.findById(sessionDoc._id)
    .populate('semester', 'name academicYear status')
    .populate('sectionsQueue.section', 'name semester status')
    .populate('sectionsQueue.draftEntries.subject', 'name code credits subjectType')
    .populate('sectionsQueue.draftEntries.faculty', 'fullName facultyId designation')
    .populate('sectionsQueue.draftEntries.period')
    .populate('draftTimetable.section', 'name')
    .populate('draftTimetable.subject', 'name code credits subjectType')
    .populate('draftTimetable.faculty', 'fullName facultyId designation')
    .populate('draftTimetable.period')
    .populate('savedTimetables.section', 'name')
    .populate('savedTimetables.entries.subject', 'name code credits subjectType')
    .populate('savedTimetables.entries.faculty', 'fullName facultyId designation')
    .populate('savedTimetables.entries.period');
};

/**
 * Start or resume a generation session
 * POST /api/v1/admin/timetable-generator/session
 */
const startSession = async (req, res, next) => {
  try {
    const {
      academicYear,
      semesterId,
      sectionId,
      targetSectionId,
      orderedSectionIds = [],
      forceNew = false
    } = req.body;

    const activeTargetSecId = sectionId || targetSectionId || null;

    if (!semesterId) {
      return errorResponse(res, 'Semester ID is required.', 400);
    }

    const semesterDoc = await Semester.findById(semesterId);
    if (!semesterDoc) {
      return errorResponse(res, 'Semester not found.', 404);
    }

    // Check for existing in-progress session if not forcing new and not targeting a specific section
    if (!forceNew && !activeTargetSecId) {
      const existingSession = await TimetableGenerationSession.findOne({
        semester: semesterId,
        status: { $in: ['IN_PROGRESS', 'READY_FOR_FINAL_REVIEW'] }
      }).sort({ createdAt: -1 });

      if (existingSession) {
        const populated = await populateSession(existingSession);
        return successResponse(
          res,
          populated,
          'Active generation session restored.',
          200
        );
      }
    }

    // Fetch all active sections for this semester
    let sections = [];
    if (Array.isArray(orderedSectionIds) && orderedSectionIds.length > 0) {
      // Use administrator's configured order
      const fetchedSections = await ClassSection.find({
        _id: { $in: orderedSectionIds },
        semester: semesterId,
        status: 'ACTIVE'
      }).lean();

      // Preserve explicit order
      const map = new Map(fetchedSections.map((s) => [s._id.toString(), s]));
      sections = orderedSectionIds.map((id) => map.get(id.toString())).filter(Boolean);
    } else {
      // Default: all active sections sorted alphabetically
      sections = await ClassSection.find({
        semester: semesterId,
        status: 'ACTIVE'
      }).sort({ name: 1 }).lean();
    }

    // If an explicit target section was requested (e.g. from Configure Class Subjects),
    // ensure that target section is positioned as Class 1 in the generation queue!
    if (activeTargetSecId) {
      const targetSec = sections.find((s) => s._id.toString() === activeTargetSecId.toString());
      if (targetSec) {
        sections = [targetSec, ...sections.filter((s) => s._id.toString() !== activeTargetSecId.toString())];
      }
    }

    if (sections.length === 0) {
      return errorResponse(
        res,
        `No active class sections found for semester '${semesterDoc.name}'. Please create class sections first.`,
        400
      );
    }

    // Execute global coordinated planning for ALL sections in the scope upfront!
    const globalResult = await generateGlobalPlanForScope({
      semesterId,
      orderedSectionIds: sections.map((s) => s._id),
      academicYear: academicYear || semesterDoc.academicYear || '2026-2027',
      existingSavedTimetables: []
    });

    if (!globalResult.success) {
      return errorResponse(
        res,
        globalResult.reason || 'Failed to generate coordinated plan for the selected scope.',
        400,
        null,
        {
          code: globalResult.code,
          diagnostics: globalResult.diagnostics
        }
      );
    }

    // Build ordered queue with pre-coordinated plans for every section
    const sectionsQueue = sections.map((sec, idx) => {
      const secPlan = globalResult.coordinatedPlans[sec._id.toString()];
      const entries = secPlan?.draftEntries || [];
      const stats = secPlan?.stats || {};
      const isUnconfigured = Boolean(secPlan?.unconfigured) || (entries.length === 0 && idx > 0);

      return {
        section: sec._id,
        order: idx + 1,
        status: isUnconfigured ? 'PENDING' : 'DRAFT_GENERATED',
        draftEntries: entries,
        stats,
        validationSummary: {
          isComplete: !isUnconfigured && entries.length > 0,
          totalRequired: entries.length,
          totalAllocated: entries.length,
          conflictCount: 0,
          issues: isUnconfigured ? ['Pending course-faculty assignment configuration.'] : []
        }
      };
    });

    const firstSecId = sections[0]._id.toString();
    const firstPlan = globalResult.coordinatedPlans[firstSecId];

    // Create session document
    const newSession = new TimetableGenerationSession({
      academicYear: academicYear || semesterDoc.academicYear || '2026-2027',
      semester: semesterId,
      name: `${semesterDoc.name} (${academicYear || semesterDoc.academicYear}) Automated Generation`,
      sectionsQueue,
      currentSectionIndex: 0,
      draftTimetable: firstPlan?.draftEntries || [],
      savedTimetables: [],
      status: 'IN_PROGRESS',
      createdByUser: req.user?._id
    });

    await newSession.save();
    const populated = await populateSession(newSession);

    return successResponse(
      res,
      {
        session: populated,
        globalPlanResult: {
          success: true,
          totalSections: sections.length,
          timingConfig: globalResult.timingConfig
        }
      },
      `Coordinated plan successfully generated for all ${sections.length} classes in scope.`,
      201
    );
  } catch (error) {
    next(error);
  }
};

/**
 * Get session by ID
 * GET /api/v1/admin/timetable-generator/session/:id
 */
const getSession = async (req, res, next) => {
  try {
    const session = await TimetableGenerationSession.findById(req.params.id);
    if (!session) {
      return errorResponse(res, 'Timetable generation session not found.', 404);
    }
    const populated = await populateSession(session);
    return successResponse(res, populated, 'Generation session retrieved.');
  } catch (error) {
    next(error);
  }
};

/**
 * Find active in-progress session for a semester
 * GET /api/v1/admin/timetable-generator/active-session
 */
const getActiveSession = async (req, res, next) => {
  try {
    const { semesterId } = req.query;
    if (!semesterId) {
      return errorResponse(res, 'Semester ID is required.', 400);
    }

    const session = await TimetableGenerationSession.findOne({
      semester: semesterId,
      status: { $in: ['IN_PROGRESS', 'READY_FOR_FINAL_REVIEW'] }
    }).sort({ createdAt: -1 });

    if (!session) {
      return successResponse(res, null, 'No active generation session found.');
    }

    const populated = await populateSession(session);
    return successResponse(res, populated, 'Active generation session found.');
  } catch (error) {
    next(error);
  }
};

/**
 * Generate (or regenerate) draft for a specific section in the session
 * POST /api/v1/admin/timetable-generator/generate-draft
 */
const generateDraft = async (req, res, next) => {
  try {
    const { sessionId, sectionId } = req.body;

    const session = await TimetableGenerationSession.findById(sessionId);
    if (!session) {
      return errorResponse(res, 'Generation session not found.', 404);
    }

    // Determine target section
    const targetSectionId = sectionId || session.sectionsQueue[session.currentSectionIndex]?.section;
    if (!targetSectionId) {
      return errorResponse(res, 'Section ID is required.', 400);
    }

    // Determine remaining sections after target for look-ahead
    const targetQueueIndex = session.sectionsQueue.findIndex(
      (q) => q.section.toString() === targetSectionId.toString()
    );
    const remainingSectionIds = targetQueueIndex >= 0
      ? session.sectionsQueue.slice(targetQueueIndex + 1).map((q) => q.section)
      : [];

    // Check if target section is already a saved schedule, preventing unintended overwrites without explicit authorization
    const isPreviouslySaved =
      (session.status === 'READY_FOR_FINAL_REVIEW' && session.savedTimetables.some((s) => (s.section?._id || s.section).toString() === targetSectionId.toString())) ||
      (targetQueueIndex >= 0 && targetQueueIndex < session.currentSectionIndex);

    if (isPreviouslySaved && req.body.forceRegenerate !== true) {
      return errorResponse(
        res,
        `Class section already has a saved schedule. Regeneration requires explicit authorization (forceRegenerate: true) to prevent overwriting existing schedules.`,
        400,
        null,
        {
          code: 'SAVED_SCHEDULE_OVERWRITE_PROTECTION',
          requiresConfirmation: true
        }
      );
    }

    // Generate draft using algorithm, accounting for all previously saved timetables
    const genResult = await generateTimetableForSection({
      semesterId: session.semester,
      sectionId: targetSectionId,
      savedTimetables: session.savedTimetables,
      remainingSectionIds
    });

    if (!genResult.success) {
      return errorResponse(
        res,
        genResult.reason,
        400,
        null,
        {
          code: genResult.code,
          diagnostics: genResult.diagnostics
        }
      );
    }

    // Update session draft
    session.draftTimetable = genResult.draftEntries;

    // Update section queue status
    const queueItem = session.sectionsQueue.find(
      (q) => q.section.toString() === targetSectionId.toString()
    );
    if (queueItem) {
      queueItem.status = 'DRAFT_GENERATED';
      queueItem.validationSummary = {
        isComplete: true,
        totalRequired: genResult.stats.totalEntries,
        totalAllocated: genResult.stats.totalEntries,
        conflictCount: 0,
        issues: []
      };
    }

    session.lastSavedAt = new Date();
    await session.save();

    const populated = await populateSession(session);

    return successResponse(
      res,
      {
        session: populated,
        stats: genResult.stats
      },
      `Draft timetable generated successfully for ${genResult.section.name}.`
    );
  } catch (error) {
    next(error);
  }
};

/**
 * Validate draft timetable against all conflicts and session completeness
 * POST /api/v1/admin/timetable-generator/validate-draft
 */
const validateDraft = async (req, res, next) => {
  try {
    const { sessionId, sectionId, draftEntries } = req.body;

    const session = await TimetableGenerationSession.findById(sessionId);
    if (!session) {
      return errorResponse(res, 'Generation session not found.', 404);
    }

    const targetSectionId = sectionId || session.sectionsQueue[session.currentSectionIndex]?.section;

    const validationResult = await validateDraftSchedule({
      draftEntries: draftEntries || session.draftTimetable,
      semesterId: session.semester,
      sectionId: targetSectionId,
      savedTimetables: session.savedTimetables
    });

    return successResponse(res, validationResult, 'Draft validation completed.');
  } catch (error) {
    next(error);
  }
};

/**
 * Save current edits to draft without advancing to next class
 * POST /api/v1/admin/timetable-generator/save-draft
 */
const saveDraft = async (req, res, next) => {
  try {
    const { sessionId, sectionId, draftEntries } = req.body;

    const session = await TimetableGenerationSession.findById(sessionId);
    if (!session) {
      return errorResponse(res, 'Generation session not found.', 404);
    }

    const targetSectionId = sectionId || session.sectionsQueue[session.currentSectionIndex]?.section;
    if (!targetSectionId) {
      return errorResponse(res, 'Section ID is required.', 400);
    }

    const entriesToSave = Array.isArray(draftEntries) && draftEntries.length > 0
      ? draftEntries
      : session.draftTimetable;

    if (!entriesToSave || entriesToSave.length === 0) {
      return errorResponse(res, 'draftEntries array cannot be empty.', 400);
    }

    // Update current active draft
    session.draftTimetable = entriesToSave;

    // Update this section's entry in sectionsQueue
    const qIdx = session.sectionsQueue.findIndex(
      (q) => (q.section?._id || q.section).toString() === targetSectionId.toString()
    );
    if (qIdx >= 0) {
      session.sectionsQueue[qIdx].draftEntries = entriesToSave;
      session.sectionsQueue[qIdx].status = 'SAVED';
      session.sectionsQueue[qIdx].savedAt = new Date();
      session.sectionsQueue[qIdx].validationSummary = {
        isComplete: true,
        totalRequired: entriesToSave.length,
        totalAllocated: entriesToSave.length,
        conflictCount: 0,
        issues: []
      };
    }

    // Persist in savedTimetables so it reserves resources
    let theoryCount = 0;
    let labSlotCount = 0;
    for (const e of entriesToSave) {
      if (e.isContinuousLab) labSlotCount++;
      else theoryCount++;
    }

    const savedRecord = {
      section: targetSectionId,
      entries: entriesToSave,
      savedAt: new Date(),
      allocationStats: {
        totalSessions: theoryCount + labSlotCount / 2,
        theorySessions: theoryCount,
        labSessions: labSlotCount / 2,
        labPeriods: labSlotCount
      }
    };

    const existingSavedIndex = session.savedTimetables.findIndex(
      (s) => (s.section?._id || s.section).toString() === targetSectionId.toString()
    );
    if (existingSavedIndex >= 0) {
      session.savedTimetables[existingSavedIndex] = savedRecord;
    } else {
      session.savedTimetables.push(savedRecord);
    }

    session.lastSavedAt = new Date();
    await session.save();

    const populated = await populateSession(session);
    return successResponse(res, populated, 'Class draft saved and resource reservations updated.');
  } catch (error) {
    next(error);
  }
};

/**
 * Replan downstream unsaved classes when active draft is manually edited.
 * POST /api/v1/admin/timetable-generator/replan-scope
 */
const replanScope = async (req, res, next) => {
  try {
    const { sessionId, sectionId, draftEntries } = req.body;

    const session = await TimetableGenerationSession.findById(sessionId);
    if (!session) {
      return errorResponse(res, 'Generation session not found.', 404);
    }

    if (!sectionId) {
      return errorResponse(res, 'Section ID is required.', 400);
    }

    if (!Array.isArray(draftEntries)) {
      return errorResponse(res, 'draftEntries array is required.', 400);
    }

    const currentIdx = session.sectionsQueue.findIndex(
      (q) => (q.section?._id || q.section).toString() === sectionId.toString()
    );

    if (currentIdx < 0) {
      return errorResponse(res, 'Section not found in session queue.', 404);
    }

    // 1. Validate the edited draft against existing saved timetables (preserving explicit manual slot choices)
    const otherSaved = session.savedTimetables.filter(
      (s) => (s.section?._id || s.section).toString() !== sectionId.toString()
    );

    const validation = await validateDraftSchedule({
      draftEntries,
      semesterId: session.semester,
      sectionId,
      savedTimetables: otherSaved
    });

    if (validation.hasConflicts) {
      const practicalLimitConflict = validation.conflicts.find((c) => c.type === 'CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED');
      return errorResponse(
        res,
        practicalLimitConflict
          ? practicalLimitConflict.message
          : 'Cannot apply edit: Conflicts detected with existing commitments.',
        400,
        null,
        {
          code: practicalLimitConflict ? 'CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED' : 'UNRESOLVED_TIMETABLE_CONFLICTS',
          conflicts: validation.conflicts
        }
      );
    }

    // Update edited section's draft
    session.sectionsQueue[currentIdx].draftEntries = draftEntries;
    if (session.currentSectionIndex === currentIdx) {
      session.draftTimetable = draftEntries;
    }

    // 2. Identify and replan any downstream unsaved sections that now collide with this edit
    const savedAndEditedTimetables = [
      ...otherSaved,
      { section: sectionId, entries: draftEntries }
    ];

    const replanned = [];
    const conflictNotices = [];

    for (let j = 0; j < session.sectionsQueue.length; j++) {
      if (j === currentIdx) continue;
      const queueItem = session.sectionsQueue[j];

      // Never modify previously SAVED sections automatically!
      if (queueItem.status === 'SAVED') {
        continue;
      }

      // Check if queueItem's current draftEntries conflict with savedAndEditedTimetables
      if (queueItem.draftEntries && queueItem.draftEntries.length > 0) {
        const checkVal = await validateDraftSchedule({
          draftEntries: queueItem.draftEntries,
          semesterId: session.semester,
          sectionId: queueItem.section,
          savedTimetables: savedAndEditedTimetables
        });

        if (checkVal.hasConflicts) {
          // Attempt to replan this unsaved section
          const replanResult = await generateTimetableForSection({
            semesterId: session.semester,
            sectionId: queueItem.section,
            savedTimetables: savedAndEditedTimetables
          });

          if (replanResult.success) {
            queueItem.draftEntries = replanResult.draftEntries;
            queueItem.stats = replanResult.stats;
            queueItem.status = 'DRAFT_GENERATED';
            replanned.push({
              sectionId: queueItem.section,
              reason: 'Replanned automatically to resolve resource collision.'
            });
            savedAndEditedTimetables.push({
              section: queueItem.section,
              entries: replanResult.draftEntries
            });
          } else {
            queueItem.status = 'CONFLICT_DETECTED';
            conflictNotices.push({
              sectionId: queueItem.section,
              reason: replanResult.reason
            });
          }
        }
      }
    }

    session.lastSavedAt = new Date();
    await session.save();

    const populated = await populateSession(session);
    return successResponse(
      res,
      {
        session: populated,
        replannedSections: replanned,
        conflicts: conflictNotices
      },
      `Scope updated. ${replanned.length} unsaved class(es) adjusted.`
    );
  } catch (error) {
    next(error);
  }
};

/**
 * Save & Continue Workflow Action:
 * 1. Validates the current class draft.
 * 2. Confirms all required sessions are allocated and 0 hard conflicts exist.
 * 3. Persists current class in `savedTimetables` (reserving faculty & room slots).
 * 4. Checks if current class is the last class:
 *    - If YES: marks session as READY_FOR_FINAL_REVIEW.
 *    - If NO: advances to next class and automatically generates draft using remaining slots!
 *
 * POST /api/v1/admin/timetable-generator/save-and-continue
 */
const saveAndContinue = async (req, res, next) => {
  try {
    const { sessionId, sectionId, draftEntries } = req.body;

    const session = await TimetableGenerationSession.findById(sessionId);
    if (!session) {
      return errorResponse(res, 'Generation session not found.', 404);
    }

    const currentQueueItem = session.sectionsQueue[session.currentSectionIndex];
    const targetSectionId = sectionId || currentQueueItem?.section;

    if (!targetSectionId) {
      return errorResponse(res, 'Class section ID is required.', 400);
    }

    const isExplicitManualDraft = Array.isArray(draftEntries) && draftEntries.length > 0;
    const rawEntriesToSave = isExplicitManualDraft
      ? draftEntries
      : session.draftTimetable;

    if (!rawEntriesToSave || rawEntriesToSave.length === 0) {
      return errorResponse(
        res,
        'Cannot save empty timetable. Please generate or add class sessions before continuing.',
        400
      );
    }

    // For auto-generated drafts, inspect and compact avoidable leading/internal gaps using live external occupancy
    let entriesToSave = rawEntriesToSave;
    if (!isExplicitManualDraft) {
      const [allActivePeriods, externalOccupancy] = await Promise.all([
        Period.find({ status: 'ACTIVE', isBreak: { $ne: true } }).lean(),
        buildOccupancyMap({
          savedTimetables: session.savedTimetables,
          excludeSectionId: targetSectionId,
          excludeSemesterId: session.semester
        })
      ]);
      const sortedPeriods = allActivePeriods.sort((a, b) => (a.order || 1) - (b.order || 1));
      entriesToSave = optimizeScheduleCompactness({
        entries: rawEntriesToSave,
        sortedPeriods,
        baseOccupancy: externalOccupancy,
        sectionId: targetSectionId
      });
    }

    // 1. Rigorous Backend Validation
    const validation = await validateDraftSchedule({
      draftEntries: entriesToSave,
      semesterId: session.semester,
      sectionId: targetSectionId,
      savedTimetables: session.savedTimetables
    });

    if (validation.hasConflicts) {
      const practicalLimitConflict = validation.conflicts.find((c) => c.type === 'CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED');
      const conflictMsgs = validation.conflicts.map((c) => c.message).join(' | ');
      return errorResponse(
        res,
        practicalLimitConflict
          ? practicalLimitConflict.message
          : `Cannot save class timetable due to unresolved conflicts: ${conflictMsgs}`,
        400,
        null,
        {
          code: practicalLimitConflict ? 'CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED' : 'UNRESOLVED_TIMETABLE_CONFLICTS',
          conflicts: validation.conflicts,
          recommendation: practicalLimitConflict
            ? 'Ensure maximum two consecutive practical periods are allocated.'
            : 'Resolve the conflicting period, room, or faculty allocations before saving and continuing.'
        }
      );
    }

    if (!validation.isComplete) {
      const missing = validation.requiredVsAllocated.filter((r) => !r.isSatisfied);
      const missingMsg = missing
        .map((m) => `${m.subjectCode}: ${m.allocatedSessions}/${m.requiredSessions} scheduled`)
        .join(', ');
      return errorResponse(
        res,
        `Cannot save class timetable. Not all required course sessions are allocated (${missingMsg}).`,
        400,
        null,
        {
          code: 'INCOMPLETE_REQUIRED_SESSIONS',
          missingSessions: missing,
          recommendation: 'Ensure every course receives its mandatory weekly sessions before continuing.'
        }
      );
    }

    // 2. Persist in savedTimetables (idempotently replacing previous save if re-saving)
    const existingSavedIndex = session.savedTimetables.findIndex(
      (s) => s.section.toString() === targetSectionId.toString()
    );

    let theoryCount = 0;
    let labSlotCount = 0;
    for (const e of entriesToSave) {
      if (e.isContinuousLab) labSlotCount++;
      else theoryCount++;
    }

    const savedRecord = {
      section: targetSectionId,
      entries: entriesToSave,
      savedAt: new Date(),
      allocationStats: {
        totalSessions: theoryCount + labSlotCount / 2,
        theorySessions: theoryCount,
        labSessions: labSlotCount / 2,
        labPeriods: labSlotCount
      }
    };

    if (existingSavedIndex >= 0) {
      session.savedTimetables[existingSavedIndex] = savedRecord;
    } else {
      session.savedTimetables.push(savedRecord);
    }

    // 3. Update Current Section Status in Queue
    const currentQueueIndex = session.sectionsQueue.findIndex(
      (q) => q.section.toString() === targetSectionId.toString()
    );
    if (currentQueueIndex >= 0) {
      session.sectionsQueue[currentQueueIndex].status = 'SAVED';
      session.sectionsQueue[currentQueueIndex].savedAt = new Date();
      session.sectionsQueue[currentQueueIndex].validationSummary = {
        isComplete: true,
        totalRequired: entriesToSave.length,
        totalAllocated: entriesToSave.length,
        conflictCount: 0,
        issues: []
      };
    }

    // 4. Check if this is the Last Class in the Queue
    const isLastClass = currentQueueIndex === session.sectionsQueue.length - 1 ||
      session.currentSectionIndex >= session.sectionsQueue.length - 1;

    let nextSection = null;
    let nextGenerationResult = null;

    if (isLastClass) {
      // Final Class Saved! Transition session status to READY_FOR_FINAL_REVIEW
      session.status = 'READY_FOR_FINAL_REVIEW';
      session.lastSavedAt = new Date();
      await session.save();

      const populated = await populateSession(session);

      return successResponse(
        res,
        {
          isLastClass: true,
          session: populated,
          savedSectionId: targetSectionId
        },
        'Final class timetable saved successfully! All classes in this semester are ready for final review.'
      );
    } else {
      // 5. Advance to Next Class using pre-coordinated draft or replan
      session.currentSectionIndex = currentQueueIndex + 1;
      nextSection = session.sectionsQueue[session.currentSectionIndex];

      if (nextSection.draftEntries && nextSection.draftEntries.length > 0) {
        // Validate pre-coordinated draft against updated savedTimetables
        const checkVal = await validateDraftSchedule({
          draftEntries: nextSection.draftEntries,
          semesterId: session.semester,
          sectionId: nextSection.section,
          savedTimetables: session.savedTimetables
        });

        if (checkVal.isValid) {
          session.draftTimetable = nextSection.draftEntries;
          session.sectionsQueue[session.currentSectionIndex].status = 'DRAFT_GENERATED';
        } else {
          // Replan next class if saved changes affected it
          const remainingSectionIds = session.sectionsQueue
            .slice(session.currentSectionIndex + 1)
            .map((q) => q.section);

          nextGenerationResult = await generateTimetableForSection({
            semesterId: session.semester,
            sectionId: nextSection.section,
            savedTimetables: session.savedTimetables,
            remainingSectionIds
          });

          if (nextGenerationResult.success) {
            session.draftTimetable = nextGenerationResult.draftEntries;
            session.sectionsQueue[session.currentSectionIndex].draftEntries = nextGenerationResult.draftEntries;
            session.sectionsQueue[session.currentSectionIndex].status = 'DRAFT_GENERATED';
          } else {
            session.draftTimetable = [];
            session.sectionsQueue[session.currentSectionIndex].status =
              nextGenerationResult?.code === 'NO_ASSIGNMENTS_CONFIGURED' ? 'PENDING' : 'CONFLICT_DETECTED';
          }
        }
      } else {
        const remainingSectionIds = session.sectionsQueue
          .slice(session.currentSectionIndex + 1)
          .map((q) => q.section);

        nextGenerationResult = await generateTimetableForSection({
          semesterId: session.semester,
          sectionId: nextSection.section,
          savedTimetables: session.savedTimetables,
          remainingSectionIds
        });

        if (nextGenerationResult.success) {
          session.draftTimetable = nextGenerationResult.draftEntries;
          session.sectionsQueue[session.currentSectionIndex].draftEntries = nextGenerationResult.draftEntries;
          session.sectionsQueue[session.currentSectionIndex].status = 'DRAFT_GENERATED';
        } else {
          session.draftTimetable = [];
          session.sectionsQueue[session.currentSectionIndex].status =
            nextGenerationResult?.code === 'NO_ASSIGNMENTS_CONFIGURED' ? 'PENDING' : 'CONFLICT_DETECTED';
        }
      }

      session.lastSavedAt = new Date();
      await session.save();

      const populated = await populateSession(session);

      return successResponse(
        res,
        {
          isLastClass: false,
          session: populated,
          savedSectionId: targetSectionId,
          nextSectionIndex: session.currentSectionIndex,
          nextGenerationResult
        },
        `Class saved successfully. Advanced to Class ${session.currentSectionIndex + 1} of ${session.sectionsQueue.length}.`
      );
    }
  } catch (error) {
    next(error);
  }
};

/**
 * Get all saved timetables in this session for consolidated final review
 * GET /api/v1/admin/timetable-generator/session/:id/saved-timetables
 */
const getAllSavedTimetables = async (req, res, next) => {
  try {
    const session = await TimetableGenerationSession.findById(req.params.id)
      .populate('semester', 'name academicYear')
      .populate('savedTimetables.section', 'name')
      .populate('savedTimetables.entries.subject', 'name code credits subjectType')
      .populate('savedTimetables.entries.faculty', 'fullName facultyId designation')
      .populate('savedTimetables.entries.period');

    if (!session) {
      return errorResponse(res, 'Generation session not found.', 404);
    }

    return successResponse(
      res,
      {
        sessionId: session._id,
        semester: session.semester,
        status: session.status,
        totalClassesCount: session.sectionsQueue.length,
        savedClassesCount: session.savedTimetables.length,
        savedTimetables: session.savedTimetables
      },
      'Consolidated saved timetables retrieved for final review.'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * Validate the entire generation session scope across all classes before publishing
 * GET /api/v1/admin/timetable-generator/session/:id/validate-scope
 */
const validateSessionScope = async (req, res, next) => {
  try {
    const session = await TimetableGenerationSession.findById(req.params.id)
      .populate('savedTimetables.entries.subject')
      .populate('savedTimetables.entries.faculty');

    if (!session) {
      return errorResponse(res, 'Generation session not found.', 404);
    }

    const auditReport = await validateEntireSessionScope({ sessionDoc: session });
    return successResponse(res, auditReport, 'Full session validation audit completed.');
  } catch (error) {
    next(error);
  }
};

/**
 * Controlled Final Timetable Publishing Action:
 * 1. Checks that session is in READY_FOR_FINAL_REVIEW or COMPLETED.
 * 2. Revalidates the complete generation scope on the backend.
 * 3. Atomically replaces old active entries for ONLY the target sections.
 * 4. Preserves all other semesters and sections.
 * 5. Records publisher user, timestamp, and audit metadata.
 * 6. Broadcasts TIMETABLE_PUBLISHED and TIMETABLE_CREATED events for real-time SSE.
 *
 * POST /api/v1/admin/timetable-generator/session/:id/publish
 */
const publishSessionTimetables = async (req, res, next) => {
  try {
    const session = await TimetableGenerationSession.findById(req.params.id);
    if (!session) {
      return errorResponse(res, 'Generation session not found.', 404);
    }

    // Check if already published (idempotent protection)
    if (session.status === 'PUBLISHED') {
      return successResponse(
        res,
        {
          sessionId: session._id,
          semester: session.semester,
          status: 'PUBLISHED',
          publishedAt: session.publishedAt,
          publicationAudit: session.publicationAudit
        },
        'Timetables for this session are already published and active.'
      );
    }

    // 1. Rigorous backend scope re-validation
    const auditReport = await validateEntireSessionScope({ sessionDoc: session });
    if (!auditReport.canPublish) {
      return errorResponse(
        res,
        auditReport.summary || 'Cannot publish timetables due to unresolved conflicts or incomplete sections.',
        400,
        null,
        {
          code: 'PUBLICATION_VALIDATION_FAILED',
          conflictsCount: auditReport.conflictsCount,
          conflicts: auditReport.conflicts,
          recommendation: 'Resolve all highlighted conflicts before publishing.'
        }
      );
    }

    // 2. Prepare TimetableEntry records to insert
    const targetSectionIds = session.savedTimetables.map((s) => s.section.toString());
    const newEntriesToInsert = [];

    for (const saved of session.savedTimetables) {
      const sectionId = saved.section;
      for (const entry of saved.entries) {
        newEntriesToInsert.push({
          day: entry.day,
          period: entry.period?._id || entry.period,
          semester: session.semester,
          section: sectionId,
          subject: entry.subject?._id || entry.subject,
          faculty: entry.faculty?._id || entry.faculty,
          roomType: entry.roomType || 'Classroom',
          roomId: entry.roomId?._id || entry.roomId,
          roomDetails: entry.roomDetails || {
            roomNumber: 'Venue',
            name: 'Room',
            capacity: 50
          },
          status: 'ACTIVE',
          isCombinedClass: Boolean(entry.isCombinedClass),
          combinedSections: Array.isArray(entry.combinedSections)
            ? entry.combinedSections.map((s) => s._id || s)
            : []
        });
      }
    }

    if (newEntriesToInsert.length === 0) {
      return errorResponse(
        res,
        'Cannot publish empty timetables. No sessions found in saved classes.',
        400
      );
    }

    // 3. Atomically replace active entries for ONLY target sections
    // (strictly protecting unrelated semesters and sections from deletion)
    await TimetableEntry.deleteMany({
      semester: session.semester,
      section: { $in: targetSectionIds }
    });

    const insertedEntries = await TimetableEntry.insertMany(newEntriesToInsert);

    // 4. Update session status and record publication audit
    session.status = 'PUBLISHED';
    session.publishedAt = new Date();
    session.publishedByUser = req.user?._id;
    session.publicationAudit = {
      totalSectionsPublished: targetSectionIds.length,
      totalEntriesPublished: insertedEntries.length,
      publishedByRole: req.user?.role || 'ADMIN'
    };
    session.lastSavedAt = new Date();
    await session.save();

    // 5. Emit real-time academic events
    academicEvents.emit(ACADEMIC_EVENTS.TIMETABLE_PUBLISHED, {
      sessionId: session._id,
      semester: session.semester,
      totalSections: targetSectionIds.length,
      totalEntries: insertedEntries.length,
      publishedAt: session.publishedAt
    });
    academicEvents.emit(ACADEMIC_EVENTS.TIMETABLE_CREATED, {
      sessionId: session._id,
      semester: session.semester,
      totalPublished: insertedEntries.length
    });
    academicEvents.emit(ACADEMIC_EVENTS.TIMETABLE_UPDATED, {
      sessionId: session._id,
      semester: session.semester,
      totalPublished: insertedEntries.length
    });

    const populated = await populateSession(session);

    return successResponse(
      res,
      {
        sessionId: session._id,
        semester: session.semester,
        status: 'PUBLISHED',
        totalSectionsPublished: targetSectionIds.length,
        totalEntriesPublished: insertedEntries.length,
        publishedEntriesCount: insertedEntries.length,
        publishedAt: session.publishedAt,
        publicationAudit: session.publicationAudit,
        session: populated
      },
      `Timetable published successfully! ${insertedEntries.length} sessions across ${targetSectionIds.length} classes are now live and published.`
    );
  } catch (error) {
    next(error);
  }
};

/**
 * Re-open an earlier saved section for explicit review and manual adjustment
 * POST /api/v1/admin/timetable-generator/session/:id/reopen-section
 */
const reopenSectionForEdit = async (req, res, next) => {
  try {
    const { sectionId } = req.body;
    const session = await TimetableGenerationSession.findById(req.params.id);

    if (!session) {
      return errorResponse(res, 'Generation session not found.', 404);
    }

    if (!sectionId) {
      return errorResponse(res, 'Section ID is required.', 400);
    }

    const queueIdx = session.sectionsQueue.findIndex(
      (q) => q.section.toString() === sectionId.toString()
    );

    if (queueIdx < 0) {
      return errorResponse(res, 'Section not found in generation queue.', 404);
    }

    // Find saved entries for this section if any
    const savedRecord = session.savedTimetables.find(
      (s) => s.section.toString() === sectionId.toString()
    );

    session.currentSectionIndex = queueIdx;
    if (savedRecord && Array.isArray(savedRecord.entries)) {
      session.draftTimetable = savedRecord.entries;
    }
    session.sectionsQueue[queueIdx].status = 'DRAFT_GENERATED';
    session.status = 'IN_PROGRESS';
    session.lastSavedAt = new Date();

    await session.save();

    const populated = await populateSession(session);
    return successResponse(
      res,
      populated,
      `Class section reopened in edit mode for manual adjustment.`
    );
  } catch (error) {
    next(error);
  }
};

module.exports = {
  startSession,
  getSession,
  getActiveSession,
  generateDraft,
  validateDraft,
  saveDraft,
  replanScope,
  saveAndContinue,
  getAllSavedTimetables,
  validateSessionScope,
  publishSessionTimetables,
  reopenSectionForEdit
};

