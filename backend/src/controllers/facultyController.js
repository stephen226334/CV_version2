const mongoose = require('mongoose');
const Faculty = require('../models/Faculty');
const TimetableEntry = require('../models/TimetableEntry');
const { generateOfficialEmail, DEFAULT_PASSWORD } = require('../services/facultyCredentialService');
const { sendFacultyCredentialsEmail } = require('../services/emailService');
const { successResponse, errorResponse } = require('../utils/response');
const { academicEvents, ACADEMIC_EVENTS } = require('../utils/eventEmitter');
const { sortTimetableEntries } = require('../utils/timetableSort');

/**
 * Get all faculty members with search and filter
 * GET /api/v1/admin/faculty
 */
const getFacultyList = async (req, res, next) => {
  try {
    const { search, status, sort = 'fullName' } = req.query;
    const query = {};

    if (status && ['ACTIVE', 'INACTIVE'].includes(status.toUpperCase())) {
      query.status = status.toUpperCase();
    }

    if (search) {
      query.$or = [
        { fullName: { $regex: search, $options: 'i' } },
        { facultyId: { $regex: search, $options: 'i' } },
        { officialEmail: { $regex: search, $options: 'i' } },
        { designation: { $regex: search, $options: 'i' } }
      ];
    }

    const faculty = await Faculty.find(query)
      .populate('assignedSubjects', 'name code')
      .populate('assignedSections', 'name')
      .sort(sort)
      .lean();

    return successResponse(res, faculty, 'Faculty list retrieved');
  } catch (error) {
    next(error);
  }
};

/**
 * Get single faculty by ID with detailed academic assignments and schedule
 * GET /api/v1/admin/faculty/:id
 */
const getFacultyById = async (req, res, next) => {
  try {
    const faculty = await Faculty.findById(req.params.id)
      .populate('assignedSubjects', 'name code status')
      .populate('assignedSections', 'name status');

    if (!faculty) {
      return errorResponse(res, 'Faculty member not found', 404);
    }

    // Also fetch faculty's weekly timetable entries
    const timetable = await TimetableEntry.find({
      faculty: req.params.id,
      status: 'ACTIVE'
    })
      .populate('period', 'periodNumber startTime endTime order label')
      .populate('subject', 'name code')
      .populate('section', 'name')
      .populate('semester', 'name academicYear')
      .lean();

    const facultyData = faculty.toJSON();
    facultyData.timetable = sortTimetableEntries(timetable);

    return successResponse(res, facultyData, 'Faculty details retrieved');
  } catch (error) {
    next(error);
  }
};

/**
 * Create new Faculty account + credentials + delivery
 * POST /api/v1/admin/faculty
 */
const createFaculty = async (req, res, next) => {
  try {
    const {
      fullName,
      personalEmail,
      facultyId,
      phone,
      designation,
      department = 'Computer Science',
      assignedSubjects = [],
      assignedSections = [],
      status = 'ACTIVE'
    } = req.body;

    const formattedFacultyId = facultyId.trim().toUpperCase();
    const formattedPersonalEmail = personalEmail.trim().toLowerCase();

    // Check duplicate facultyId
    const existingId = await Faculty.findOne({ facultyId: formattedFacultyId });
    if (existingId) {
      return errorResponse(res, `Faculty ID '${formattedFacultyId}' is already registered.`, 409);
    }

    // Check duplicate personalEmail
    const existingPersonalEmail = await Faculty.findOne({ personalEmail: formattedPersonalEmail });
    if (existingPersonalEmail) {
      return errorResponse(res, `Personal email '${formattedPersonalEmail}' is already associated with another faculty member.`, 409);
    }

    // Generate unique official Campus Synq email
    const officialEmail = await generateOfficialEmail(fullName.trim());

    // Create faculty record (password is automatically hashed via pre-save hook)
    const faculty = new Faculty({
      fullName: fullName.trim(),
      facultyId: formattedFacultyId,
      personalEmail: formattedPersonalEmail,
      officialEmail,
      phone: phone.trim(),
      department: department.trim() || 'Computer Science',
      designation: designation.trim(),
      password: DEFAULT_PASSWORD,
      role: 'HOD_FACULTY',
      status: status.toUpperCase(),
      assignedSubjects,
      assignedSections,
      emailDeliveryStatus: 'PENDING'
    });

    await faculty.save();

    // Send credentials to personal email
    const mailResult = await sendFacultyCredentialsEmail({
      fullName: faculty.fullName,
      personalEmail: faculty.personalEmail,
      officialEmail: faculty.officialEmail,
      temporaryPassword: DEFAULT_PASSWORD
    });

    if (mailResult.success) {
      faculty.emailDeliveryStatus = 'SENT';
      faculty.lastEmailSentAt = new Date();
    } else {
      faculty.emailDeliveryStatus = 'FAILED';
    }
    await faculty.save();

    const populated = await Faculty.findById(faculty._id)
      .populate('assignedSubjects', 'name code')
      .populate('assignedSections', 'name');

    academicEvents.emit(ACADEMIC_EVENTS.FACULTY_UPDATED, populated);

    const message = mailResult.success
      ? 'Faculty created successfully. Official credentials dispatched to personal email.'
      : 'Faculty created successfully. Note: Credential email delivery encountered an issue; you can use Resend Credentials at any time.';

    return successResponse(res, populated, message, 201);
  } catch (error) {
    next(error);
  }
};

/**
 * Update Faculty details and assignments
 * PUT /api/v1/admin/faculty/:id
 */
const updateFaculty = async (req, res, next) => {
  try {
    const {
      fullName,
      facultyId,
      personalEmail,
      phone,
      designation,
      department,
      assignedSubjects,
      assignedSections,
      status
    } = req.body;

    const faculty = await Faculty.findById(req.params.id);
    if (!faculty) {
      return errorResponse(res, 'Faculty member not found', 404);
    }

    if (facultyId && facultyId.trim().toUpperCase() !== faculty.facultyId) {
      const formattedFacultyId = facultyId.trim().toUpperCase();
      const duplicateId = await Faculty.findOne({
        _id: { $ne: req.params.id },
        facultyId: formattedFacultyId
      });
      if (duplicateId) {
        return errorResponse(res, `Faculty ID '${formattedFacultyId}' is already registered to another faculty member.`, 409);
      }
      faculty.facultyId = formattedFacultyId;
    }

    if (personalEmail && personalEmail.trim().toLowerCase() !== faculty.personalEmail) {
      const duplicate = await Faculty.findOne({
        _id: { $ne: req.params.id },
        personalEmail: personalEmail.trim().toLowerCase()
      });
      if (duplicate) {
        return errorResponse(res, `Personal email '${personalEmail.trim().toLowerCase()}' is already in use.`, 409);
      }
      faculty.personalEmail = personalEmail.trim().toLowerCase();
    }

    if (fullName) faculty.fullName = fullName.trim();
    if (phone) faculty.phone = phone.trim();
    if (designation) faculty.designation = designation.trim();
    if (department) faculty.department = department.trim();
    if (assignedSubjects !== undefined) faculty.assignedSubjects = assignedSubjects;
    if (assignedSections !== undefined) faculty.assignedSections = assignedSections;
    if (status) faculty.status = status.toUpperCase();

    await faculty.save();

    const populated = await Faculty.findById(faculty._id)
      .populate('assignedSubjects', 'name code')
      .populate('assignedSections', 'name');

    academicEvents.emit(ACADEMIC_EVENTS.FACULTY_UPDATED, populated);

    return successResponse(res, populated, 'Faculty member updated successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * Delete / Deactivate Faculty with referential integrity guard
 * DELETE /api/v1/admin/faculty/:id
 */
const deleteFaculty = async (req, res, next) => {
  try {
    const faculty = await Faculty.findById(req.params.id);
    if (!faculty) {
      return errorResponse(res, 'Faculty member not found', 404);
    }

    // Check if faculty is referenced in any timetable sessions
    const timetableCount = await TimetableEntry.countDocuments({
      faculty: req.params.id,
      status: 'ACTIVE'
    });

    if (timetableCount > 0) {
      return errorResponse(
        res,
        `Cannot delete faculty member '${faculty.fullName}'. They are currently assigned to ${timetableCount} active timetable session(s). Please reassign or delete these sessions, or deactivate the faculty status to INACTIVE instead.`,
        400,
        null,
        {
          code: 'REFERENTIAL_INTEGRITY_VIOLATION',
          details: { activeTimetableSessions: timetableCount },
          recommendation: 'Reassign active timetable sessions or change faculty status to INACTIVE instead of deleting.'
        }
      );
    }

    const FacultyAssignment = require('../models/FacultyAssignment');
    await FacultyAssignment.deleteMany({ faculty: req.params.id });

    await faculty.deleteOne();
    return successResponse(res, null, `Faculty '${faculty.fullName}' deleted successfully`);
  } catch (error) {
    next(error);
  }
};

/**
 * Resend Credentials to Faculty Personal Email
 * POST /api/v1/admin/faculty/:id/resend-credentials
 */
const resendCredentials = async (req, res, next) => {
  try {
    const faculty = await Faculty.findById(req.params.id);
    if (!faculty) {
      return errorResponse(res, 'Faculty member not found', 404);
    }

    const mailResult = await sendFacultyCredentialsEmail({
      fullName: faculty.fullName,
      personalEmail: faculty.personalEmail,
      officialEmail: faculty.officialEmail,
      temporaryPassword: DEFAULT_PASSWORD
    });

    faculty.lastEmailSentAt = new Date();
    faculty.emailDeliveryStatus = mailResult.success ? 'SENT' : 'FAILED';
    await faculty.save();

    if (mailResult.success) {
      return successResponse(
        res,
        {
          officialEmail: faculty.officialEmail,
          personalEmail: faculty.personalEmail,
          emailDeliveryStatus: faculty.emailDeliveryStatus
        },
        `Credentials successfully resent to ${faculty.personalEmail}.`
      );
    } else {
      return errorResponse(
        res,
        `Failed to deliver email: ${mailResult.error || 'SMTP Connection Error'}. Please verify mail configuration.`,
        500
      );
    }
  } catch (error) {
    next(error);
  }
};

/**
 * Get Weekly Timetable for a specific Faculty
 * GET /api/v1/admin/faculty/:id/timetable
 */
const getFacultyTimetable = async (req, res, next) => {
  try {
    const faculty = await Faculty.findById(req.params.id).select('fullName facultyId officialEmail designation');
    if (!faculty) {
      return errorResponse(res, 'Faculty member not found', 404);
    }

    const entries = await TimetableEntry.find({
      faculty: req.params.id,
      status: 'ACTIVE'
    })
      .populate('period')
      .populate('subject', 'name code')
      .populate('section', 'name')
      .populate('semester', 'name academicYear')
      .lean();

    const sortedEntries = sortTimetableEntries(entries);

    // Deduplicate combined class sessions for unified faculty view
    const deduplicatedMap = new Map();
    for (const entry of sortedEntries) {
      const key = `${entry.day}|${(entry.period?._id || entry.period)?.toString()}`;
      if (!deduplicatedMap.has(key)) {
        deduplicatedMap.set(key, { ...entry });
      } else {
        const existing = deduplicatedMap.get(key);
        const isSameSubject = (entry.subject?._id || entry.subject)?.toString() === (existing.subject?._id || existing.subject)?.toString();
        if (entry.isCombinedClass || existing.isCombinedClass || isSameSubject) {
          const sec1Name = existing.section?.name || 'Class 1';
          const sec2Name = entry.section?.name || 'Class 2';
          if (!sec1Name.includes(sec2Name)) {
            existing.section = {
              ...existing.section,
              name: `${sec1Name} & ${sec2Name}`,
              isCombined: true
            };
          }
          existing.isCombinedClass = true;
        }
      }
    }

    return successResponse(
      res,
      { faculty, timetable: Array.from(deduplicatedMap.values()) },
      'Faculty timetable retrieved'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * Bulk delete faculty members with referential integrity guard
 * DELETE /api/v1/admin/faculty/bulk
 */
const bulkDeleteFaculty = async (req, res, next) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return errorResponse(res, 'Please provide an array of faculty IDs to delete.', 400);
    }

    const invalidIds = ids.filter((id) => !id || !mongoose.Types.ObjectId.isValid(id));
    if (invalidIds.length > 0) {
      return errorResponse(res, 'One or more faculty IDs are invalid.', 400);
    }

    const uniqueIds = Array.from(new Set(ids.map((id) => id.toString())));
    const facultyMembers = await Faculty.find({ _id: { $in: uniqueIds } });
    if (facultyMembers.length === 0) {
      return errorResponse(res, 'None of the specified faculty members were found.', 404);
    }

    // Check usage in TimetableEntry (primary and substitute)
    const referencedPrimary = await TimetableEntry.find({ faculty: { $in: uniqueIds }, status: 'ACTIVE' }).distinct('faculty');
    const referencedSub = await TimetableEntry.find({ substituteFaculty: { $in: uniqueIds }, status: 'ACTIVE' }).distinct('substituteFaculty');
    const allReferenced = new Set([...referencedPrimary, ...referencedSub].map((id) => id.toString()));

    const blockedItems = facultyMembers.filter((f) => allReferenced.has(f._id.toString()));
    const safeToDelete = facultyMembers.filter((f) => !allReferenced.has(f._id.toString()));

    if (safeToDelete.length === 0) {
      return errorResponse(
        res,
        `Cannot delete selected faculty member(s). All ${blockedItems.length} selected educator(s) are currently assigned to active timetable sessions. Please reassign their sessions or change their status to INACTIVE.`,
        400,
        null,
        {
          code: 'REFERENTIAL_INTEGRITY_VIOLATION',
          details: { blockedFaculty: blockedItems.map((f) => `${f.fullName} (${f.facultyId})`) },
          recommendation: 'Reassign active timetable sessions or deactivate faculty status instead.'
        }
      );
    }

    const FacultyAssignment = require('../models/FacultyAssignment');
    await FacultyAssignment.deleteMany({ faculty: { $in: safeIds } });

    const safeIds = safeToDelete.map((f) => f._id);
    const deleteResult = await Faculty.deleteMany({ _id: { $in: safeIds } });

    const isPartial = blockedItems.length > 0;
    const message = isPartial
      ? `${deleteResult.deletedCount} faculty member(s) deleted successfully. ${blockedItems.length} member(s) were blocked due to active timetable assignments.`
      : `${deleteResult.deletedCount} faculty member(s) deleted successfully.`;

    return successResponse(
      res,
      {
        deletedCount: deleteResult.deletedCount,
        deletedIds: safeIds.map((id) => id.toString()),
        blockedCount: blockedItems.length,
        blockedItems: blockedItems.map((f) => ({ id: f._id, fullName: f.fullName, facultyId: f.facultyId })),
        isPartial
      },
      message
    );
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getFacultyList,
  getFacultyById,
  createFaculty,
  updateFaculty,
  deleteFaculty,
  bulkDeleteFaculty,
  resendCredentials,
  getFacultyTimetable
};
