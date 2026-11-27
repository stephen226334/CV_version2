const mongoose = require('mongoose');

const draftEntrySchema = new mongoose.Schema(
  {
    section: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClassSection',
      required: true
    },
    day: {
      type: String,
      required: true,
      enum: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    },
    period: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Period',
      required: true
    },
    subject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subject',
      required: true
    },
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
    roomType: {
      type: String,
      required: true,
      enum: ['Classroom', 'Lab', 'Auditorium']
    },
    roomId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true
    },
    roomDetails: {
      roomNumber: { type: String, required: true },
      name: { type: String },
      capacity: { type: Number }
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
    isContinuousLab: {
      type: Boolean,
      default: false
    },
    linkedSlotId: {
      type: String,
      default: null
    },
    labSessionNumber: {
      type: Number,
      default: null
    }
  },
  {
    _id: true,
    timestamps: true
  }
);

const timetableGenerationSessionSchema = new mongoose.Schema(
  {
    academicYear: {
      type: String,
      required: true,
      trim: true
    },
    semester: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Semester',
      required: true
    },
    name: {
      type: String,
      trim: true,
      default: 'Automated Timetable Generation'
    },
    sectionsQueue: [
      {
        section: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'ClassSection',
          required: true
        },
        order: {
          type: Number,
          required: true
        },
        status: {
          type: String,
          enum: ['PENDING', 'DRAFT_GENERATED', 'SAVED', 'FAILED', 'CONFLICT_DETECTED'],
          default: 'PENDING'
        },
        savedAt: {
          type: Date,
          default: null
        },
        draftEntries: [draftEntrySchema],
        stats: {
          totalEntries: { type: Number, default: 0 },
          theorySessions: { type: Number, default: 0 },
          labSessions: { type: Number, default: 0 },
          labPeriods: { type: Number, default: 0 }
        },
        validationSummary: {
          isComplete: { type: Boolean, default: false },
          totalRequired: { type: Number, default: 0 },
          totalAllocated: { type: Number, default: 0 },
          conflictCount: { type: Number, default: 0 },
          issues: [{ type: String }]
        }
      }
    ],
    currentSectionIndex: {
      type: Number,
      default: 0
    },
    draftTimetable: [draftEntrySchema],
    savedTimetables: [
      {
        section: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'ClassSection',
          required: true
        },
        entries: [draftEntrySchema],
        savedAt: {
          type: Date,
          default: Date.now
        },
        allocationStats: {
          totalSessions: { type: Number, default: 0 },
          theorySessions: { type: Number, default: 0 },
          labSessions: { type: Number, default: 0 },
          labPeriods: { type: Number, default: 0 }
        }
      }
    ],
    status: {
      type: String,
      enum: ['IN_PROGRESS', 'READY_FOR_FINAL_REVIEW', 'PUBLISHED', 'COMPLETED', 'DISCARDED'],
      default: 'IN_PROGRESS'
    },
    createdByUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin'
    },
    publishedByUser: {
      type: mongoose.Schema.Types.ObjectId
    },
    publishedAt: {
      type: Date,
      default: null
    },
    publicationAudit: {
      totalSectionsPublished: { type: Number, default: 0 },
      totalEntriesPublished: { type: Number, default: 0 },
      publishedByRole: { type: String, default: null }
    },
    lastSavedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true
  }
);

// Indexes
timetableGenerationSessionSchema.index({ semester: 1, status: 1 });
timetableGenerationSessionSchema.index({ academicYear: 1, status: 1 });
timetableGenerationSessionSchema.index({ createdAt: -1 });

const TimetableGenerationSession = mongoose.model(
  'TimetableGenerationSession',
  timetableGenerationSessionSchema,
  'timetableGenerationSessions'
);

module.exports = TimetableGenerationSession;
