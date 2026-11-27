/**
 * Safe Migration / Backfill Script: Subject Credit Rules & Workload Configuration
 *
 * Populates credits, subjectType, requiredVenueType, weeklySessions,
 * sessionDurationMinutes, and periodsPerSession on existing Subject records
 * without overwriting any customized values.
 */
const mongoose = require('mongoose');
const Subject = require('../models/Subject');
const { calculateSessionRequirements } = require('../services/academicRulesService');
const connectDB = require('../config/db');

const backfillSubjectRules = async () => {
  console.log('[Migration] Starting safe backfill of Subject credit & session rules...');

  if (mongoose.connection.readyState === 0) {
    await connectDB();
  }

  const subjects = await Subject.find({});
  console.log(`[Migration] Found ${subjects.length} subjects to inspect.`);

  let updatedCount = 0;
  for (const sub of subjects) {
    let modified = false;

    // Check if subject name or code indicates lab/practical
    const isLabName = /lab|practical|workshop/i.test(sub.name) || /lab/i.test(sub.code);
    const resolvedCredits = sub.credits || 3; // Default 3 credits if completely unspecified, never force lab to 4

    const reqs = calculateSessionRequirements({
      credits: resolvedCredits,
      subjectType: resolvedType,
      customVenueType: sub.requiredVenueType
    });

    if (!sub.credits) {
      sub.credits = reqs.credits;
      modified = true;
    }
    if (!sub.subjectType) {
      sub.subjectType = reqs.subjectType;
      modified = true;
    }
    if (!sub.requiredVenueType) {
      sub.requiredVenueType = reqs.requiredVenueType;
      modified = true;
    }
    if (!sub.weeklySessions) {
      sub.weeklySessions = reqs.weeklySessions;
      modified = true;
    }
    if (!sub.sessionDurationMinutes) {
      sub.sessionDurationMinutes = reqs.sessionDurationMinutes;
      modified = true;
    }
    if (!sub.periodsPerSession) {
      sub.periodsPerSession = reqs.periodsPerSession;
      modified = true;
    }

    if (modified) {
      await sub.save();
      updatedCount++;
    }
  }

  console.log(`[Migration] Backfill completed successfully. ${updatedCount} subjects updated.`);
  return { totalSubjects: subjects.length, updatedCount };
};

if (require.main === module) {
  backfillSubjectRules()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[Migration Error]:', err);
      process.exit(1);
    });
}

module.exports = backfillSubjectRules;
