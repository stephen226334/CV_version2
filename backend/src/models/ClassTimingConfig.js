const mongoose = require('mongoose');
const { parseTimeToMinutes } = require('../utils/timetableSort');

const breakIntervalSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      default: 'Lunch Break',
      trim: true
    },
    startTime: {
      type: String,
      required: [true, 'Break start time is required (e.g. 1:00 PM)'],
      trim: true
    },
    endTime: {
      type: String,
      required: [true, 'Break end time is required (e.g. 1:30 PM)'],
      trim: true
    },
    durationMinutes: {
      type: Number,
      required: true,
      min: [5, 'Break duration must be at least 5 minutes']
    }
  },
  { _id: false }
);

const classTimingConfigSchema = new mongoose.Schema(
  {
    academicYear: {
      type: String,
      required: [true, 'Academic year is required (e.g. 2026-2027)'],
      trim: true
    },
    semester: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Semester',
      required: [true, 'Semester reference is required']
    },
    section: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClassSection',
      default: null
    },
    startPeriod: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Period',
      default: null
    },
    endPeriod: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Period',
      default: null
    },
    yearGroup: {
      type: String,
      enum: ['1st Year', '2nd Year', 'Custom'],
      default: '1st Year'
    },
    startTime: {
      type: String,
      required: [true, 'Daily start time is required (e.g. 9:00 AM)'],
      default: '9:00 AM',
      trim: true
    },
    endTime: {
      type: String,
      required: [true, 'Daily end time is required (e.g. 4:30 PM)'],
      default: '4:30 PM',
      trim: true
    },
    targetTeachingHours: {
      type: Number,
      default: 6,
      min: [1, 'Target teaching hours must be at least 1 hour'],
      max: [12, 'Target teaching hours cannot exceed 12 hours']
    },
    targetTeachingMinutes: {
      type: Number,
      default: 360
    },
    windowMinutes: {
      type: Number,
      default: 450
    },
    totalBreakMinutes: {
      type: Number,
      default: 0
    },
    effectiveTeachingMinutes: {
      type: Number,
      default: 450
    },
    breakIntervals: [breakIntervalSchema],
    workingDays: {
      type: [String],
      enum: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      default: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    },
    periodDurationMinutes: {
      type: Number,
      default: 50,
      min: [30, 'Period duration must be at least 30 minutes']
    },
    labContinuousMinutes: {
      type: Number,
      default: 100,
      min: [50, 'Lab continuous duration must be at least 50 minutes']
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

/**
 * Validate and calculate timing parameters before saving.
 * Enforces the strict rule:
 * Teaching duration = class window - non-teaching intervals
 */
classTimingConfigSchema.pre('validate', function (next) {
  const startM = parseTimeToMinutes(this.startTime);
  const endM = parseTimeToMinutes(this.endTime);

  if (startM === Number.MAX_SAFE_INTEGER || endM === Number.MAX_SAFE_INTEGER) {
    return next(new Error('Invalid start or end time format. Please use 12-hour format e.g. 9:30 AM or 3:30 PM.'));
  }

  if (startM >= endM) {
    return next(new Error(`Daily start time (${this.startTime}) must precede end time (${this.endTime}).`));
  }

  const windowMinutes = endM - startM;
  let totalBreakMinutes = 0;

  if (Array.isArray(this.breakIntervals)) {
    for (const b of this.breakIntervals) {
      const bStart = parseTimeToMinutes(b.startTime);
      const bEnd = parseTimeToMinutes(b.endTime);

      if (bStart === Number.MAX_SAFE_INTEGER || bEnd === Number.MAX_SAFE_INTEGER) {
        return next(new Error(`Invalid time format in break '${b.name}'.`));
      }
      if (bStart < startM || bEnd > endM) {
        return next(
          new Error(`Break '${b.name}' (${b.startTime} - ${b.endTime}) must be entirely within daily window (${this.startTime} - ${this.endTime}).`)
        );
      }
      if (bStart >= bEnd) {
        return next(new Error(`Break '${b.name}' start time (${b.startTime}) must precede end time (${b.endTime}).`));
      }
      b.durationMinutes = bEnd - bStart;
      totalBreakMinutes += b.durationMinutes;
    }
  }

  this.windowMinutes = windowMinutes;
  this.totalBreakMinutes = totalBreakMinutes;
  this.targetTeachingMinutes = Math.round((Number(this.targetTeachingHours) || 6) * 60);
  this.effectiveTeachingMinutes = windowMinutes - totalBreakMinutes;

  // Enforce 2nd-Year duration rule:
  // 10:00 AM - 4:30 PM spans 6.5 clock hours (390 min).
  // Target 6 hours (360 min) requires at least 30 min of non-teaching break time.
  if (this.yearGroup === '2nd Year' && windowMinutes >= 390 && this.targetTeachingMinutes === 360) {
    if (totalBreakMinutes < 30) {
      return next(
        new Error(
          `2nd Year daily window of ${this.startTime}–${this.endTime} spans ${windowMinutes / 60} clock hours. To achieve 6.0 hours of teaching, at least 30 minutes of non-teaching break time (e.g. Lunch Break 1:00 PM–1:30 PM) must be configured. Currently configured break: ${totalBreakMinutes} minutes.`
        )
      );
    }
  }

  // General duration validation:
  if (this.effectiveTeachingMinutes < this.targetTeachingMinutes) {
    return next(
      new Error(
        `Configured daily teaching duration (${this.effectiveTeachingMinutes} mins) cannot meet the target teaching time (${this.targetTeachingMinutes} mins). Daily window is ${windowMinutes} mins minus ${totalBreakMinutes} mins of non-teaching breaks.`
      )
    );
  }

  next();
});

// Compound index on semester and section (unique per scope)
classTimingConfigSchema.index({ semester: 1, section: 1 }, { unique: true });
classTimingConfigSchema.index({ semester: 1 });

const ClassTimingConfig = mongoose.model(
  'ClassTimingConfig',
  classTimingConfigSchema,
  'classTimingConfigs'
);

module.exports = ClassTimingConfig;
