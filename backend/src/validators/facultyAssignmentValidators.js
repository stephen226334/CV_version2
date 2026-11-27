const { body, param, query } = require('express-validator');

const idParamValidator = [
  param('id')
    .isMongoId()
    .withMessage('Invalid assignment ID format')
];

const facultyAssignmentCreateValidator = [
  body('faculty')
    .notEmpty()
    .withMessage('Faculty member is required')
    .isMongoId()
    .withMessage('Valid faculty reference ID is required'),

  body('subject')
    .notEmpty()
    .withMessage('Subject is required')
    .isMongoId()
    .withMessage('Valid subject reference ID is required'),

  body('semester')
    .notEmpty()
    .withMessage('Semester is required')
    .isMongoId()
    .withMessage('Valid semester reference ID is required'),

  body('section')
    .notEmpty()
    .withMessage('Class section is required')
    .isMongoId()
    .withMessage('Valid class section reference ID is required'),

  body('credits')
    .optional()
    .isInt({ min: 1, max: 10 })
    .withMessage('Credits must be an integer between 1 and 10'),

  body('subjectType')
    .optional()
    .isIn(['Theory', 'Practical', 'Lab'])
    .withMessage('Subject type must be Theory, Practical, or Lab'),

  body('requiredVenueType')
    .optional()
    .isIn(['Classroom', 'Lab', 'Auditorium'])
    .withMessage('Required venue type must be Classroom, Lab, or Auditorium'),

  body('weeklySessions')
    .optional()
    .isInt({ min: 1, max: 20 })
    .withMessage('Weekly sessions must be an integer between 1 and 20'),

  body('sessionDurationMinutes')
    .optional()
    .isInt({ min: 30, max: 240 })
    .withMessage('Session duration must be between 30 and 240 minutes'),

  body('periodsPerSession')
    .optional()
    .isInt({ min: 1, max: 4 })
    .withMessage('Periods per session must be between 1 and 4'),

  body('isCombinedClass')
    .optional()
    .isBoolean()
    .withMessage('isCombinedClass must be a boolean value'),

  body('combinedSections')
    .optional()
    .isArray()
    .withMessage('combinedSections must be an array of section IDs'),

  body('combinedSections.*')
    .optional()
    .isMongoId()
    .withMessage('Each combined section ID must be a valid Mongo ObjectId'),

  body('schedulingRestrictions.maxSessionsPerDay')
    .optional()
    .isInt({ min: 1, max: 6 })
    .withMessage('Max sessions per day must be between 1 and 6'),

  body('schedulingRestrictions.preferredDays')
    .optional()
    .isArray()
    .withMessage('Preferred days must be an array of day names'),

  body('schedulingRestrictions.notes')
    .optional()
    .trim()
    .isLength({ max: 500 })
    .withMessage('Scheduling notes cannot exceed 500 characters'),

  body('status')
    .optional()
    .isIn(['ACTIVE', 'INACTIVE'])
    .withMessage('Status must be ACTIVE or INACTIVE')
];

const facultyAssignmentUpdateValidator = [
  param('id')
    .isMongoId()
    .withMessage('Invalid assignment ID format'),

  body('faculty')
    .optional()
    .isMongoId()
    .withMessage('Valid faculty reference ID is required'),

  body('subject')
    .optional()
    .isMongoId()
    .withMessage('Valid subject reference ID is required'),

  body('semester')
    .optional()
    .isMongoId()
    .withMessage('Valid semester reference ID is required'),

  body('section')
    .optional()
    .isMongoId()
    .withMessage('Valid class section reference ID is required'),

  body('credits')
    .optional()
    .isInt({ min: 1, max: 10 })
    .withMessage('Credits must be an integer between 1 and 10'),

  body('subjectType')
    .optional()
    .isIn(['Theory', 'Practical', 'Lab'])
    .withMessage('Subject type must be Theory, Practical, or Lab'),

  body('requiredVenueType')
    .optional()
    .isIn(['Classroom', 'Lab', 'Auditorium'])
    .withMessage('Required venue type must be Classroom, Lab, or Auditorium'),

  body('isCombinedClass')
    .optional()
    .isBoolean()
    .withMessage('isCombinedClass must be a boolean value'),

  body('combinedSections')
    .optional()
    .isArray()
    .withMessage('combinedSections must be an array of section IDs'),

  body('status')
    .optional()
    .isIn(['ACTIVE', 'INACTIVE'])
    .withMessage('Status must be ACTIVE or INACTIVE')
];

const calculateRequirementsValidator = [
  body('credits')
    .notEmpty()
    .withMessage('Credits is required')
    .isInt({ min: 1, max: 10 })
    .withMessage('Credits must be an integer between 1 and 10'),

  body('subjectType')
    .notEmpty()
    .withMessage('Subject type is required')
    .isIn(['Theory', 'Practical', 'Lab'])
    .withMessage('Subject type must be Theory, Practical, or Lab'),

  body('availableDaysCount')
    .optional()
    .isInt({ min: 1, max: 7 })
    .withMessage('Available days must be between 1 and 7'),

  body('periodsPerDayCount')
    .optional()
    .isInt({ min: 1, max: 12 })
    .withMessage('Periods per day must be between 1 and 12')
];

module.exports = {
  idParamValidator,
  facultyAssignmentCreateValidator,
  facultyAssignmentUpdateValidator,
  calculateRequirementsValidator
};
