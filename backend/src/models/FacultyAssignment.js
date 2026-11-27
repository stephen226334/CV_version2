const mongoose = require('mongoose');

const facultyAssignmentSchema = new mongoose.Schema(
  {
    faculty: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Faculty',
      required: false
    },
    facultyCode: {
      type: String,
      trim: true,
      default: ''
    },
    subject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject',
      required: [true, 'Subject reference is required']
    },
    semester: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Semester',
      required: [true, 'Semester reference is required']
    },
    section: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClassSection',
      required: [true, 'Class section reference is required']
    },
    credits: {
      type: Number,
      required: [true, 'Subject credits are required'],
      min: [1, 'Credits must be at least 1'],
      max: [10, 'Credits cannot exceed 10'],
      default: 3
    },
    subjectType: {
      type: String,
      enum: ['Theory', 'Practical', 'Lab'],
      default: 'Theory',
      required: [true, 'Subject type is required']
    },
    requiredVenueType: {
      type: String,
      enum: ['Classroom', 'Lab', 'Auditorium'],
      default: 'Classroom',
      required: [true, 'Required venue type is required']
    },
    weeklySessions: {
      type: Number,
      required: [true, 'Weekly session count is required'],
      min: [1, 'Weekly sessions must be at least 1'],
      default: 3
    },
    sessionDurationMinutes: {
      type: Number,
      required: [true, 'Session duration in minutes is required'],
      min: [30, 'Session duration must be at least 30 minutes'],
      default: 50
    },
    periodsPerSession: {
      type: Number,
      required: [true, 'Periods per session is required'],
      min: [1, 'Periods per session must be at least 1'],
      default: 1
    },
    isCombinedClass: {
      type: Boolean,
      default: false
    },
    combinedSections: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'ClassSection'
      }
    ],
    schedulingRestrictions: {
      maxSessionsPerDay: {
        type: Number,
        default: 1,
        min: 1,
        max: 4
      },
      preferredDays: [
        {
          type: String,
          enum: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        }
      ],
      consecutivePeriodsAllowed: {
        type: Boolean,
        default: true
      },
      notes: {
        type: String,
        trim: true,
        maxlength: [500, 'Scheduling notes cannot exceed 500 characters']
      }
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE'],
      default: 'ACTIVE'
    }
  },
  {
    timestamps: true
  }
);

// Indexes
// Prevent identical duplicate assignment of faculty to same subject, section, and semester
facultyAssignmentSchema.index(
  { subject: 1, section: 1, semester: 1, faculty: 1, facultyCode: 1 },
  { unique: true }
);

// High-speed lookup indexes
facultyAssignmentSchema.index({ faculty: 1, status: 1 });
facultyAssignmentSchema.index({ semester: 1, section: 1, status: 1 });
facultyAssignmentSchema.index({ semester: 1, status: 1 });
facultyAssignmentSchema.index({ subject: 1, status: 1 });

const FacultyAssignment = mongoose.model(
  'FacultyAssignment',
  facultyAssignmentSchema,
  'facultyAssignments'
);

module.exports = FacultyAssignment;
