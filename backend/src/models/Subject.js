const mongoose = require('mongoose');

const subjectSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Subject name is required'],
      trim: true
    },
    code: {
      type: String,
      required: [true, 'Subject code is required'],
      unique: true,
      uppercase: true,
      trim: true
    },
    semester: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Semester',
      required: [true, 'Semester reference is required']
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE'],
      default: 'ACTIVE'
    },
    credits: {
      type: Number,
      default: 3,
      min: [1, 'Credits must be at least 1'],
      max: [10, 'Credits cannot exceed 10']
    },
    subjectType: {
      type: String,
      enum: ['Theory', 'Practical', 'Lab'],
      default: 'Theory'
    },
    requiredVenueType: {
      type: String,
      enum: ['Classroom', 'Lab', 'Auditorium'],
      default: 'Classroom'
    },
    weeklySessions: {
      type: Number,
      default: 3,
      min: [1, 'Weekly sessions must be at least 1']
    },
    sessionDurationMinutes: {
      type: Number,
      default: 50,
      min: [30, 'Session duration must be at least 30 minutes']
    },
    periodsPerSession: {
      type: Number,
      default: 1,
      min: [1, 'Periods per session must be at least 1']
    }
  },
  {
    timestamps: true
  }
);

const Subject = mongoose.model('Subject', subjectSchema, 'subjects');

module.exports = Subject;
