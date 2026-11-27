/**
 * Academic Rules & Workload Calculation Service
 *
 * Enforces credit-to-session conversion rules, laboratory scheduling constraints,
 * and workload capacity feasibility for the Campus Synq timetable generation engine.
 */

/**
 * Standard weekly academic days (Monday through Saturday)
 */
const DEFAULT_ACADEMIC_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FULL_ACADEMIC_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Normalize subject type string to canonical form
 * ('Theory' | 'Practical' | 'Lab')
 */
const normalizeSubjectType = (type) => {
  if (!type) return 'Theory';
  const upper = String(type).trim().toUpperCase();
  if (upper === 'PRACTICAL' || upper === 'LAB' || upper === 'PRACTICAL/LAB') {
    return 'Practical';
  }
  return 'Theory';
};

/**
 * Calculate weekly session requirements according to Campus Synq academic credit rules:
 *
 * Theory subjects:
 * - 3 credits = 3 classes/week, 50 min/class (1 period each = 3 periods total)
 * - 4 credits = 4 classes/week, 50 min/class (1 period each = 4 periods total)
 * - N credits = N classes/week, 50 min/class (1 period each = N periods total)
 *
 * Practical/laboratory subjects:
 * - Practical subjects must be scheduled on only two days per week,
 *   with each session lasting two consecutive 50-minute periods (100 continuous minutes).
 * - Total = 2 practical sessions/week (4 periods contact time = 200 minutes).
 * - Each two-period block counts as ONE practical session.
 * - A 3-credit practical subject must NOT automatically receive 4 weekly sessions because it is marked Practical.
 * - Credits (e.g. 3 or 4) are authoritative academic credits and must be preserved separately
 *   from weekly session count (2 sessions) and total occupied periods (4 periods).
 *
 * @param {Object} params
 * @param {number} params.credits - Academic credits (typically 3 or 4)
 * @param {string} params.subjectType - 'Theory' | 'Practical' | 'Lab'
 * @param {string} [params.customVenueType] - Optional override for requiredVenueType
 * @param {number} [params.customWeeklySessions] - Optional custom weekly session count to check for conflicts
 * @returns {Object} Calculated session rules and workload metrics
 */
const calculateSessionRequirements = ({
  credits,
  subjectType,
  customVenueType = null,
  customWeeklySessions = null,
  customConsecutivePeriods = null
}) => {
  const numericCredits = (credits !== undefined && credits !== null && !isNaN(credits))
    ? Math.max(1, Number(credits))
    : 3;
  const canonicalType = normalizeSubjectType(subjectType);
  const isLab = canonicalType === 'Practical';

  let weeklySessions = 0;
  let sessionDurationMinutes = 50;
  let periodsPerSession = 1;
  let requiredVenueType = customVenueType || (isLab ? 'Lab' : 'Classroom');
  let hasConflict = false;
  let conflictMessage = null;

  if (isLab) {
    // Practical / Lab rules:
    // One practical subject must be scheduled on only two days per week,
    // with each session lasting two consecutive 50-minute periods (100 continuous minutes).
    // Maximum of TWO consecutive practical periods for any class-section on a working day.
    // Three or more consecutive practical periods must never be allocated.
    weeklySessions = 2;
    sessionDurationMinutes = 100;
    periodsPerSession = 2;
    requiredVenueType = customVenueType || 'Lab';

    if (customConsecutivePeriods !== null && customConsecutivePeriods !== undefined) {
      const numConsecutive = Number(customConsecutivePeriods);
      if (numConsecutive > 2) {
        hasConflict = true;
        conflictMessage = `Practical session configured with ${numConsecutive} consecutive periods, which exceeds the maximum limit of two consecutive practical periods. Flagged for administrator review.`;
      }
    }

    if (customWeeklySessions !== null && customWeeklySessions !== undefined) {
      const numCustom = Number(customWeeklySessions);
      if (numCustom !== 2) {
        hasConflict = true;
        conflictMessage = `Practical subject '${numericCredits} credits' configured with ${numCustom} weekly session(s) (${numCustom * 2} periods), which conflicts with the standard 2-sessions-per-week (4 periods) rule. Practical sessions must not automatically receive 4 weekly sessions.`;
      }
    }
  } else {
    // Theory rules:
    // 3 credits = 3 classes/week (50 min each, 1 period)
    // 4 credits = 4 classes/week (50 min each, 1 period)
    const standardTheorySessions = numericCredits >= 1 ? numericCredits : 3;
    weeklySessions = (customWeeklySessions !== null && customWeeklySessions !== undefined && Number(customWeeklySessions) >= 1)
      ? Number(customWeeklySessions)
      : standardTheorySessions;
    sessionDurationMinutes = 50;
    periodsPerSession = 1;
    requiredVenueType = customVenueType || 'Classroom';

    if (customWeeklySessions !== null && customWeeklySessions !== undefined) {
      const numCustom = Number(customWeeklySessions);
      if (numCustom !== standardTheorySessions) {
        hasConflict = true;
        conflictMessage = `Theory subject with ${numericCredits} credits is configured with ${numCustom} weekly session(s). Theory subjects require exactly 1 weekly session per credit (${standardTheorySessions} sessions/week).`;
      }
    }
  }

  const totalWeeklyMinutes = weeklySessions * sessionDurationMinutes;
  const totalWeeklyPeriods = weeklySessions * periodsPerSession;

  return {
    credits: numericCredits,
    subjectType: canonicalType,
    isLab,
    weeklySessions,
    sessionDurationMinutes,
    periodsPerSession,
    totalWeeklyMinutes,
    totalWeeklyPeriods,
    requiredVenueType,
    consecutivePeriodsRequired: isLab ? 2 : 1,
    maxConsecutivePracticalPeriods: 2,
    canSplitAcrossPeriods: !isLab,
    hasConflict,
    conflictMessage,
    ruleSummary: isLab
      ? `${weeklySessions} lab sessions/week • ${sessionDurationMinutes} min continuous (${periodsPerSession} consecutive periods each) on 2 distinct days • Total ${totalWeeklyPeriods} periods (${totalWeeklyMinutes} mins) • ${numericCredits} credits`
      : `${weeklySessions} classes/week • ${sessionDurationMinutes} min per class (${periodsPerSession} period each) • Total ${totalWeeklyPeriods} periods (${totalWeeklyMinutes} mins) • ${numericCredits} credits`
  };
};

/**
 * Authoritative Weekly Capacity Calculation
 *
 * Calculates weekly available teaching periods strictly derived from active period records
 * and configured working days. Never hardcodes 30, 38, or any fixed total.
 *
 * Scheduling rules:
 * - Weekdays (Monday through Friday): all active teaching periods (excluding lunch and breaks).
 * - Saturday: strictly restricted to periods with order <= 3 (P1, P2, P3 only), max 3 periods.
 * - Sunday / non-working days: 0 periods.
 *
 * @param {Object} params
 * @param {Array} params.periods - Period documents or objects
 * @param {Array<string>} [params.workingDays] - Array of working day names
 * @returns {Object} Comprehensive weekly capacity metrics
 */
const calculateWeeklyCapacity = ({ periods = [], workingDays = DEFAULT_ACADEMIC_DAYS }) => {
  // Filter active, non-break teaching periods and sort chronologically
  const activeTeachingPeriods = (periods || [])
    .filter((p) => p && p.status === 'ACTIVE' && !p.isBreak)
    .sort((a, b) => (a.order || 1) - (b.order || 1));

  const weekdayPeriodsCount = activeTeachingPeriods.length;

  // Saturday permits P1, P2, P3 only (order <= 3), capped at 3
  const satValidPeriods = activeTeachingPeriods.filter(
    (p) => (p.order <= 3 || ['P1', 'P2', 'P3'].includes(p.periodNumber))
  );
  const saturdayCapacity = Math.min(3, satValidPeriods.length);

  const days = Array.isArray(workingDays) && workingDays.length > 0
    ? workingDays
    : DEFAULT_ACADEMIC_DAYS;

  let maxWeeklyPeriods = 0;
  const dailyBreakdown = {};

  for (const day of days) {
    if (day === 'Saturday') {
      dailyBreakdown[day] = saturdayCapacity;
      maxWeeklyPeriods += saturdayCapacity;
    } else if (day === 'Sunday') {
      dailyBreakdown[day] = 0;
    } else {
      dailyBreakdown[day] = weekdayPeriodsCount;
      maxWeeklyPeriods += weekdayPeriodsCount;
    }
  }

  const weekdayDays = days.filter((d) => d !== 'Saturday' && d !== 'Sunday');
  const hasSaturday = days.includes('Saturday');

  let capacityFormulaDescription = `${weekdayDays.length} weekdays × ${weekdayPeriodsCount} periods`;
  if (hasSaturday && saturdayCapacity > 0) {
    capacityFormulaDescription += ` + Saturday ${saturdayCapacity} periods`;
  }

  return {
    activeTeachingPeriods,
    activeTeachingPeriodsCount: weekdayPeriodsCount,
    saturdayCapacity,
    workingDays: days,
    dailyBreakdown,
    maxWeeklyPeriods,
    capacityFormulaDescription
  };
};

/**
 * Validate whether the required workload can physically fit into the available
 * timetable structure (available working days and configured periods per day).
 *
 * If available working days and periods cannot accommodate the requested workload,
 * reports the exact capacity constraint. Never silently reduces required sessions.
 *
 * @param {Object} params
 * @param {number} params.weeklySessions - Number of sessions required per week
 * @param {number} params.periodsPerSession - Consecutive periods required per session (1 for theory, 2 for lab)
 * @param {number} [params.availableDaysCount=6] - Number of teaching days per week
 * @param {number} [params.periodsPerDayCount=7] - Number of periods per working day
 * @param {number} [params.maxSessionsPerDay=1] - Maximum sessions of this subject allowed per day
 * @param {Array<string>} [params.preferredDays] - Configured preferred days
 * @param {Array} [params.periods] - Authoritative active periods array (optional)
 * @returns {Object} Feasibility evaluation and capacity diagnostics
 */
const validateWorkloadCapacity = ({
  weeklySessions,
  periodsPerSession = 1,
  availableDaysCount = 6,
  periodsPerDayCount = 7,
  maxSessionsPerDay = 1,
  preferredDays = null,
  periods = null
}) => {
  const effectiveDays = Array.isArray(preferredDays) && preferredDays.length > 0
    ? preferredDays
    : (availableDaysCount >= 6 ? DEFAULT_ACADEMIC_DAYS : DEFAULT_ACADEMIC_DAYS.slice(0, availableDaysCount));

  const effectiveDaysCount = effectiveDays.length;

  const totalPeriodsRequired = weeklySessions * periodsPerSession;
  const maxWeeklySessionsPossibleWithDayLimit = effectiveDaysCount * maxSessionsPerDay;

  // 1. Check day-distribution limit:
  // For example, 4 lab sessions requiring max 1 per day need at least 4 available days.
  if (weeklySessions > maxWeeklySessionsPossibleWithDayLimit) {
    return {
      isFeasible: false,
      code: 'INSUFFICIENT_WORKING_DAYS',
      message: `Workload capacity issue: ${weeklySessions} sessions required per week, but only ${effectiveDaysCount} day(s) are available with a limit of ${maxSessionsPerDay} session(s) per day (maximum capacity: ${maxWeeklySessionsPossibleWithDayLimit} sessions/week).`,
      recommendation: `Increase available teaching days to at least ${Math.ceil(weeklySessions / maxSessionsPerDay)} days, or adjust the daily session limit. Sessions must not be silently dropped.`,
      capacityDetails: {
        weeklySessionsRequired: weeklySessions,
        maxWeeklySessionsPossible: maxWeeklySessionsPossibleWithDayLimit,
        effectiveDaysCount,
        maxSessionsPerDay,
        deficit: weeklySessions - maxWeeklySessionsPossibleWithDayLimit
      }
    };
  }

  // 2. Check period slot block availability:
  // If consecutive periods are required (e.g. 2 consecutive periods for lab),
  // each working day must have at least periodsPerSession consecutive periods.
  if (periodsPerSession > periodsPerDayCount) {
    return {
      isFeasible: false,
      code: 'PERIOD_BLOCK_EXCEEDS_DAY_CAPACITY',
      message: `Workload capacity issue: Session requires ${periodsPerSession} consecutive periods (${periodsPerSession * 50} mins), but configured daily periods are only ${periodsPerDayCount}.`,
      recommendation: `Configure at least ${periodsPerSession} periods per day in Master Data to accommodate the continuous session requirement.`,
      capacityDetails: {
        periodsPerSessionRequired: periodsPerSession,
        periodsPerDayCount
      }
    };
  }

  // 3. Check overall period capacity (respecting Saturday half-day constraint)
  let totalWeeklyPeriodsAvailable;
  if (Array.isArray(periods) && periods.length > 0) {
    const capInfo = calculateWeeklyCapacity({ periods, workingDays: effectiveDays });
    totalWeeklyPeriodsAvailable = capInfo.maxWeeklyPeriods;
  } else {
    const hasSaturday = effectiveDays.includes('Saturday');
    const weekdayCount = effectiveDays.filter((d) => d !== 'Saturday' && d !== 'Sunday').length;
    const satPeriodsCount = Math.min(3, periodsPerDayCount);
    totalWeeklyPeriodsAvailable = (weekdayCount * periodsPerDayCount) + (hasSaturday ? satPeriodsCount : 0);
  }

  if (totalPeriodsRequired > totalWeeklyPeriodsAvailable) {
    return {
      isFeasible: false,
      code: 'EXCEEDS_TOTAL_PERIOD_CAPACITY',
      message: `Workload capacity issue: Total required periods (${totalPeriodsRequired}) exceeds total weekly period capacity (${totalWeeklyPeriodsAvailable}).`,
      recommendation: `Allocate additional teaching days or increase periods per day.`,
      capacityDetails: {
        totalPeriodsRequired,
        totalWeeklyPeriodsAvailable,
        deficit: totalPeriodsRequired - totalWeeklyPeriodsAvailable
      }
    };
  }

  return {
    isFeasible: true,
    code: 'FEASIBLE',
    message: 'Workload requirements can be accommodated within available schedule capacity.',
    capacityDetails: {
      weeklySessionsRequired: weeklySessions,
      periodsPerSession,
      totalPeriodsRequired,
      effectiveDaysCount,
      totalWeeklyPeriodsAvailable,
      capacityUtilizationRatio: Number((totalPeriodsRequired / totalWeeklyPeriodsAvailable).toFixed(2))
    }
  };
};

/**
 * RULE 4: Practical Session Consecutive Limit
 * Maximum of TWO consecutive practical periods for any class-section on a working day.
 * Three or more consecutive practical periods must never be allocated.
 * Returns true if adding newOrders to existingPracticalOrders creates a streak > maxAllowed.
 *
 * @param {Set<number>|Array<number>} existingPracticalOrders
 * @param {Array<number>} newOrders
 * @param {number} [maxAllowed=2]
 * @returns {boolean}
 */
const wouldExceedConsecutivePracticalLimit = (existingPracticalOrders, newOrders = [], maxAllowed = 2) => {
  const existingArr = existingPracticalOrders instanceof Set
    ? Array.from(existingPracticalOrders)
    : (Array.isArray(existingPracticalOrders) ? existingPracticalOrders : []);
  const combined = Array.from(new Set([...existingArr, ...newOrders])).sort((a, b) => a - b);
  let streak = 0;
  let prev = null;
  for (const o of combined) {
    if (prev !== null && o === prev + 1) {
      streak++;
    } else {
      streak = 1;
    }
    if (streak > maxAllowed) return true;
    prev = o;
  }
  return false;
};

module.exports = {
  DEFAULT_ACADEMIC_DAYS,
  FULL_ACADEMIC_DAYS,
  normalizeSubjectType,
  calculateSessionRequirements,
  calculateWeeklyCapacity,
  validateWorkloadCapacity,
  wouldExceedConsecutivePracticalLimit
};
