const mongoose = require('mongoose');
const FacultyAssignment = require('../models/FacultyAssignment');
const Faculty = require('../models/Faculty');
const Subject = require('../models/Subject');
const Semester = require('../models/Semester');
const ClassSection = require('../models/ClassSection');
const Period = require('../models/Period');
const TimetableEntry = require('../models/TimetableEntry');
const { calculateSessionRequirements, validateWorkloadCapacity, calculateWeeklyCapacity } = require('../services/academicRulesService');
const { successResponse, errorResponse } = require('../utils/response');
const { academicEvents, ACADEMIC_EVENTS } = require('../utils/eventEmitter');

/**
 * Get all faculty assignments with multi-faceted filtering
 * GET /api/v1/admin/faculty-assignments
 */
const getAssignments = async (req, res, next) => {
  try {
    const {
      faculty,
      subject,
      semester,
      section,
      subjectType,
      status = 'ALL',
      search,
      sort = '-createdAt'
    } = req.query;

    const query = {};

    if (status && status !== 'ALL') {
      query.status = status.toUpperCase();
    }

    if (faculty) query.faculty = faculty;
    if (subject) query.subject = subject;
    if (semester) query.semester = semester;
    if (section) {
      query.$or = [
        { section: section },
        { combinedSections: section }
      ];
    }
    if (subjectType) query.subjectType = subjectType;

    // Optional text search by faculty name or subject code/name
    if (search && search.trim()) {
      const regex = { $regex: search.trim(), $options: 'i' };
      const [matchedFaculty, matchedSubjects] = await Promise.all([
        Faculty.find({
          $or: [{ fullName: regex }, { facultyId: regex }]
        }).distinct('_id'),
        Subject.find({
          $or: [{ name: regex }, { code: regex }]
        }).distinct('_id')
      ]);

      query.$or = [
        { faculty: { $in: matchedFaculty } },
        { subject: { $in: matchedSubjects } }
      ];
    }

    const assignments = await FacultyAssignment.find(query)
      .populate('faculty', 'fullName facultyId officialEmail designation department status')
      .populate('subject', 'name code credits subjectType requiredVenueType status')
      .populate('semester', 'name academicYear status')
      .populate('section', 'name status')
      .populate('combinedSections', 'name')
      .sort(sort)
      .lean();

    return successResponse(res, assignments, 'Faculty assignments retrieved');
  } catch (error) {
    next(error);
  }
};

/**
 * Get single faculty assignment by ID
 * GET /api/v1/admin/faculty-assignments/:id
 */
const getAssignmentById = async (req, res, next) => {
  try {
    const assignment = await FacultyAssignment.findById(req.params.id)
      .populate('faculty', 'fullName facultyId officialEmail designation department status')
      .populate('subject', 'name code credits subjectType requiredVenueType status')
      .populate('semester', 'name academicYear status')
      .populate('section', 'name status')
      .populate('combinedSections', 'name');

    if (!assignment) {
      return errorResponse(res, 'Faculty assignment not found', 404);
    }

    return successResponse(res, assignment, 'Faculty assignment retrieved');
  } catch (error) {
    next(error);
  }
};

/**
 * Create a new faculty assignment
 * POST /api/v1/admin/faculty-assignments
 */
const createAssignment = async (req, res, next) => {
  try {
    const {
      faculty,
      subject,
      semester,
      section,
      credits,
      subjectType,
      requiredVenueType,
      weeklySessions,
      sessionDurationMinutes,
      periodsPerSession,
      isCombinedClass = false,
      combinedSections = [],
      schedulingRestrictions = {},
      status = 'ACTIVE',
      availableDaysCount,
      periodsPerDayCount
    } = req.body;

    // 1. Verify Faculty
    const facultyDoc = await Faculty.findById(faculty);
    if (!facultyDoc) {
      return errorResponse(res, 'Selected faculty member was not found.', 400);
    }

    // 2. Verify Semester
    const semesterDoc = await Semester.findById(semester);
    if (!semesterDoc) {
      return errorResponse(res, 'Selected semester was not found.', 400);
    }

    // 3. Verify Subject and Semester Alignment
    const subjectDoc = await Subject.findById(subject);
    if (!subjectDoc) {
      return errorResponse(res, 'Selected subject was not found.', 400);
    }
    if (subjectDoc.semester.toString() !== semester.toString()) {
      return errorResponse(
        res,
        `Selected subject '${subjectDoc.code} - ${subjectDoc.name}' does not belong to the selected semester.`,
        400
      );
    }

    // 4. Verify ClassSection and Semester Alignment
    const sectionDoc = await ClassSection.findById(section);
    if (!sectionDoc) {
      return errorResponse(res, 'Selected class section was not found.', 400);
    }
    if (sectionDoc.semester.toString() !== semester.toString()) {
      return errorResponse(
        res,
        `Selected class section '${sectionDoc.name}' does not belong to the selected semester.`,
        400
      );
    }

    // 5. Validate Combined Sections (if configured)
    let validatedCombined = [];
    if (isCombinedClass && Array.isArray(combinedSections) && combinedSections.length > 0) {
      const otherSections = combinedSections.filter(
        (secId) => secId && secId.toString() !== section.toString()
      );
      if (otherSections.length > 0) {
        const foundCombined = await ClassSection.find({
          _id: { $in: otherSections },
          semester: semester
        });
        if (foundCombined.length !== otherSections.length) {
          return errorResponse(
            res,
            'These sections cannot share this subject under the current configuration: One or more combined sections were not found or belong to a different semester.',
            400,
            null,
            { code: 'INVALID_COMBINED_CONFIGURATION' }
          );
        }
        validatedCombined = foundCombined.map((s) => s._id);
      }
    }

    // 6. Check Duplicate Assignment
    // Exact duplicate check
    const existingExact = await FacultyAssignment.findOne({
      faculty,
      subject,
      section,
      semester,
      status: 'ACTIVE'
    });
    if (existingExact) {
      if (req.body.idempotent === true || req.headers['x-idempotent'] === 'true') {
        // Safe Idempotent Update for repeated autosave / retry requests
        const resolvedCredits = Number(credits !== undefined && credits !== null ? credits : (subjectDoc.credits || existingExact.credits || 3));
        const resolvedType = subjectType || subjectDoc.subjectType || existingExact.subjectType || 'Theory';
        const resolvedVenue = requiredVenueType || subjectDoc.requiredVenueType || existingExact.requiredVenueType || (resolvedType === 'Practical' || resolvedType === 'Lab' ? 'Lab' : 'Classroom');

        const reqs = calculateSessionRequirements({
          credits: resolvedCredits,
          subjectType: resolvedType,
          customVenueType: resolvedVenue,
          customWeeklySessions: weeklySessions
        });

        existingExact.credits = reqs.credits;
        existingExact.subjectType = reqs.subjectType;
        existingExact.requiredVenueType = reqs.requiredVenueType;
        existingExact.weeklySessions = reqs.weeklySessions;
        existingExact.sessionDurationMinutes = reqs.sessionDurationMinutes;
        existingExact.periodsPerSession = reqs.periodsPerSession;
        if (isCombinedClass !== undefined) existingExact.isCombinedClass = Boolean(isCombinedClass);
        if (validatedCombined.length > 0) existingExact.combinedSections = validatedCombined;
        if (schedulingRestrictions) {
          existingExact.schedulingRestrictions = {
            ...existingExact.schedulingRestrictions,
            ...schedulingRestrictions
          };
        }
        await existingExact.save();

        const populated = await FacultyAssignment.findById(existingExact._id)
          .populate('faculty', 'fullName facultyId officialEmail designation department status')
          .populate('subject', 'name code credits subjectType requiredVenueType status')
          .populate('semester', 'name academicYear status')
          .populate('section', 'name status')
          .populate('combinedSections', 'name');

        return successResponse(res, populated, 'Faculty assignment updated successfully (idempotent)', 200);
      }

      return errorResponse(
        res,
        `Duplicate assignment: This assignment already exists. You can edit the existing assignment. (${facultyDoc.fullName} is already assigned to teach ${subjectDoc.code} for section ${sectionDoc.name}).`,
        409,
        null,
        {
          code: 'DUPLICATE_FACULTY_ASSIGNMENT',
          existingAssignmentId: existingExact._id
        }
      );
    }

    // Check if another faculty is already teaching this exact subject and section
    if (!isCombinedClass) {
      const existingOtherFaculty = await FacultyAssignment.findOne({
        subject,
        section,
        semester,
        faculty: { $ne: faculty },
        status: 'ACTIVE'
      }).populate('faculty', 'fullName facultyId');

      if (existingOtherFaculty) {
        const assignedName = existingOtherFaculty.faculty?.fullName || 'Another faculty member';
        return errorResponse(
          res,
          `Section '${sectionDoc.name}' is already assigned to ${assignedName} for subject '${subjectDoc.code} - ${subjectDoc.name}'. To share this cohort, enable combined class or update the existing assignment.`,
          409,
          null,
          {
            code: 'SECTION_SUBJECT_ALREADY_ASSIGNED',
            assignedFaculty: assignedName,
            existingAssignmentId: existingOtherFaculty._id
          }
        );
      }
    }

    // 7. Calculate Academic Credit and Session Rules
    const resolvedCredits = Number(credits !== undefined && credits !== null ? credits : (subjectDoc.credits || 3));
    const resolvedType = subjectType || subjectDoc.subjectType || 'Theory';
    const resolvedVenue = requiredVenueType || subjectDoc.requiredVenueType || (resolvedType === 'Practical' || resolvedType === 'Lab' ? 'Lab' : 'Classroom');

    const reqs = calculateSessionRequirements({
      credits: resolvedCredits,
      subjectType: resolvedType,
      customVenueType: resolvedVenue,
      customWeeklySessions: weeklySessions
    });

    if (reqs.hasConflict && req.body.idempotent !== true && req.headers['x-idempotent'] !== 'true' && weeklySessions !== undefined) {
      return errorResponse(
        res,
        reqs.conflictMessage,
        400,
        null,
        {
          code: 'CREDIT_SESSION_INCONSISTENCY',
          credits: resolvedCredits,
          weeklySessions: Number(weeklySessions),
          expectedWeeklySessions: reqs.weeklySessions
        }
      );
    }

    const finalWeeklySessions = reqs.weeklySessions;
    const finalDuration = reqs.sessionDurationMinutes;
    const finalPeriodsPerSession = reqs.periodsPerSession;

    // 8. Validate Workload Feasibility / Capacity
    const capacityCheck = validateWorkloadCapacity({
      weeklySessions: finalWeeklySessions,
      periodsPerSession: finalPeriodsPerSession,
      availableDaysCount: availableDaysCount || 6,
      periodsPerDayCount: periodsPerDayCount || 7,
      maxSessionsPerDay: schedulingRestrictions?.maxSessionsPerDay || (reqs.isLab ? 1 : 2),
      preferredDays: schedulingRestrictions?.preferredDays
    });

    if (!capacityCheck.isFeasible) {
      return errorResponse(
        res,
        capacityCheck.message,
        400,
        null,
        {
          code: capacityCheck.code,
          recommendation: capacityCheck.recommendation,
          capacityDetails: capacityCheck.capacityDetails
        }
      );
    }

    // 9. Create and Save Assignment
    const assignment = new FacultyAssignment({
      faculty,
      subject,
      semester,
      section,
      credits: reqs.credits,
      subjectType: reqs.subjectType,
      requiredVenueType: reqs.requiredVenueType,
      weeklySessions: finalWeeklySessions,
      sessionDurationMinutes: finalDuration,
      periodsPerSession: finalPeriodsPerSession,
      isCombinedClass: Boolean(isCombinedClass),
      combinedSections: validatedCombined,
      schedulingRestrictions: {
        maxSessionsPerDay: schedulingRestrictions.maxSessionsPerDay || (reqs.isLab ? 1 : 2),
        preferredDays: schedulingRestrictions.preferredDays || [],
        consecutivePeriodsAllowed: reqs.isLab ? true : (schedulingRestrictions.consecutivePeriodsAllowed !== false),
        notes: schedulingRestrictions.notes || ''
      },
      status
    });

    await assignment.save();

    // 10. Synchronize Faculty Model references (assignedSubjects & assignedSections)
    await Faculty.findByIdAndUpdate(faculty, {
      $addToSet: {
        assignedSubjects: subject,
        assignedSections: section
      }
    });

    const populated = await FacultyAssignment.findById(assignment._id)
      .populate('faculty', 'fullName facultyId officialEmail designation department status')
      .populate('subject', 'name code credits subjectType requiredVenueType status')
      .populate('semester', 'name academicYear status')
      .populate('section', 'name status')
      .populate('combinedSections', 'name');

    academicEvents.emit(ACADEMIC_EVENTS.FACULTY_ASSIGNMENT_CREATED, populated);

    return successResponse(res, populated, 'Faculty assignment created successfully', 201);
  } catch (error) {
    if (error.code === 11000) {
      return errorResponse(
        res,
        'Duplicate assignment: This faculty member is already assigned to this subject, section, and semester.',
        409
      );
    }
    next(error);
  }
};

/**
 * Update an existing faculty assignment
 * PUT /api/v1/admin/faculty-assignments/:id
 */
const updateAssignment = async (req, res, next) => {
  try {
    const assignment = await FacultyAssignment.findById(req.params.id);
    if (!assignment) {
      return errorResponse(res, 'Faculty assignment not found', 404);
    }

    const {
      faculty = assignment.faculty,
      subject = assignment.subject,
      semester = assignment.semester,
      section = assignment.section,
      credits,
      subjectType,
      requiredVenueType,
      weeklySessions,
      sessionDurationMinutes,
      periodsPerSession,
      isCombinedClass,
      combinedSections,
      schedulingRestrictions,
      status
    } = req.body;

    // Validate foreign references if changed
    if (faculty && faculty.toString() !== assignment.faculty.toString()) {
      const facExists = await Faculty.findById(faculty);
      if (!facExists) return errorResponse(res, 'Selected faculty member was not found.', 400);
      assignment.faculty = faculty;
    }

    if (semester && semester.toString() !== assignment.semester.toString()) {
      const semExists = await Semester.findById(semester);
      if (!semExists) return errorResponse(res, 'Selected semester was not found.', 400);
      assignment.semester = semester;
    }

    if (subject && subject.toString() !== assignment.subject.toString()) {
      const subDoc = await Subject.findById(subject);
      if (!subDoc) return errorResponse(res, 'Selected subject was not found.', 400);
      if (subDoc.semester.toString() !== assignment.semester.toString()) {
        return errorResponse(res, 'Selected subject does not belong to the assignment semester.', 400);
      }
      assignment.subject = subject;
    }

    if (section && section.toString() !== assignment.section.toString()) {
      const secDoc = await ClassSection.findById(section);
      if (!secDoc) return errorResponse(res, 'Selected class section was not found.', 400);
      if (secDoc.semester.toString() !== assignment.semester.toString()) {
        return errorResponse(res, 'Selected section does not belong to the assignment semester.', 400);
      }
      assignment.section = section;
    }

    // Check duplicate excluding self
    const duplicate = await FacultyAssignment.findOne({
      _id: { $ne: req.params.id },
      faculty: assignment.faculty,
      subject: assignment.subject,
      section: assignment.section,
      semester: assignment.semester,
      status: 'ACTIVE'
    });
    if (duplicate) {
      return errorResponse(
        res,
        'Duplicate assignment: An active assignment with these parameters already exists.',
        409
      );
    }

    // Recalculate credit/session requirements if updated
    if (credits !== undefined || subjectType !== undefined || requiredVenueType !== undefined || weeklySessions !== undefined) {
      const newCredits = credits !== undefined && credits !== null ? Number(credits) : assignment.credits;
      const newType = subjectType !== undefined ? subjectType : assignment.subjectType;
      const newVenue = requiredVenueType !== undefined ? requiredVenueType : assignment.requiredVenueType;

      const reqs = calculateSessionRequirements({
        credits: newCredits,
        subjectType: newType,
        customVenueType: newVenue,
        customWeeklySessions: weeklySessions !== undefined ? weeklySessions : null
      });

      if (reqs.hasConflict && req.body.idempotent !== true && req.headers['x-idempotent'] !== 'true' && weeklySessions !== undefined) {
        return errorResponse(
          res,
          reqs.conflictMessage,
          400,
          null,
          {
            code: 'CREDIT_SESSION_INCONSISTENCY',
            credits: reqs.credits,
            weeklySessions: Number(weeklySessions),
            expectedWeeklySessions: reqs.weeklySessions
          }
        );
      }

      assignment.credits = reqs.credits;
      assignment.subjectType = reqs.subjectType;
      assignment.requiredVenueType = reqs.requiredVenueType;
      assignment.weeklySessions = reqs.weeklySessions;
      assignment.sessionDurationMinutes = reqs.sessionDurationMinutes;
      assignment.periodsPerSession = reqs.periodsPerSession;
    } else {
      if (sessionDurationMinutes !== undefined) assignment.sessionDurationMinutes = sessionDurationMinutes;
      if (periodsPerSession !== undefined) assignment.periodsPerSession = periodsPerSession;
    }

    if (isCombinedClass !== undefined) {
      assignment.isCombinedClass = Boolean(isCombinedClass);
    }

    if (combinedSections !== undefined && Array.isArray(combinedSections)) {
      if (assignment.isCombinedClass && combinedSections.length > 0) {
        const otherSections = combinedSections.filter(
          (secId) => secId && secId.toString() !== assignment.section.toString()
        );
        if (otherSections.length > 0) {
          const foundCombined = await ClassSection.find({
            _id: { $in: otherSections },
            semester: assignment.semester
          });
          if (foundCombined.length !== otherSections.length) {
            return errorResponse(
              res,
              'These sections cannot share this subject under the current configuration: One or more combined sections were not found or belong to a different semester.',
              400,
              null,
              { code: 'INVALID_COMBINED_CONFIGURATION' }
            );
          }
          assignment.combinedSections = foundCombined.map((s) => s._id);
        } else {
          assignment.combinedSections = [];
        }
      } else {
        assignment.combinedSections = [];
        assignment.isCombinedClass = false;
      }
    }

    if (schedulingRestrictions) {
      assignment.schedulingRestrictions = {
        ...assignment.schedulingRestrictions,
        ...schedulingRestrictions
      };
    }

    if (status) {
      assignment.status = status.toUpperCase();
    }

    await assignment.save();

    // Ensure faculty array contains the subject & section
    await Faculty.findByIdAndUpdate(assignment.faculty, {
      $addToSet: {
        assignedSubjects: assignment.subject,
        assignedSections: assignment.section
      }
    });

    const populated = await FacultyAssignment.findById(assignment._id)
      .populate('faculty', 'fullName facultyId officialEmail designation department status')
      .populate('subject', 'name code credits subjectType requiredVenueType status')
      .populate('semester', 'name academicYear status')
      .populate('section', 'name status')
      .populate('combinedSections', 'name');

    academicEvents.emit(ACADEMIC_EVENTS.FACULTY_ASSIGNMENT_UPDATED, populated);

    return successResponse(res, populated, 'Faculty assignment updated successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * Toggle status of a faculty assignment (ACTIVE <-> INACTIVE)
 * PATCH /api/v1/admin/faculty-assignments/:id/status
 */
const toggleAssignmentStatus = async (req, res, next) => {
  try {
    const assignment = await FacultyAssignment.findById(req.params.id);
    if (!assignment) {
      return errorResponse(res, 'Faculty assignment not found', 404);
    }

    assignment.status = assignment.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    await assignment.save();

    const populated = await FacultyAssignment.findById(assignment._id)
      .populate('faculty', 'fullName facultyId officialEmail designation department status')
      .populate('subject', 'name code credits subjectType requiredVenueType status')
      .populate('semester', 'name academicYear status')
      .populate('section', 'name status')
      .populate('combinedSections', 'name');

    academicEvents.emit(ACADEMIC_EVENTS.FACULTY_ASSIGNMENT_UPDATED, populated);

    return successResponse(
      res,
      populated,
      `Assignment marked as ${assignment.status}`
    );
  } catch (error) {
    next(error);
  }
};

/**
 * Delete a faculty assignment with referential integrity guard
 * DELETE /api/v1/admin/faculty-assignments/:id
 */
const deleteAssignment = async (req, res, next) => {
  try {
    const assignment = await FacultyAssignment.findById(req.params.id)
      .populate('faculty', 'fullName')
      .populate('subject', 'name code')
      .populate('section', 'name');

    // Handle uncombining if a participating non-primary section is being deleted
    if (req.query.section && assignment.isCombinedClass) {
      const sectionQueryStr = req.query.section.toString();
      if (assignment.section.toString() !== sectionQueryStr) {
        const remainingCombined = (assignment.combinedSections || []).filter(
          (s) => (s._id || s).toString() !== sectionQueryStr
        );
        assignment.combinedSections = remainingCombined;
        if (remainingCombined.length <= 1) {
          assignment.isCombinedClass = false;
        }
        await assignment.save();
        academicEvents.emit(ACADEMIC_EVENTS.FACULTY_ASSIGNMENT_UPDATED, assignment);
        return successResponse(res, assignment, 'Section removed from combined class successfully');
      }
    }

    // Check if there are active timetable entries linked to this assignment
    const timetableUsage = await TimetableEntry.countDocuments({
      faculty: assignment.faculty?._id || assignment.faculty,
      subject: assignment.subject?._id || assignment.subject,
      section: assignment.section?._id || assignment.section,
      semester: assignment.semester,
      status: 'ACTIVE'
    });

    if (timetableUsage > 0) {
      return errorResponse(
        res,
        `Cannot delete assignment for ${assignment.faculty?.fullName || 'Faculty'} (${assignment.subject?.code || 'Subject'} - ${assignment.section?.name || 'Section'}). It is currently scheduled in ${timetableUsage} active timetable session(s). Please remove or reassign these sessions first.`,
        400,
        null,
        {
          code: 'REFERENTIAL_INTEGRITY_VIOLATION',
          timetableUsageCount: timetableUsage,
          recommendation: 'Remove or reschedule the timetable sessions linked to this assignment before deleting.'
        }
      );
    }

    const { faculty: facultyId, subject: subjectId, section: sectionId } = assignment;

    await assignment.deleteOne();

    // Check if faculty has other active assignments for this subject/section
    const remainingSubjectAssignments = await FacultyAssignment.countDocuments({
      faculty: facultyId,
      subject: subjectId
    });
    if (remainingSubjectAssignments === 0) {
      await Faculty.findByIdAndUpdate(facultyId, {
        $pull: { assignedSubjects: subjectId }
      });
    }

    const remainingSectionAssignments = await FacultyAssignment.countDocuments({
      faculty: facultyId,
      section: sectionId
    });
    if (remainingSectionAssignments === 0) {
      await Faculty.findByIdAndUpdate(facultyId, {
        $pull: { assignedSections: sectionId }
      });
    }

    academicEvents.emit(ACADEMIC_EVENTS.FACULTY_ASSIGNMENT_DELETED, { id: req.params.id });

    return successResponse(res, null, 'Faculty assignment deleted successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * Bulk delete faculty assignments with referential integrity guard
 * DELETE /api/v1/admin/faculty-assignments/bulk
 */
const bulkDeleteAssignments = async (req, res, next) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return errorResponse(res, 'Please provide an array of assignment IDs to delete.', 400);
    }

    const invalidIds = ids.filter((id) => !id || !mongoose.Types.ObjectId.isValid(id));
    if (invalidIds.length > 0) {
      return errorResponse(res, 'One or more provided assignment IDs are invalid.', 400);
    }

    const uniqueIds = Array.from(new Set(ids.map((id) => id.toString())));
    const assignments = await FacultyAssignment.find({ _id: { $in: uniqueIds } })
      .populate('faculty', 'fullName')
      .populate('subject', 'name code')
      .populate('section', 'name');

    if (assignments.length === 0) {
      return errorResponse(res, 'None of the specified assignments were found.', 404);
    }

    // Check each for active timetable sessions
    const blockedItems = [];
    const safeToDelete = [];

    for (const assign of assignments) {
      const count = await TimetableEntry.countDocuments({
        faculty: assign.faculty?._id || assign.faculty,
        subject: assign.subject?._id || assign.subject,
        section: assign.section?._id || assign.section,
        semester: assign.semester,
        status: 'ACTIVE'
      });

      if (count > 0) {
        blockedItems.push({
          id: assign._id,
          label: `${assign.faculty?.fullName || 'Faculty'} - ${assign.subject?.code || 'Subject'} (${assign.section?.name || 'Section'})`,
          activeSessionsCount: count
        });
      } else {
        safeToDelete.push(assign);
      }
    }

    if (safeToDelete.length === 0) {
      return errorResponse(
        res,
        `Cannot delete any of the selected assignments. All ${blockedItems.length} selected assignment(s) are currently scheduled in active timetable sessions.`,
        400,
        null,
        {
          code: 'REFERENTIAL_INTEGRITY_VIOLATION',
          details: { blockedAssignments: blockedItems }
        }
      );
    }

    const safeIds = safeToDelete.map((a) => a._id);
    const deleteResult = await FacultyAssignment.deleteMany({ _id: { $in: safeIds } });

    academicEvents.emit(ACADEMIC_EVENTS.FACULTY_ASSIGNMENT_DELETED, {
      ids: safeIds.map((id) => id.toString()),
      deletedCount: deleteResult.deletedCount
    });

    const isPartial = blockedItems.length > 0;
    const message = isPartial
      ? `${deleteResult.deletedCount} assignment(s) deleted successfully. ${blockedItems.length} assignment(s) could not be deleted because they are scheduled in active timetables.`
      : `${deleteResult.deletedCount} assignment(s) deleted successfully.`;

    return successResponse(
      res,
      {
        deletedCount: deleteResult.deletedCount,
        deletedIds: safeIds.map((id) => id.toString()),
        blockedCount: blockedItems.length,
        blockedItems,
        isPartial
      },
      message
    );
  } catch (error) {
    next(error);
  }
};

/**
 * Dynamic calculation helper endpoint for frontend preview
 * POST /api/v1/admin/faculty-assignments/calculate-requirements
 */
const calculateRequirementsEndpoint = async (req, res, next) => {
  try {
    const {
      credits,
      subjectType,
      customVenueType,
      customWeeklySessions,
      weeklySessions,
      availableDaysCount = 6,
      periodsPerDayCount = 7,
      maxSessionsPerDay = 1,
      preferredDays = null
    } = req.body;

    const requestedSessions = customWeeklySessions !== undefined ? customWeeklySessions : weeklySessions;

    const reqs = calculateSessionRequirements({
      credits: Number(credits) || 3,
      subjectType: subjectType || 'Theory',
      customVenueType,
      customWeeklySessions: requestedSessions !== undefined ? Number(requestedSessions) : undefined
    });

    const capacity = validateWorkloadCapacity({
      weeklySessions: reqs.weeklySessions,
      periodsPerSession: reqs.periodsPerSession,
      availableDaysCount: Number(availableDaysCount) || 6,
      periodsPerDayCount: Number(periodsPerDayCount) || 7,
      maxSessionsPerDay: Number(maxSessionsPerDay) || (reqs.isLab ? 1 : 2),
      preferredDays
    });

    return successResponse(
      res,
      {
        requirements: reqs,
        capacity,
        hasConflict: Boolean(reqs.hasConflict),
        conflictMessage: reqs.conflictMessage || null
      },
      'Session requirements calculated'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * Capacity summary for a specific semester and section
 * GET /api/v1/admin/faculty-assignments/capacity-summary
 */
const getCapacitySummary = async (req, res, next) => {
  try {
    const { semester, section } = req.query;
    const query = { status: 'ACTIVE' };
    if (semester) query.semester = semester;
    if (section) {
      query.$or = [
        { section: section },
        { combinedSections: section }
      ];
    }

    const assignments = await FacultyAssignment.find(query)
      .populate('subject', 'name code')
      .populate('faculty', 'fullName designation')
      .lean();

    let totalCredits = 0;
    let totalWeeklySessions = 0;
    let totalWeeklyMinutes = 0;
    let totalWeeklyPeriods = 0;
    let theorySessions = 0;
    let labSessions = 0;
    let labPeriods = 0;
    let theoryPeriods = 0;

    for (const a of assignments) {
      const isLab = a.subjectType === 'Practical' || a.subjectType === 'Lab';
      const cr = Number(a.credits) || 3;
      const sess = isLab ? 2 : (a.weeklySessions || cr);
      const periods = isLab ? sess * 2 : sess;

      totalCredits += cr;
      totalWeeklySessions += sess;
      totalWeeklyMinutes += sess * (isLab ? 100 : 50);
      totalWeeklyPeriods += periods;

      if (isLab) {
        labSessions += sess;
        labPeriods += periods;
      } else {
        theorySessions += sess;
        theoryPeriods += periods;
      }
    }

    const activePeriods = await Period.find({ status: 'ACTIVE', isBreak: { $ne: true } }).lean();
    const capacityInfo = calculateWeeklyCapacity({ periods: activePeriods });
    const totalWeeklyPeriodCapacity = capacityInfo.maxWeeklyPeriods || (activePeriods.length * 5 + 3);

    return successResponse(
      res,
      {
        totalAssignmentsCount: assignments.length,
        totalCredits,
        totalWeeklySessions,
        totalWeeklyMinutes,
        totalWeeklyPeriods,
        breakdown: {
          theorySessions,
          theoryPeriods,
          labSessions,
          labPeriods
        },
        capacity: {
          standardPeriodsPerDay: capacityInfo.activeTeachingPeriodsCount || 7,
          workingDaysCount: capacityInfo.workingDays?.length || 6,
          totalWeeklyPeriodCapacity,
          capacityFormula: capacityInfo.capacityFormulaDescription,
          utilizationPercentage: totalWeeklyPeriodCapacity > 0
            ? Math.round((totalWeeklyPeriods / totalWeeklyPeriodCapacity) * 100)
            : 0,
          isOverAllocated: totalWeeklyPeriods > totalWeeklyPeriodCapacity
        }
      },
      'Capacity summary retrieved'
    );
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAssignments,
  getAssignmentById,
  createAssignment,
  updateAssignment,
  toggleAssignmentStatus,
  deleteAssignment,
  bulkDeleteAssignments,
  calculateRequirementsEndpoint,
  getCapacitySummary
};
