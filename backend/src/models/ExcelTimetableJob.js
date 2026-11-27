const mongoose = require('mongoose');

const excelTimetableJobSchema = new mongoose.Schema(
  {
    filename: {
      type: String,
      required: true,
      trim: true
    },
    worksheets: {
      type: [String],
      default: []
    },
    status: {
      type: String,
      enum: ['PARSED', 'MATCHED', 'GENERATED', 'DRAFT_SAVED', 'PUBLISHED', 'FAILED'],
      default: 'PARSED'
    },
    stats: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    rows: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    invalidRows: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    mappingSummary: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    classCards: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    conflictReport: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    sessionIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'TimetableGenerationSession'
      }
    ],
    academicYear: {
      type: String,
      default: '2026-2027'
    },
    academicSession: {
      type: String,
      default: ''
    },
    department: {
      type: String,
      default: ''
    },
    detectedPreset: {
      type: String,
      default: ''
    },
    presetMetadata: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    createdByUser: {
      type: mongoose.Schema.Types.ObjectId
    },
    publishedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

excelTimetableJobSchema.index({ createdAt: -1 });
excelTimetableJobSchema.index({ status: 1, createdAt: -1 });

const ExcelTimetableJob = mongoose.model(
  'ExcelTimetableJob',
  excelTimetableJobSchema,
  'excelTimetableJobs'
);

module.exports = ExcelTimetableJob;
