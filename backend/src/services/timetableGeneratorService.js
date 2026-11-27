const mongoose = require('mongoose');
const FacultyAssignment = require('../models/FacultyAssignment');
const TimetableEntry = require('../models/TimetableEntry');
const Period = require('../models/Period');
const Classroom = require('../models/Classroom');
const Lab = require('../models/Lab');
const Auditorium = require('../models/Auditorium');
const ClassSection = require('../models/ClassSection');
const Semester = require('../models/Semester');
const Subject = require('../models/Subject');
const Faculty = require('../models/Faculty');
const ClassTimingConfig = require('../models/ClassTimingConfig');
const { calculateSessionRequirements, DEFAULT_ACADEMIC_DAYS, calculateWeeklyCapacity, wouldExceedConsecutivePracticalLimit } = require('./academicRulesService');
const { sortPeriodsChronologically, ACADEMIC_DAYS } = require('../utils/timetableSort');

/**
 * Helper to resolve room details snapshot
 */
const resolveRoomSnapshot = (roomDoc, roomType) => {
  if (!roomDoc) return null;
  if (roomType === 'Classroom') {
    return {
      roomNumber: roomDoc.roomNumber,
      name: `Classroom ${roomDoc.roomNumber}`,
      capacity: roomDoc.capacity || 60
    };
  }
  if (roomType === 'Lab') {
    return {
      roomNumber: roomDoc.labNumber,
      name: roomDoc.labName || `Laboratory ${roomDoc.labNumber}`,
      capacity: roomDoc.capacity || 40
    };
  }
  if (roomType === 'Auditorium') {
    return {
      roomNumber: roomDoc.auditoriumNumber,
      name: roomDoc.auditoriumName || `Auditorium ${roomDoc.auditoriumNumber}`,
      capacity: roomDoc.capacity || 200
    };
  }
  return {
    roomNumber: roomDoc.roomNumber || 'Unknown',
    name: roomDoc.name || 'Room',
    capacity: 50
  };
};

/**
 * Helper to parse time string into minutes from midnight (0-1439).
 * Robustly supports 12-hour ("9:00 AM", "11:50 PM") and 24-hour ("09:00", "14:50") formats.
 */
const parseFlexibleTimeToMinutes = (timeStr) => {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const trimmed = timeStr.trim();
  const match12 = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (match12) {
    let hours = parseInt(match12[1], 10);
    const minutes = parseInt(match12[2], 10);
    const meridian = match12[3].toUpperCase();
    if (meridian === 'AM' && hours === 12) hours = 0;
    else if (meridian === 'PM' && hours !== 12) hours += 12;
    return hours * 60 + minutes;
  }
  const match24 = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    const hours = parseInt(match24[1], 10);
    const minutes = parseInt(match24[2], 10);
    return hours * 60 + minutes;
  }
  return null;
};

/**
 * Institutional helper to determine whether a period falls in the Morning or Afternoon.
 * Morning: Periods starting before 1:00 PM (13:00 / 780 minutes from midnight), typically Periods 1-4.
 * Afternoon: Periods starting at or after 1:00 PM (13:00 / 780 minutes from midnight), typically Periods 5-7.
 */
const isMorningPeriod = (period) => {
  if (!period) return true;
  const startMin = parseFlexibleTimeToMinutes(period.startTime);
  if (startMin !== null) {
    return startMin < 780; // Before 1:00 PM
  }
  return (period.order || 1) <= 4;
};

/**
 * Build combined occupancy lookup map from:
 * 1. Active live TimetableEntry documents in MongoDB
 * 2. Saved timetables from earlier classes within the current generation session
 *
 * @param {Object} params
 * @param {Array} params.savedTimetables - Timetables already saved in this generation session
 * @param {string} [params.excludeSectionId] - Section currently being generated
 * @returns {Object} Occupancy sets for faculty, room, and section, plus facultyDayWorkload metrics
 */
const buildOccupancyMap = async ({
  savedTimetables = [],
  excludeSectionId = null,
  excludeSectionIds = [],
  excludeSemesterId = null,
  academicYear = null
}) => {
  // 1. Fetch live active TimetableEntry records and periods
  const liveQuery = { status: 'ACTIVE' };
  if (academicYear) {
    liveQuery.academicYear = academicYear;
  }
  const excludeIds = [
    ...(excludeSectionId ? [excludeSectionId.toString()] : []),
    ...(Array.isArray(excludeSectionIds) ? excludeSectionIds.map((id) => id.toString()) : [])
  ];
  if (excludeIds.length > 0) {
    liveQuery.section = { $nin: excludeIds };
  }
  if (excludeSemesterId) {
    liveQuery.semester = { $ne: excludeSemesterId };
  }
  const [liveEntries, allPeriodsDocs] = await Promise.all([
    TimetableEntry.find(liveQuery).lean(),
    Period.find({ status: 'ACTIVE' }).lean()
  ]);

  const periodsTimeMap = new Map(allPeriodsDocs.map((p) => [p._id.toString(), p]));

  // Maps format: key = `${day}|${periodId}|${entityId}`
  const facultyBusy = new Set();
  const roomBusy = new Set();
  const sectionBusy = new Set();
  const combinedEventsMap = new Map();
  const facultyDayWorkload = new Map(); // key = `${day}|${facultyIdStr}` -> { morning, afternoon, total }

  const addBusy = (day, periodId, facId, rmId, secId, meta = null) => {
    if (day && periodId) {
      const pStr = periodId.toString();
      if (facId) {
        const facStr = facId.toString();
        facultyBusy.add(`${day}|${pStr}|${facStr}`);

        // Update workload metrics (Rule 1)
        const pDoc = periodsTimeMap.get(pStr);
        const isMorning = isMorningPeriod(pDoc);
        const facDayKey = `${day}|${facStr}`;
        if (!facultyDayWorkload.has(facDayKey)) {
          facultyDayWorkload.set(facDayKey, { morning: 0, afternoon: 0, total: 0 });
        }
        const stat = facultyDayWorkload.get(facDayKey);
        if (isMorning) stat.morning++;
        else stat.afternoon++;
        stat.total++;
      }
      if (rmId) roomBusy.add(`${day}|${pStr}|${rmId.toString()}`);
      if (secId) sectionBusy.add(`${day}|${pStr}|${secId.toString()}`);
      if (meta && meta.isCombinedClass && facId) {
        combinedEventsMap.set(`${day}|${pStr}|${facId.toString()}`, meta);
      }
    }
  };

  // Add live entries
  for (const entry of liveEntries) {
    const facId = entry.faculty || entry.substituteFaculty || (entry.facultyCode ? `CODE:${entry.facultyCode}` : null);
    addBusy(entry.day, entry.period, facId, entry.roomId, entry.section, {
      isCombinedClass: entry.isCombinedClass,
      combinedSections: entry.combinedSections || [],
      subjectId: (entry.subject?._id || entry.subject)?.toString(),
      roomId: (entry.roomId?._id || entry.roomId)?.toString()
    });
  }

  // Add saved session timetables (preserving earlier saved classes as hard constraints!)
  for (const saved of savedTimetables) {
    const savedSecId = saved.section?._id || saved.section;
    if (excludeSectionId && savedSecId && savedSecId.toString() === excludeSectionId.toString()) {
      continue;
    }
    const entries = saved.entries || [];
    for (const e of entries) {
      const pId = e.period?._id || e.period;
      const fId = e.faculty?._id || e.faculty || (e.facultyCode ? `CODE:${e.facultyCode}` : null);
      const rId = e.roomId?._id || e.roomId;
      const sId = e.section?._id || e.section;
      addBusy(e.day, pId, fId, rId, sId, {
        isCombinedClass: e.isCombinedClass,
        combinedSections: e.combinedSections || [],
        subjectId: (e.subject?._id || e.subject)?.toString(),
        roomId: (e.roomId?._id || e.roomId)?.toString()
      });
    }
  }

  return { facultyBusy, roomBusy, sectionBusy, combinedEventsMap, facultyDayWorkload };
};

/**
 * Filter and sort periods according to persisted ClassTimingConfig.
 * Strictly enforces:
 * 1. Daily window [startTime, endTime].
 * 2. Non-teaching break intervals (e.g. Lunch break 1:00 PM - 1:30 PM). Periods overlapping any break are excluded.
 * 3. Chronological order.
 *
 * @param {Array} allPeriods - Active Period documents
 * @param {Object} timingConfig - ClassTimingConfig document or plain object
 * @returns {Array} Filtered and sorted Period documents
 */
const filterPeriodsForTimingConfig = (allPeriods = [], timingConfig = null) => {
  const sorted = sortPeriodsChronologically(allPeriods);
  if (!timingConfig) {
    return sorted;
  }

  // 1. Check if startPeriod or endPeriod are specified (restricting order range)
  let startOrder = 1;
  let endOrder = sorted.length > 0 ? Math.max(...sorted.map((p) => p.order || 1)) : sorted.length;

  if (timingConfig.startPeriod) {
    const spId = (timingConfig.startPeriod._id || timingConfig.startPeriod).toString();
    const foundSp = sorted.find((p) => p._id.toString() === spId || p.periodNumber === spId);
    if (foundSp && foundSp.order) startOrder = foundSp.order;
  }

  if (timingConfig.endPeriod) {
    const epId = (timingConfig.endPeriod._id || timingConfig.endPeriod).toString();
    const foundEp = sorted.find((p) => p._id.toString() === epId || p.periodNumber === epId);
    if (foundEp && foundEp.order) endOrder = foundEp.order;
  }

  const rangeFiltered = sorted.filter((p) => (p.order || 1) >= startOrder && (p.order || 1) <= endOrder);

  const windowStart = parseFlexibleTimeToMinutes(timingConfig.startTime);
  const windowEnd = parseFlexibleTimeToMinutes(timingConfig.endTime);

  const breaks = (timingConfig.breakIntervals || [])
    .map((b) => ({
      start: parseFlexibleTimeToMinutes(b.startTime),
      end: parseFlexibleTimeToMinutes(b.endTime),
      name: b.name
    }))
    .filter((b) => b.start !== null && b.end !== null);

  const filtered = rangeFiltered.filter((p) => {
    const pStart = parseFlexibleTimeToMinutes(p.startTime);
    const pEnd = parseFlexibleTimeToMinutes(p.endTime);

    if (pStart === null || pEnd === null) return false;

    // Check window boundaries
    if (windowStart !== null && pStart < windowStart) return false;
    if (windowEnd !== null && pEnd > windowEnd) return false;

    // Check break intervals collision (periods cannot overlap non-teaching breaks)
    for (const brk of breaks) {
      const overlapStart = Math.max(pStart, brk.start);
      const overlapEnd = Math.min(pEnd, brk.end);
      if (overlapStart < overlapEnd) {
        return false;
      }
    }

    return true;
  });

  return filtered.length > 0 ? filtered : (rangeFiltered.length > 0 ? rangeFiltered : sorted);
};

/**
 * Find consecutive adjacent period pairs on a given day that satisfy true chronological continuity.
 * Ensures no lunch break or unavailable gap exists between the two periods.
 *
 * @param {Array} sortedPeriods - Chronologically sorted Period documents
 * @returns {Array} Array of continuous [first, second] period pairs
 */
const getConsecutivePeriodPairs = (sortedPeriods) => {
  const pairs = [];
  for (let i = 0; i < sortedPeriods.length - 1; i++) {
    const p1 = sortedPeriods[i];
    const p2 = sortedPeriods[i + 1];

    const endM1 = parseFlexibleTimeToMinutes(p1.endTime);
    const startM2 = parseFlexibleTimeToMinutes(p2.startTime);

    // If start and end times are available, enforce strict chronological continuity:
    // Gap should be >= 0 and <= 15 minutes (allowing typical 5-10 min transition, excluding lunch breaks > 15m)
    let isContinuous = true;
    if (endM1 !== null && startM2 !== null) {
      const gap = startM2 - endM1;
      if (gap < 0 || gap > 15) {
        isContinuous = false;
      }
    }

    if (isContinuous) {
      pairs.push({
        first: p1,
        second: p2,
        pairKey: `${p1._id}_${p2._id}`,
        gapMinutes: endM1 !== null && startM2 !== null ? startM2 - endM1 : 0
      });
    }
  }
  return pairs;
};

/**
 * Deduplicate active faculty assignments for a given section.
 * Direct assignments (section._id === targetSectionId) take precedence over partner combined records.
 * Ensures combined classes configured for multiple sections never duplicate session requirements.
 *
 * @param {Array} rawAssignments
 * @param {string|mongoose.Types.ObjectId} targetSectionId
 * @returns {Array} Deduplicated assignments
 */
const deduplicateAssignmentsBySubject = (rawAssignments = [], targetSectionId) => {
  const targetIdStr = targetSectionId?.toString();
  const assignmentsBySubject = new Map();

  for (const assign of rawAssignments) {
    const subIdStr = (assign.subject?._id || assign.subject).toString();
    const isDirect = (assign.section?._id || assign.section)?.toString() === targetIdStr;

    if (!assignmentsBySubject.has(subIdStr)) {
      assignmentsBySubject.set(subIdStr, assign);
    } else if (isDirect) {
      const existing = assignmentsBySubject.get(subIdStr);
      if ((assign.weeklySessions || assign.credits || 0) >= (existing.weeklySessions || existing.credits || 0)) {
        assignmentsBySubject.set(subIdStr, assign);
      }
    }
  }

  return Array.from(assignmentsBySubject.values());
};

/**
 * Expand Faculty Assignments into distinct weekly teaching session requirements.
 * - Theory 3 credits: 3 sessions (50 min each, 1 period).
 * - Theory 4 credits: 4 sessions (50 min each, 1 period).
 * - Practical 4 credits: 4 lab sessions (100 continuous minutes each = 2 consecutive periods per session).
 *
 * @param {Object} params
 * @param {Array} params.assignments - FacultyAssignment records
 * @returns {Array} List of individual session requirements with stable IDs
 */
const expandSessionRequirements = ({ assignments }) => {
  const requirements = [];

  for (const assign of assignments) {
    const subjType = assign.subjectType || assign.subject?.subjectType || 'Theory';
    const isLab = subjType === 'Practical' || subjType === 'Lab';
    const numCredits = (assign.credits !== undefined && assign.credits !== null && !isNaN(assign.credits))
      ? Number(assign.credits)
      : (assign.subject?.credits !== undefined && assign.subject?.credits !== null && !isNaN(assign.subject.credits) ? Number(assign.subject.credits) : 3);
    const reqs = calculateSessionRequirements({
      credits: numCredits,
      subjectType: subjType,
      customVenueType: assign.requiredVenueType || assign.subject?.requiredVenueType,
      customWeeklySessions: assign.weeklySessions
    });

    // Practical subjects: exactly 2 sessions per week, each 2 consecutive periods (100 min continuous, 4 periods total).
    // Theory subjects: 3 or 4 sessions per week (50 min, 1 period each).
    // Authoritative weekly session count comes from reqs.weeklySessions (never automatically 4 for practical)
    const weeklySessions = reqs.weeklySessions;

    if (isLab) {
      // Exactly 2 practical sessions per week on 2 distinct weekdays (4 periods total)
      for (let s = 1; s <= weeklySessions; s++) {
        requirements.push({
          id: `req_${assign._id.toString()}_s${s}`,
          assignmentId: assign._id,
          subject: assign.subject,
          faculty: assign.faculty,
          facultyCode: assign.facultyCode || '',
          credits: numCredits,
          subjectType: 'Practical',
          requiredVenueType: 'Lab',
          venueType: 'Lab',
          durationMinutes: 100,
          sessionDurationMinutes: 100,
          periodCount: 2,
          sessionNumber: s,
          totalSessions: weeklySessions,
          isCombinedClass: Boolean(assign.isCombinedClass),
          combinedSections: assign.combinedSections || [],
          schedulingRestrictions: assign.schedulingRestrictions || {}
        });
      }
    } else {
      // Theory 3 credits: 3 sessions; 4 credits: 4 sessions (50 min, 1 period each)
      for (let s = 1; s <= weeklySessions; s++) {
        requirements.push({
          id: `req_${assign._id.toString()}_s${s}`,
          assignmentId: assign._id,
          subject: assign.subject,
          faculty: assign.faculty,
          facultyCode: assign.facultyCode || '',
          credits: numCredits,
          subjectType: 'Theory',
          requiredVenueType: assign.requiredVenueType || 'Classroom',
          venueType: assign.requiredVenueType || 'Classroom',
          durationMinutes: 50,
          sessionDurationMinutes: 50,
          periodCount: 1,
          sessionNumber: s,
          totalSessions: weeklySessions,
          isCombinedClass: Boolean(assign.isCombinedClass),
          combinedSections: assign.combinedSections || [],
          schedulingRestrictions: assign.schedulingRestrictions || {}
        });
      }
    }
  }

  return requirements;
};

/**
 * Generate all feasible candidate allocations for a given requirement.
 * Enforces hard constraints: Section free, Faculty free, Room free & eligible.
 * Enforces RULE 1 (Faculty daily workload limit) and RULE 2 (Subject repetition restriction).
 */
const generateCandidatesForReq = ({
  req,
  sectionId,
  workingDays,
  sortedPeriods,
  consecutivePairs,
  allClassrooms,
  allLabs,
  occupancy,
  facultyDayWorkload = null,
  subjectDayCounts,
  sectionDayPeriods = {},
  sectionDayPracticalPeriods = {}
}) => {
  const candidates = [];
  const subjectIdStr = (req.subject?._id || req.subject).toString();
  const facultyIdStr = (req.faculty?._id || req.faculty)?.toString() || (req.facultyCode ? `CODE:${req.facultyCode}` : 'UNMAPPED');
  const subDayMap = subjectDayCounts[subjectIdStr] || {};

  const preferredDays = Array.isArray(req.schedulingRestrictions?.preferredDays) && req.schedulingRestrictions.preferredDays.length > 0
    ? req.schedulingRestrictions.preferredDays.filter((d) => workingDays.includes(d))
    : workingDays;

  const isLab = req.subjectType === 'Practical' || req.subjectType === 'Lab' || req.periodCount === 2 || req.venueType === 'Lab';
  if (isLab) {
    // RULE 4: Practical Session Consecutive Limit
    // If practical requirement asks for > 2 consecutive periods, do not allocate (flagged for admin review)
    if (req.periodCount > 2 || req.durationMinutes > 100 || req.consecutivePeriodsRequired > 2) {
      return [];
    }

    // 100-minute continuous lab: 2 consecutive periods
    for (const day of preferredDays) {
      // Daily period capacity constraint:
      // Saturday is restricted to max 3 teaching periods (P1, P2, P3 only)
      // Monday-Friday capacity emerges from available valid institutional periods
      const currentDailyCount = sectionDayPeriods[day] ? sectionDayPeriods[day].size : 0;
      if (day === 'Saturday') {
        if (currentDailyCount + 2 > 3) continue;
      } else {
        if (currentDailyCount + 2 > sortedPeriods.length) continue;
      }

      // RULE 2: Practical Subject Repetition:
      // Max 1 lab session of same subject per day (a 2-period lab counts as 1 continuous session)
      if ((subDayMap[day] || 0) >= 1) continue;

      // RULE 1: Faculty Daily Workload Limit (Target: 4 sessions per day)
      // Enforce on individual faculty (excluding shared department pool codes like CODE:MATHS/STAT)
      if (req.faculty && facultyDayWorkload && !facultyIdStr.startsWith('CODE:')) {
        const facLoad = facultyDayWorkload.get(`${day}|${facultyIdStr}`) || { morning: 0, afternoon: 0, total: 0 };
        if (facLoad.total + 2 > 4) continue;
      }

      const candsBeforeDay = candidates.length;
      for (const pair of consecutivePairs) {
        // Saturday restriction: practical session must fit completely within P1-P3 window
        if (day === 'Saturday') {
          const o1 = pair.first.order || 1;
          const o2 = pair.second.order || 2;
          if (o1 > 3 || o2 > 3) continue;
        }

        const o1 = pair.first.order || 1;
        const o2 = pair.second.order || 2;

        // RULE 4: Practical Session Consecutive Limit
        // Maximum of TWO consecutive practical periods for any class-section on a working day.
        // Three or more consecutive practical periods must never be allocated.
        const existingPracOrders = sectionDayPracticalPeriods[day] || new Set();
        if (wouldExceedConsecutivePracticalLimit(existingPracOrders, [o1, o2], 2)) {
          continue;
        }

        const p1Id = pair.first._id.toString();
        const p2Id = pair.second._id.toString();

        // 1. Section availability for both periods
        if (
          occupancy.sectionBusy.has(`${day}|${p1Id}|${sectionId}`) ||
          occupancy.sectionBusy.has(`${day}|${p2Id}|${sectionId}`)
        ) {
          continue;
        }

        // 1b. Combined partner sections availability for both periods
        if (req.isCombinedClass && Array.isArray(req.combinedSections)) {
          let partnerBusy = false;
          for (const cSec of req.combinedSections) {
            const cSecId = (cSec._id || cSec).toString();
            if (
              occupancy.sectionBusy.has(`${day}|${p1Id}|${cSecId}`) ||
              occupancy.sectionBusy.has(`${day}|${p2Id}|${cSecId}`)
            ) {
              partnerBusy = true;
              break;
            }
          }
          if (partnerBusy) continue;
        }

        // 2. Faculty availability for both periods
        if (
          occupancy.facultyBusy.has(`${day}|${p1Id}|${facultyIdStr}`) ||
          occupancy.facultyBusy.has(`${day}|${p2Id}|${facultyIdStr}`)
        ) {
          continue;
        }

        // 3. Lab availability for both periods (select first available lab to eliminate room symmetry explosion)
        for (const lab of allLabs) {
          const lId = lab._id.toString();
          if (
            occupancy.roomBusy.has(`${day}|${p1Id}|${lId}`) ||
            occupancy.roomBusy.has(`${day}|${p2Id}|${lId}`)
          ) {
            continue;
          }

          candidates.push({
            req,
            day,
            pair,
            period: pair.first,
            period2: pair.second,
            venue: lab,
            venueType: 'Lab',
            isLab: true
          });
          break;
        }
      }
    }
  } else {
    // Theory session: 1 period (50 min)
    // RULE 2: Subject Repetition Restriction:
    // Maximum occurrences of the same subject per class-section per day: 2.
    // Three or more occurrences on the same day must be blocked.
    // One occurrence is preferred where workload allows; two occurrences are permitted when required.
    const maxPerDay = req.schedulingRestrictions?.maxSessionsPerDay
      ? Math.min(2, req.schedulingRestrictions.maxSessionsPerDay)
      : (req.totalSessions > preferredDays.length ? 2 : 1);

    for (const day of preferredDays) {
      // Daily period capacity constraint:
      // Saturday is restricted to max 3 teaching periods (P1, P2, P3 only)
      // Monday-Friday capacity emerges from available valid institutional periods
      const currentDailyCount = sectionDayPeriods[day] ? sectionDayPeriods[day].size : 0;
      if (day === 'Saturday') {
        if (currentDailyCount + 1 > 3) continue;
      } else {
        if (currentDailyCount + 1 > sortedPeriods.length) continue;
      }

      // Hard check: Block 3+ occurrences of the same subject on the same day
      if ((subDayMap[day] || 0) >= maxPerDay) continue;

      // RULE 1: Faculty Daily Workload Limit (Target: 4 sessions per day)
      // Enforce on individual faculty (excluding shared department pool codes like CODE:MATHS/STAT)
      if (req.faculty && facultyDayWorkload && !facultyIdStr.startsWith('CODE:')) {
        const facLoad = facultyDayWorkload.get(`${day}|${facultyIdStr}`) || { morning: 0, afternoon: 0, total: 0 };
        if (facLoad.total + 1 > 4) continue;
      }

      for (const period of sortedPeriods) {
        // Saturday restriction: teaching periods strictly restricted to P1-P3 (order <= 3)
        if (day === 'Saturday') {
          const pOrder = period.order || 1;
          if (pOrder > 3) continue;
        }

        const pId = period._id.toString();

        // RULE 4: Practical Session Consecutive Limit (for any single-period practical sessions)
        if (req.subjectType === 'Practical' || req.venueType === 'Lab') {
          const pOrder = period.order || 1;
          const existingPracOrders = sectionDayPracticalPeriods[day] || new Set();
          if (wouldExceedConsecutivePracticalLimit(existingPracOrders, [pOrder], 2)) {
            continue;
          }
        }

        // 1. Section availability
        if (occupancy.sectionBusy.has(`${day}|${pId}|${sectionId}`)) {
          continue;
        }

        // 1b. Combined partner sections availability
        if (req.isCombinedClass && Array.isArray(req.combinedSections)) {
          let partnerBusy = false;
          for (const cSec of req.combinedSections) {
            const cSecId = (cSec._id || cSec).toString();
            if (occupancy.sectionBusy.has(`${day}|${pId}|${cSecId}`)) {
              partnerBusy = true;
              break;
            }
          }
          if (partnerBusy) continue;
        }

        // 2. Faculty availability
        if (occupancy.facultyBusy.has(`${day}|${pId}|${facultyIdStr}`)) {
          continue;
        }

        // 3. Classroom availability (select first available classroom to eliminate room symmetry explosion)
        for (const room of allClassrooms) {
          const rId = room._id.toString();
          if (occupancy.roomBusy.has(`${day}|${pId}|${rId}`)) {
            continue;
          }

          candidates.push({
            req,
            day,
            period,
            venue: room,
            venueType: 'Classroom',
            isLab: false
          });
          break;
        }
      }
    }
  }

  return candidates;
};

/**
 * Score a candidate allocation based on soft constraints (LCV heuristic).
 * Implements:
 * - RULE 1: Faculty Daily Workload Distribution (2 Morning, 2 Afternoon target)
 * - RULE 2: Subject repetition preference (1 occurrence preferred where workload allows, 2 permitted)
 * - RULE 3: Mixed and balanced allocation (prevents repetitive patterns across days)
 * - RULE 4: Practical Session Consecutive Limit & Distribution across working days
 * Lower penalty = higher quality and greater remaining flexibility.
 */
const scoreCandidate = (cand, subjectDayCounts, sectionDayPeriods, currentAssignments, facultyDayWorkload = null, sectionDayPracticalPeriods = null) => {
  let penalty = 0;
  const subId = (cand.req.subject?._id || cand.req.subject).toString();
  const subDayMap = subjectDayCounts[subId] || {};
  const facIdStr = (cand.req.faculty?._id || cand.req.faculty)?.toString() || (cand.req.facultyCode ? `CODE:${cand.req.facultyCode}` : '');

  // 1. RULE 2: Subject day distribution: Prefer 1 occurrence per day where workload allows; 2 permitted when required
  const existingOnDay = subDayMap[cand.day] || 0;
  if (existingOnDay === 1) {
    penalty += 35; // One occurrence is preferred where workload allows; two permitted when required
  } else if (existingOnDay >= 2) {
    penalty += 500; // Strong disincentive for 3+ occurrences
  }

  // 2. Section daily period load balance across days
  const periodsOnDay = sectionDayPeriods[cand.day] ? sectionDayPeriods[cand.day].size : 0;
  penalty += periodsOnDay * 6;

  // 3. Compact Consecutive Period Allocation:
  // Prefer earliest available periods (P1, P2) and penalize later period orders to compact from the day start
  const candPeriodOrder = cand.isLab ? (cand.pair.first.order || 1) : (cand.period.order || 1);
  penalty += (candPeriodOrder - 1) * 8;

  // 4. Room consistency: Prefer room already in use for theory sessions of this section
  if (!cand.isLab) {
    const usedClassrooms = new Set(
      currentAssignments.filter((a) => !a.isContinuousLab && a.roomId).map((a) => a.roomId.toString())
    );
    if (usedClassrooms.size > 0 && !usedClassrooms.has(cand.venue._id.toString())) {
      penalty += 4;
    }
  }

  // 5. Gap Minimization: Prevent avoidable vacant periods between classes and leading gaps on same day
  if (!sectionDayPeriods[cand.day] || sectionDayPeriods[cand.day].size === 0) {
    // First class on this day: Reward starting cleanly at P1; penalize leaving leading empty periods
    if (candPeriodOrder === 1) {
      penalty -= 25; // Top priority: start fresh days at P1 (distributes evenly across week with zero leading gap)
    } else {
      penalty += (candPeriodOrder - 1) * 40; // Avoid empty periods at start of day (leading gaps)
    }
  } else {
    const existingOrders = Array.from(sectionDayPeriods[cand.day]).sort((a, b) => a - b);
    const candOrders = cand.isLab
      ? [cand.pair.first.order || 1, cand.pair.second.order || 2]
      : [cand.period.order || 1];

    const combinedOrders = Array.from(new Set([...existingOrders, ...candOrders])).sort((a, b) => a - b);

    // Check leading gap improvement
    const prevLeadingGap = existingOrders[0] - 1;
    const newLeadingGap = combinedOrders[0] - 1;
    if (newLeadingGap < prevLeadingGap) {
      penalty -= 30; // Strong reward for filling leading gap towards P1
    } else if (newLeadingGap > prevLeadingGap) {
      penalty += 50;
    }

    // Check internal gaps
    const prevSpan = existingOrders[existingOrders.length - 1] - existingOrders[0] + 1;
    const prevInternalGaps = Math.max(0, prevSpan - existingOrders.length);

    const newSpan = combinedOrders[combinedOrders.length - 1] - combinedOrders[0] + 1;
    const newInternalGaps = Math.max(0, newSpan - combinedOrders.length);

    const gapDelta = newInternalGaps - prevInternalGaps;
    if (gapDelta > 0) {
      penalty += gapDelta * 120; // Severe penalty for introducing isolated gaps
    } else {
      const hasAdjBefore = sectionDayPeriods[cand.day].has(candPeriodOrder - 1);
      const candEndOrder = cand.isLab ? (cand.pair.second.order || 2) : candPeriodOrder;
      const hasAdjAfter = sectionDayPeriods[cand.day].has(candEndOrder + 1);
      if (hasAdjBefore || hasAdjAfter || newInternalGaps === 0) {
        penalty -= 25; // Reward contiguous gap-free extension (balanced with starting fresh day at P1)
      }
    }
  }

  // 6. Saturday Half-Day Preference:
  if (cand.day === 'Saturday') {
    penalty += 10;
  }

  // 7. Practical Subject Non-Consecutive Days:
  const DAY_INDEX_MAP = { Monday: 0, Tuesday: 1, Wednesday: 2, Thursday: 3, Friday: 4, Saturday: 5 };
  if (cand.isLab) {
    const candDayIdx = DAY_INDEX_MAP[cand.day] !== undefined ? DAY_INDEX_MAP[cand.day] : 0;
    for (const scheduledDay in subDayMap) {
      if (subDayMap[scheduledDay] > 0 && scheduledDay !== cand.day) {
        const schedDayIdx = DAY_INDEX_MAP[scheduledDay] !== undefined ? DAY_INDEX_MAP[scheduledDay] : 0;
        if (Math.abs(candDayIdx - schedDayIdx) === 1) {
          penalty += 25; // Soft penalty for consecutive days (prefer Mon & Wed, Mon & Thu, etc.)
        }
      }
    }

    // 7b. RULE 4: Distribute practical sessions across working days where possible
    if (sectionDayPracticalPeriods && sectionDayPracticalPeriods[cand.day]?.size > 0) {
      penalty += 45; // Soft penalty for placing another practical block on the same day if alternative days are open
    }
  }

  // 8. RULE 3: Mixed & Balanced Timetable Allocation (Avoid repetitive patterns across days)
  // 8a. Avoid scheduling the same theory subject at the exact same period order across days (light tie-breaker)
  if (currentAssignments && currentAssignments.length > 0) {
    const samePeriodCount = currentAssignments.filter(
      (a) => (a.subject?._id || a.subject)?.toString() === subId &&
        (a.period?.order || a.periodOrder) === candPeriodOrder
    ).length;
    if (samePeriodCount > 0) {
      penalty += samePeriodCount * 3; // Light penalty for repeating same period order (does not override compactness)
    }

    // 8b. Avoid identical subject sequence between consecutive periods across days
    // e.g. If on another day, Subject X was immediately followed by this Subject Y (at order P-1, P)
    const prevEntryToday = currentAssignments.find(
      (a) => a.day === cand.day && (a.period?.order || a.periodOrder) === candPeriodOrder - 1
    );
    if (prevEntryToday) {
      const prevSubId = (prevEntryToday.subject?._id || prevEntryToday.subject)?.toString();
      const otherDayEntries = currentAssignments.filter((a) => a.day !== cand.day);
      const isSequenceDuplicate = otherDayEntries.some((a) => {
        const aSubId = (a.subject?._id || a.subject)?.toString();
        if (aSubId !== prevSubId) return false;
        const aOrder = a.period?.order || a.periodOrder || 1;
        const nextA = otherDayEntries.find((b) => b.day === a.day && (b.period?.order || b.periodOrder) === aOrder + 1);
        return nextA && (nextA.subject?._id || nextA.subject)?.toString() === subId;
      });
      if (isSequenceDuplicate) {
        penalty += 35; // Soft penalty for repeating an identical 2-subject sequence from another day
      }
    }
  }

  // 9. RULE 1: Faculty Daily Workload Distribution (Target: 4 sessions/day -> 2 Morning, 2 Afternoon)
  if (facIdStr && facultyDayWorkload) {
    const facLoad = facultyDayWorkload.get(`${cand.day}|${facIdStr}`) || { morning: 0, afternoon: 0, total: 0 };
    const isMorning = cand.isLab ? isMorningPeriod(cand.pair.first) : isMorningPeriod(cand.period);

    if (isMorning) {
      if (facLoad.morning >= 2) {
        penalty += 50; // Strongly discourage exceeding morning target of 2
      } else {
        penalty -= 10; // Reward allocating towards morning target of 2
      }
    } else {
      if (facLoad.afternoon >= 2) {
        penalty += 50; // Strongly discourage exceeding afternoon target of 2
      } else {
        penalty -= 10; // Reward allocating towards afternoon target of 2
      }
    }

    // Reward balanced workload across day: having sessions in both morning and afternoon
    if ((isMorning && facLoad.afternoon > 0) || (!isMorning && facLoad.morning > 0)) {
      penalty -= 15;
    }
  }

  // 10. Avoid excessive consecutive teaching sessions (3+ periods) for one faculty member
  if (facIdStr && currentAssignments && currentAssignments.length > 0) {
    const pOrder = cand.isLab ? (cand.pair.first.order || 1) : (cand.period.order || 1);
    const facDaySessions = currentAssignments.filter(
      (a) => (a.faculty?._id || a.faculty)?.toString() === facIdStr && a.day === cand.day
    );
    const hasPrev1 = facDaySessions.some((a) => (a.period?.order || a.periodOrder) === pOrder - 1);
    const hasPrev2 = facDaySessions.some((a) => (a.period?.order || a.periodOrder) === pOrder - 2);
    const hasNext1 = facDaySessions.some((a) => (a.period?.order || a.periodOrder) === (cand.isLab ? (cand.pair.second.order || 2) + 1 : pOrder + 1));
    const hasNext2 = facDaySessions.some((a) => (a.period?.order || a.periodOrder) === (cand.isLab ? (cand.pair.second.order || 2) + 2 : pOrder + 2));
    if ((hasPrev1 && hasPrev2) || (hasNext1 && hasNext2) || (hasPrev1 && hasNext1)) {
      penalty += 20; // Soft penalty for 3+ consecutive sessions for the same faculty member
    }
  }

  return penalty;
};

/**
 * Multi-Class Feasibility Look-Ahead (Step 8 of Master Prompt).
 * Verifies that the tentative assignments for the current class section do not
 * starve or make impossible any remaining class sections in the generation queue.
 *
 * @param {Object} params
 * @returns {Promise<boolean>} True if all remaining classes retain feasible candidate slots
 */
const evaluateFutureClassFeasibility = async ({
  tentativeEntries,
  remainingSectionIds,
  semesterId,
  workingDays,
  sortedPeriods,
  consecutivePairs,
  allClassrooms,
  allLabs,
  baseOccupancy
}) => {
  if (!remainingSectionIds || remainingSectionIds.length === 0) {
    return true;
  }

  // Construct look-ahead occupancy including current tentative entries
  const lookAheadOccupancy = {
    facultyBusy: new Set(baseOccupancy.facultyBusy),
    roomBusy: new Set(baseOccupancy.roomBusy),
    sectionBusy: new Set(baseOccupancy.sectionBusy)
  };

  for (const entry of tentativeEntries) {
    const pId = (entry.period?._id || entry.period)?.toString() || '';
    const fId = (entry.faculty?._id || entry.faculty)?.toString() || (entry.facultyCode ? `CODE:${entry.facultyCode}` : '');
    const rId = (entry.roomId?._id || entry.roomId)?.toString() || '';
    const sId = (entry.section?._id || entry.section)?.toString() || '';
    if (fId) lookAheadOccupancy.facultyBusy.add(`${entry.day}|${pId}|${fId}`);
    if (rId) lookAheadOccupancy.roomBusy.add(`${entry.day}|${pId}|${rId}`);
    if (sId) lookAheadOccupancy.sectionBusy.add(`${entry.day}|${pId}|${sId}`);

    // If entry is a combined class, mark partner sections as busy at this slot in lookAheadOccupancy
    if (entry.isCombinedClass && Array.isArray(entry.combinedSections)) {
      for (const combSec of entry.combinedSections) {
        const combSecId = (combSec._id || combSec).toString();
        lookAheadOccupancy.sectionBusy.add(`${entry.day}|${pId}|${combSecId}`);
      }
    }
  }

  // Verify each future section retains at least 1 feasible candidate for all its requirements
  for (const nextSecId of remainingSectionIds) {
    const rawNextAssignments = await FacultyAssignment.find({
      semester: semesterId,
      $or: [{ section: nextSecId }, { combinedSections: nextSecId }],
      status: 'ACTIVE'
    })
      .populate('faculty', 'fullName facultyId')
      .populate('subject', 'name code credits subjectType requiredVenueType')
      .lean();

    const nextAssignments = deduplicateAssignmentsBySubject(rawNextAssignments, nextSecId);
    if (nextAssignments.length === 0) continue;

    const nextReqs = expandSessionRequirements({ assignments: nextAssignments });
    const nextTotalPeriods = nextReqs.reduce((acc, r) => acc + (r.periodCount || 1), 0);
    const monFriCount = workingDays.filter((d) => d !== 'Saturday').length;
    const hasSat = workingDays.includes('Saturday');
    const maxCapacity = (monFriCount * sortedPeriods.length) + (hasSat ? Math.min(3, sortedPeriods.length) : 0);
    if (nextTotalPeriods > maxCapacity) {
      // Downstream section is individually overloaded; do not prune valid slots for current section
      continue;
    }

    for (const req of nextReqs) {
      const subIdStr = (req.subject?._id || req.subject)?.toString() || '';
      const facIdStr = (req.faculty?._id || req.faculty)?.toString() || (req.facultyCode ? `CODE:${req.facultyCode}` : '');

      // If this is a combined class shared with the tentative entries,
      // it will be co-scheduled in the exact same slot and venue.
      if (req.isCombinedClass) {
        const matchingTentative = tentativeEntries.filter((e) => {
          const eSub = (e.subject?._id || e.subject)?.toString() || '';
          const eFac = (e.faculty?._id || e.faculty)?.toString() || (e.facultyCode ? `CODE:${e.facultyCode}` : '');
          const eSess = e.labSessionNumber || 1;
          return eSub === subIdStr && eFac === facIdStr && eSess === req.sessionNumber;
        });

        if (matchingTentative.length > 0) {
          // Check that nextSecId was not already busy in baseOccupancy (e.g. from an earlier saved class)
          let hasBaseConflict = false;
          for (const m of matchingTentative) {
            const pId = (m.period?._id || m.period).toString();
            if (baseOccupancy.sectionBusy.has(`${m.day}|${pId}|${nextSecId}`)) {
              hasBaseConflict = true;
              break;
            }
          }
          if (hasBaseConflict) {
            return false;
          }
          // Feasible via shared combined slot!
          continue;
        }
      }

      const candidates = generateCandidatesForReq({
        req,
        sectionId: nextSecId.toString(),
        workingDays,
        sortedPeriods,
        consecutivePairs,
        allClassrooms,
        allLabs,
        occupancy: lookAheadOccupancy,
        subjectDayCounts: {}
      });

      if (candidates.length === 0) {
        // Look-ahead failure: Current candidate completely starves a future section's requirement
        return false;
      }
    }
  }

  return true;
};

/**
 * Recursive Backtracking CSP Solver.
 * Implements:
 * - Constraint Propagation / Forward Checking
 * - Minimum Remaining Values (MRV) Variable Ordering
 * - Degree Heuristic (Labs first, cross-semester faculty)
 * - Least Constraining Value (LCV) Candidate Value Ordering
 * - Multi-Class Look-Ahead Feasibility Verification
 * - Configurable Search Limits & Timeouts
 */
const solveCSP = async ({
  requirements,
  assignedEntries = [],
  occupancy,
  facultyDayWorkload = new Map(),
  subjectDayCounts,
  sectionDayPeriods,
  sectionDayPracticalPeriods = {},
  workingDays,
  sortedPeriods,
  consecutivePairs,
  allClassrooms,
  allLabs,
  sectionId,
  remainingSectionIds,
  semesterId,
  limits,
  searchStats,
  enableLookAhead = true
}) => {
  searchStats.nodesVisited++;

  // 1. Search Budget & Limits Check
  if (searchStats.nodesVisited > limits.maxNodes) {
    searchStats.limitExhausted = true;
    return null;
  }
  if (Date.now() - searchStats.startTime > limits.timeoutMs) {
    searchStats.limitExhausted = true;
    return null;
  }

  // 2. Base Case: All requirements assigned!
  if (requirements.length === 0) {
    // Multi-Class Look-Ahead Check
    if (enableLookAhead && remainingSectionIds && remainingSectionIds.length > 0) {
      const isFeasible = await evaluateFutureClassFeasibility({
        tentativeEntries: assignedEntries,
        remainingSectionIds,
        semesterId,
        workingDays,
        sortedPeriods,
        consecutivePairs,
        allClassrooms,
        allLabs,
        baseOccupancy: occupancy
      });

      if (!isFeasible) {
        searchStats.lookAheadRejections++;
        return null; // Backtrack to find an alternative allocation that preserves future class feasibility
      }
    }
    return assignedEntries;
  }

  // 3. Variable Selection: MRV (Minimum Remaining Values) with Degree Heuristic
  let bestReq = null;
  let bestCandidates = null;
  let minCandidateCount = Infinity;

  for (const req of requirements) {
    const candidates = generateCandidatesForReq({
      req,
      sectionId,
      workingDays,
      sortedPeriods,
      consecutivePairs,
      allClassrooms,
      allLabs,
      occupancy,
      facultyDayWorkload,
      subjectDayCounts,
      sectionDayPeriods,
      sectionDayPracticalPeriods
    });

    // Forward checking: Immediate dead-end detection
    if (candidates.length === 0) {
      searchStats.deadEndsEncountered++;
      searchStats.lastFailingReq = req;
      return null; // Dead end! Backtrack immediately
    }

    // Degree Heuristic: Continuous 100-min laboratory sessions must ALWAYS be scheduled before single theory periods
    const isLabCurrent = req.periodCount === 2;
    const isLabBest = bestReq ? bestReq.periodCount === 2 : false;

    if (isLabCurrent && !isLabBest) {
      bestReq = req;
      bestCandidates = candidates;
      minCandidateCount = candidates.length;
    } else if (isLabCurrent === isLabBest) {
      if (candidates.length < minCandidateCount) {
        minCandidateCount = candidates.length;
        bestReq = req;
        bestCandidates = candidates;
      }
    }
  }

  if (!bestReq || !bestCandidates) {
    return null;
  }

  // 4. Value Ordering: Least-Constraining Value (LCV) heuristic
  // Balances section daily load across days, spreads subjects, and minimizes gaps
  bestCandidates.sort((a, b) => {
    const scoreA = scoreCandidate(a, subjectDayCounts, sectionDayPeriods, assignedEntries, facultyDayWorkload, sectionDayPracticalPeriods);
    const scoreB = scoreCandidate(b, subjectDayCounts, sectionDayPeriods, assignedEntries, facultyDayWorkload, sectionDayPracticalPeriods);
    if (scoreA !== scoreB) {
      return scoreA - scoreB;
    }
    const dayOrderA = workingDays.indexOf(a.day);
    const dayOrderB = workingDays.indexOf(b.day);
    if (dayOrderA !== dayOrderB) {
      return dayOrderA - dayOrderB;
    }
    const pOrderA = a.period?.order || a.pair?.first?.order || 1;
    const pOrderB = b.period?.order || b.pair?.first?.order || 1;
    return pOrderA - pOrderB;
  });

  // 5. Recursive Search Branches
  const remainingReqs = requirements.filter((r) => r.id !== bestReq.id);
  const subIdStr = (bestReq.subject?._id || bestReq.subject).toString();
  const facIdStr = (bestReq.faculty?._id || bestReq.faculty)?.toString() || (bestReq.facultyCode ? `CODE:${bestReq.facultyCode}` : 'UNMAPPED');

  for (const cand of bestCandidates) {
    const day = cand.day;
    const roomDetails = resolveRoomSnapshot(cand.venue, cand.venueType);
    const createdEntries = [];
    const facDayKey = `${day}|${facIdStr}`;

    let isM1 = false;
    let isM2 = false;
    let isM = false;

    if (cand.isLab) {
      const p1Id = cand.pair.first._id.toString();
      const p2Id = cand.pair.second._id.toString();
      const labId = cand.venue._id.toString();
      const linkedId = new mongoose.Types.ObjectId().toString();

      isM1 = isMorningPeriod(cand.pair.first);
      isM2 = isMorningPeriod(cand.pair.second);

      occupancy.sectionBusy.add(`${day}|${p1Id}|${sectionId}`);
      occupancy.sectionBusy.add(`${day}|${p2Id}|${sectionId}`);
      occupancy.facultyBusy.add(`${day}|${p1Id}|${facIdStr}`);
      occupancy.facultyBusy.add(`${day}|${p2Id}|${facIdStr}`);
      occupancy.roomBusy.add(`${day}|${p1Id}|${labId}`);
      occupancy.roomBusy.add(`${day}|${p2Id}|${labId}`);

      if (facultyDayWorkload) {
        if (!facultyDayWorkload.has(facDayKey)) {
          facultyDayWorkload.set(facDayKey, { morning: 0, afternoon: 0, total: 0 });
        }
        const stat = facultyDayWorkload.get(facDayKey);
        if (isM1) stat.morning++; else stat.afternoon++;
        if (isM2) stat.morning++; else stat.afternoon++;
        stat.total += 2;
      }

      if (!subjectDayCounts[subIdStr]) subjectDayCounts[subIdStr] = {};
      subjectDayCounts[subIdStr][day] = (subjectDayCounts[subIdStr][day] || 0) + 1;

      if (!sectionDayPeriods[day]) sectionDayPeriods[day] = new Set();
      sectionDayPeriods[day].add(cand.pair.first.order || 1);
      sectionDayPeriods[day].add(cand.pair.second.order || 2);

      if (!sectionDayPracticalPeriods[day]) sectionDayPracticalPeriods[day] = new Set();
      sectionDayPracticalPeriods[day].add(cand.pair.first.order || 1);
      sectionDayPracticalPeriods[day].add(cand.pair.second.order || 2);

      createdEntries.push(
        {
          _id: new mongoose.Types.ObjectId(),
          section: sectionId,
          day,
          period: cand.pair.first._id,
          periodOrder: cand.pair.first.order || 1,
          subject: bestReq.subject._id || bestReq.subject,
          faculty: bestReq.faculty?._id || bestReq.faculty || undefined,
          facultyCode: bestReq.facultyCode || '',
          roomType: 'Lab',
          roomId: cand.venue._id,
          roomDetails,
          isCombinedClass: bestReq.isCombinedClass,
          combinedSections: bestReq.combinedSections,
          isContinuousLab: true,
          linkedSlotId: linkedId,
          labSessionNumber: bestReq.sessionNumber,
          labPeriodIndex: 1
        },
        {
          _id: new mongoose.Types.ObjectId(),
          section: sectionId,
          day,
          period: cand.pair.second._id,
          periodOrder: cand.pair.second.order || 2,
          subject: bestReq.subject._id || bestReq.subject,
          faculty: bestReq.faculty?._id || bestReq.faculty || undefined,
          facultyCode: bestReq.facultyCode || '',
          roomType: 'Lab',
          roomId: cand.venue._id,
          roomDetails,
          isCombinedClass: bestReq.isCombinedClass,
          combinedSections: bestReq.combinedSections,
          isContinuousLab: true,
          linkedSlotId: linkedId,
          labSessionNumber: bestReq.sessionNumber,
          labPeriodIndex: 2
        }
      );
    } else {
      const pId = cand.period._id.toString();
      const roomId = cand.venue._id.toString();

      isM = isMorningPeriod(cand.period);

      occupancy.sectionBusy.add(`${day}|${pId}|${sectionId}`);
      occupancy.facultyBusy.add(`${day}|${pId}|${facIdStr}`);
      occupancy.roomBusy.add(`${day}|${pId}|${roomId}`);

      if (facultyDayWorkload) {
        if (!facultyDayWorkload.has(facDayKey)) {
          facultyDayWorkload.set(facDayKey, { morning: 0, afternoon: 0, total: 0 });
        }
        const stat = facultyDayWorkload.get(facDayKey);
        if (isM) stat.morning++; else stat.afternoon++;
        stat.total += 1;
      }

      if (!subjectDayCounts[subIdStr]) subjectDayCounts[subIdStr] = {};
      subjectDayCounts[subIdStr][day] = (subjectDayCounts[subIdStr][day] || 0) + 1;

      if (!sectionDayPeriods[day]) sectionDayPeriods[day] = new Set();
      sectionDayPeriods[day].add(cand.period.order || 1);

      if (bestReq.subjectType === 'Practical' || cand.venueType === 'Lab') {
        if (!sectionDayPracticalPeriods[day]) sectionDayPracticalPeriods[day] = new Set();
        sectionDayPracticalPeriods[day].add(cand.period.order || 1);
      }

      createdEntries.push({
        _id: new mongoose.Types.ObjectId(),
        section: sectionId,
        day,
        period: cand.period._id,
        periodOrder: cand.period.order || 1,
        subject: bestReq.subject._id || bestReq.subject,
        faculty: bestReq.faculty?._id || bestReq.faculty || undefined,
        facultyCode: bestReq.facultyCode || '',
        roomType: 'Classroom',
        roomId: cand.venue._id,
        roomDetails,
        isCombinedClass: bestReq.isCombinedClass,
        combinedSections: bestReq.combinedSections,
        isContinuousLab: false,
        linkedSlotId: null,
        labSessionNumber: null
      });
    }

    // Recurse
    const result = await solveCSP({
      requirements: remainingReqs,
      assignedEntries: [...assignedEntries, ...createdEntries],
      occupancy,
      facultyDayWorkload,
      subjectDayCounts,
      sectionDayPeriods,
      sectionDayPracticalPeriods,
      workingDays,
      sortedPeriods,
      consecutivePairs,
      allClassrooms,
      allLabs,
      sectionId,
      remainingSectionIds,
      semesterId,
      limits,
      searchStats,
      enableLookAhead
    });

    if (result) {
      return result; // Complete solution found!
    }

    if (searchStats.limitExhausted) {
      return null;
    }

    // Backtrack: Undo tentative allocation
    if (cand.isLab) {
      const p1Id = cand.pair.first._id.toString();
      const p2Id = cand.pair.second._id.toString();
      const labId = cand.venue._id.toString();
      occupancy.sectionBusy.delete(`${day}|${p1Id}|${sectionId}`);
      occupancy.sectionBusy.delete(`${day}|${p2Id}|${sectionId}`);
      occupancy.facultyBusy.delete(`${day}|${p1Id}|${facIdStr}`);
      occupancy.facultyBusy.delete(`${day}|${p2Id}|${facIdStr}`);
      occupancy.roomBusy.delete(`${day}|${p1Id}|${labId}`);
      occupancy.roomBusy.delete(`${day}|${p2Id}|${labId}`);

      if (facultyDayWorkload && facultyDayWorkload.has(facDayKey)) {
        const stat = facultyDayWorkload.get(facDayKey);
        if (isM1) stat.morning--; else stat.afternoon--;
        if (isM2) stat.morning--; else stat.afternoon--;
        stat.total -= 2;
      }

      subjectDayCounts[subIdStr][day] -= 1;
      sectionDayPeriods[day].delete(cand.pair.first.order || 1);
      sectionDayPeriods[day].delete(cand.pair.second.order || 2);

      if (sectionDayPracticalPeriods[day]) {
        sectionDayPracticalPeriods[day].delete(cand.pair.first.order || 1);
        sectionDayPracticalPeriods[day].delete(cand.pair.second.order || 2);
      }
    } else {
      const pId = cand.period._id.toString();
      const roomId = cand.venue._id.toString();
      occupancy.sectionBusy.delete(`${day}|${pId}|${sectionId}`);
      occupancy.facultyBusy.delete(`${day}|${pId}|${facIdStr}`);
      occupancy.roomBusy.delete(`${day}|${pId}|${roomId}`);

      if (facultyDayWorkload && facultyDayWorkload.has(facDayKey)) {
        const stat = facultyDayWorkload.get(facDayKey);
        if (isM) stat.morning--; else stat.afternoon--;
        stat.total -= 1;
      }

      subjectDayCounts[subIdStr][day] -= 1;
      sectionDayPeriods[day].delete(cand.period.order || 1);

      if ((bestReq.subjectType === 'Practical' || cand.venueType === 'Lab') && sectionDayPracticalPeriods[day]) {
        sectionDayPracticalPeriods[day].delete(cand.period.order || 1);
      }
    }

    searchStats.backtracksCount++;
  }

  return null;
};

/**
 * Calculate soft constraint optimization quality metrics for a generated schedule.
 * Prioritizes compact consecutive scheduling and absence of leading and internal gaps.
 */
const calculateScheduleQualityMetrics = (entries, sortedPeriods, workingDays) => {
  let leadingGapsCount = 0;
  let internalGapsCount = 0;
  let subjectDayDistributionViolations = 0;
  let compactDaysCount = 0;
  const distinctRooms = new Set();
  const dayPeriods = {};
  const daySubjectCounts = {};

  for (const day of workingDays) {
    dayPeriods[day] = [];
    daySubjectCounts[day] = {};
  }

  for (const e of entries) {
    if (e.roomId) distinctRooms.add(e.roomId.toString());
    const day = e.day;
    if (dayPeriods[day]) {
      const pObj = sortedPeriods.find((p) => p._id.toString() === (e.period?._id || e.period).toString());
      const order = pObj?.order || e.periodOrder || 1;
      dayPeriods[day].push(order);
    }
    const subId = (e.subject?._id || e.subject)?.toString();
    if (subId && daySubjectCounts[day] && !(e.isContinuousLab && e.labPeriodIndex === 2)) {
      daySubjectCounts[day][subId] = (daySubjectCounts[day][subId] || 0) + 1;
    }
  }

  // Calculate leading and internal idle gaps
  for (const day of workingDays) {
    const orders = Array.from(new Set(dayPeriods[day])).sort((a, b) => a - b);
    if (orders.length === 0) continue;

    // Leading gap (empty periods before earliest scheduled period)
    if (orders[0] > 1) {
      leadingGapsCount += (orders[0] - 1);
    }

    // Internal gaps (empty periods between scheduled periods)
    let dayInternalGaps = 0;
    if (orders.length > 1) {
      for (let i = 0; i < orders.length - 1; i++) {
        const gap = orders[i + 1] - orders[i] - 1;
        if (gap > 0) {
          internalGapsCount += gap;
          dayInternalGaps += gap;
        }
      }
    }

    if (orders[0] === 1 && dayInternalGaps === 0) {
      compactDaysCount++;
    }

    // Check subject clustering (1 occurrence per day preferred; > 1 receives soft penalty)
    for (const subId in daySubjectCounts[day]) {
      if (daySubjectCounts[day][subId] > 1) {
        subjectDayDistributionViolations++;
      }
    }
  }

  const totalGapsCount = leadingGapsCount + internalGapsCount;
  const distinctRoomsUsed = distinctRooms.size;

  // Compact scheduling: Penalize both leading and internal gaps; reward consecutive allocation
  const penaltyScore =
    totalGapsCount * 12 +
    subjectDayDistributionViolations * 5 +
    Math.max(0, distinctRoomsUsed - 2) * 2;

  const optimizationScore = Math.max(0, 100 - penaltyScore);

  let qualityRating = 'EXCELLENT';
  if (penaltyScore > 35) qualityRating = 'ACCEPTABLE';
  else if (penaltyScore > 20) qualityRating = 'GOOD';
  else if (penaltyScore > 10) qualityRating = 'VERY_GOOD';

  return {
    gapsCount: totalGapsCount,
    leadingGapsCount,
    internalGapsCount,
    totalGapsCount,
    isGapFree: totalGapsCount === 0,
    compactDaysCount,
    consecutiveLecturesCount: 0,
    subjectDayDistributionViolations,
    distinctRoomsUsed,
    penaltyScore,
    optimizationScore,
    qualityRating
  };
};

/**
 * Inspect a draft schedule for leading and internal gaps across working days.
 * Detects:
 * - Empty periods before the first occupied period (leading gaps, e.g. P1 empty when P2 is occupied).
 * - Empty periods between occupied periods (internal gaps, e.g. P2 empty between P1 and P3).
 * - Total idle periods.
 *
 * @param {Array} draftEntries
 * @param {Array} sortedPeriods
 * @param {Array} [workingDays]
 * @returns {Object} Gap inspection report
 */
const inspectDailyScheduleGaps = (draftEntries = [], sortedPeriods = [], workingDays = DEFAULT_ACADEMIC_DAYS) => {
  const periodsMap = new Map(sortedPeriods.map((p) => [p._id.toString(), p]));
  const dayPeriodOrders = {};
  for (const day of workingDays) {
    dayPeriodOrders[day] = [];
  }

  for (const e of draftEntries) {
    const day = e.day;
    if (!dayPeriodOrders[day]) dayPeriodOrders[day] = [];
    const pId = (e.period?._id || e.period)?.toString();
    const pObj = periodsMap.get(pId) || (typeof e.period === 'object' ? e.period : null);
    const order = pObj?.order || e.periodOrder || 1;
    dayPeriodOrders[day].push(order);
  }

  let totalLeadingGaps = 0;
  let totalInternalGaps = 0;
  const dailyBreakdown = {};

  for (const day of workingDays) {
    const orders = Array.from(new Set(dayPeriodOrders[day])).sort((a, b) => a - b);
    if (orders.length === 0) {
      dailyBreakdown[day] = {
        totalScheduledPeriods: 0,
        occupiedPeriodOrders: [],
        leadingGaps: 0,
        internalGaps: 0,
        totalGaps: 0,
        gapPeriodOrders: [],
        isCompact: true
      };
      continue;
    }

    const leadingGaps = orders[0] - 1;
    let internalGaps = 0;
    const gapOrders = [];

    // Leading gap orders (1 .. orders[0]-1)
    for (let o = 1; o < orders[0]; o++) {
      gapOrders.push(o);
    }

    // Internal gap orders
    for (let i = 0; i < orders.length - 1; i++) {
      for (let o = orders[i] + 1; o < orders[i + 1]; o++) {
        gapOrders.push(o);
        internalGaps++;
      }
    }

    totalLeadingGaps += leadingGaps;
    totalInternalGaps += internalGaps;

    dailyBreakdown[day] = {
      totalScheduledPeriods: orders.length,
      occupiedPeriodOrders: orders,
      leadingGaps,
      internalGaps,
      totalGaps: leadingGaps + internalGaps,
      gapPeriodOrders: gapOrders,
      isCompact: gapOrders.length === 0
    };
  }

  const totalGaps = totalLeadingGaps + totalInternalGaps;

  return {
    hasGaps: totalGaps > 0,
    totalGaps,
    leadingGaps: totalLeadingGaps,
    internalGaps: totalInternalGaps,
    isGapFree: totalGaps === 0,
    dailyBreakdown
  };
};

/**
 * Deterministic Gap Compaction and Shifting Optimizer.
 * Inspects each day of the draft timetable and eliminates avoidable leading and internal gaps.
 * Reorganizes sessions into compact consecutive blocks starting from earliest available period (P1).
 *
 * Preserves:
 * - Practical session integrity (2-period blocks remain linked and contiguous).
 * - Rule 4: Maximum 2 consecutive practical periods.
 * - Faculty availability and external occupancy.
 * - Classroom and Lab room availability and external occupancy.
 * - Combined class events synchronization.
 * - Saturday half-day limit (P1, P2, P3 only).
 * - Exact required workload hours and subject credits (never adds, duplicates, or removes sessions).
 *
 * @param {Object} params
 * @param {Array} params.entries - Draft timetable entries
 * @param {Array} params.sortedPeriods - Configured active periods
 * @param {Array} [params.workingDays] - Active working days
 * @param {Object} [params.baseOccupancy] - External occupancy map { facultyBusy, roomBusy, sectionBusy }
 * @param {Array} [params.assignments] - Course-faculty assignments
 * @param {string} [params.sectionId] - Target class section ID
 * @returns {Array} Optimized, gap-compacted draft entries
 */
const optimizeScheduleCompactness = ({
  entries = [],
  sortedPeriods = [],
  workingDays = DEFAULT_ACADEMIC_DAYS,
  baseOccupancy = null,
  assignments = [],
  sectionId = null
}) => {
  if (!Array.isArray(entries) || entries.length === 0 || !Array.isArray(sortedPeriods) || sortedPeriods.length === 0) {
    return entries;
  }

  const occupancy = {
    facultyBusy: new Set(baseOccupancy?.facultyBusy || []),
    roomBusy: new Set(baseOccupancy?.roomBusy || []),
    sectionBusy: new Set(baseOccupancy?.sectionBusy || [])
  };

  const periodByOrder = new Map(sortedPeriods.map((p) => [p.order || 1, p]));
  const periodById = new Map(sortedPeriods.map((p) => [p._id.toString(), p]));

  const getEntryOrder = (e) => {
    if (e.periodOrder !== undefined && e.periodOrder !== null) return e.periodOrder;
    const pId = (e.period?._id || e.period)?.toString();
    const p = periodById.get(pId);
    return p?.order || 1;
  };

  const days = workingDays || DEFAULT_ACADEMIC_DAYS;

  for (const day of days) {
    const dayEntries = entries.filter((e) => e.day === day);
    if (dayEntries.length === 0) continue;

    // Extract units on this day
    const units = [];
    const visitedIds = new Set();

    for (const entry of dayEntries) {
      const eId = (entry._id || entry.id).toString();
      if (visitedIds.has(eId)) continue;

      if (entry.isContinuousLab && entry.linkedSlotId) {
        const partner = dayEntries.find(
          (e) => (e._id || e.id).toString() !== eId && e.linkedSlotId === entry.linkedSlotId
        );
        if (partner) {
          visitedIds.add(eId);
          visitedIds.add((partner._id || partner.id).toString());
          const e1 = entry.labPeriodIndex === 1 ? entry : partner;
          const e2 = entry.labPeriodIndex === 2 ? entry : partner;
          units.push({
            isLab: true,
            entries: [e1, e2],
            duration: 2,
            subject: e1.subject,
            faculty: e1.faculty,
            facultyCode: e1.facultyCode,
            roomId: e1.roomId,
            roomType: 'Lab',
            roomDetails: e1.roomDetails,
            isCombinedClass: Boolean(e1.isCombinedClass),
            combinedSections: e1.combinedSections,
            startOrder: getEntryOrder(e1),
            endOrder: getEntryOrder(e2)
          });
          continue;
        }
      }

      visitedIds.add(eId);
      const curOrder = getEntryOrder(entry);
      units.push({
        isLab: false,
        entries: [entry],
        duration: 1,
        subject: entry.subject,
        faculty: entry.faculty,
        facultyCode: entry.facultyCode,
        roomId: entry.roomId,
        roomType: entry.roomType || 'Classroom',
        roomDetails: entry.roomDetails,
        isCombinedClass: Boolean(entry.isCombinedClass),
        combinedSections: entry.combinedSections,
        startOrder: curOrder,
        endOrder: curOrder
      });
    }

    const totalPeriodsOnDay = units.reduce((acc, u) => acc + u.duration, 0);
    const existingOrders = dayEntries.map(getEntryOrder).sort((a, b) => a - b);
    const uniqueExistingOrders = new Set(existingOrders);
    const isAlreadyCompact =
      existingOrders.length === totalPeriodsOnDay &&
      uniqueExistingOrders.size === totalPeriodsOnDay &&
      existingOrders[0] === 1 &&
      existingOrders[existingOrders.length - 1] === totalPeriodsOnDay;

    if (isAlreadyCompact) {
      continue; // This day is already perfectly gap-free [1..totalPeriodsOnDay]
    }

    // Availability checker for placing a unit at startOrder
    const canPlaceUnitAt = (unit, startOrder) => {
      for (let offset = 0; offset < unit.duration; offset++) {
        const pOrder = startOrder + offset;
        const targetPeriod = periodByOrder.get(pOrder);
        if (!targetPeriod) return false;

        // Saturday constraint: max order 3
        if (day === 'Saturday' && pOrder > 3) return false;

        // Faculty external check
        const facIdStr = (unit.faculty?._id || unit.faculty)?.toString() || (unit.facultyCode ? `CODE:${unit.facultyCode}` : '');
        if (facIdStr && occupancy.facultyBusy.has(`${day}|${targetPeriod._id.toString()}|${facIdStr}`)) {
          return false;
        }

        // Room external check
        const roomIdStr = (unit.roomId?._id || unit.roomId)?.toString();
        if (roomIdStr && occupancy.roomBusy.has(`${day}|${targetPeriod._id.toString()}|${roomIdStr}`)) {
          return false;
        }
      }
      return true;
    };

    // Attempt 1: Permutation-based optimal compact contiguous block [S .. S + totalPeriodsOnDay - 1]
    let compactArrangementFound = false;
    const nonCombinedUnits = units.filter((u) => !u.isCombinedClass);
    const combinedUnits = units.filter((u) => u.isCombinedClass);

    if (combinedUnits.length === 0 && nonCombinedUnits.length <= 6) {
      const generatePermutations = (arr) => {
        if (arr.length <= 1) return [arr];
        const result = [];
        for (let i = 0; i < arr.length; i++) {
          const current = arr[i];
          const remaining = [...arr.slice(0, i), ...arr.slice(i + 1)];
          const perms = generatePermutations(remaining);
          for (const perm of perms) {
            result.push([current, ...perm]);
          }
        }
        return result;
      };

      const permutations = generatePermutations(nonCombinedUnits);

      // Try start order S = 1 (P1), then S = 2, S = 3
      for (let startS = 1; startS <= Math.max(1, sortedPeriods.length - totalPeriodsOnDay + 1); startS++) {
        if (day === 'Saturday' && startS + totalPeriodsOnDay - 1 > 3) {
          continue;
        }

        for (const perm of permutations) {
          // Check Rule 4: Practical consecutive limit (no two practical units can be adjacent)
          let hasConsecutiveLabs = false;
          for (let i = 0; i < perm.length - 1; i++) {
            if (perm[i].isLab && perm[i + 1].isLab) {
              hasConsecutiveLabs = true;
              break;
            }
          }
          if (hasConsecutiveLabs) continue;

          // Check slot availability for each unit in this sequence
          let currentOrder = startS;
          let validPerm = true;

          for (const unit of perm) {
            if (!canPlaceUnitAt(unit, currentOrder)) {
              validPerm = false;
              break;
            }
            currentOrder += unit.duration;
          }

          if (validPerm) {
            // Apply this compact contiguous arrangement!
            let assignOrder = startS;
            for (const unit of perm) {
              for (let offset = 0; offset < unit.duration; offset++) {
                const targetP = periodByOrder.get(assignOrder + offset);
                const ent = unit.entries[offset];
                ent.period = targetP._id;
                ent.periodOrder = targetP.order || (assignOrder + offset);
                if (typeof ent.period === 'object' && ent.period !== null && ent.period._id) {
                  ent.period = targetP;
                }
              }
              unit.startOrder = assignOrder;
              unit.endOrder = assignOrder + unit.duration - 1;
              assignOrder += unit.duration;
            }
            compactArrangementFound = true;
            break;
          }
        }

        if (compactArrangementFound) break;
      }
    }

    // Attempt 2: If permutation didn't find contiguous block (e.g. combined classes or complex conflicts),
    // run iterative greedy leftward compaction to shift units as far left as possible.
    if (!compactArrangementFound) {
      let changed = true;
      let passes = 0;

      while (changed && passes < 10) {
        changed = false;
        passes++;

        units.sort((a, b) => a.startOrder - b.startOrder);

        for (const unit of units) {
          if (unit.isCombinedClass) continue;

          for (let targetOrder = 1; targetOrder < unit.startOrder; targetOrder++) {
            let slotsFree = true;
            for (let offset = 0; offset < unit.duration; offset++) {
              const testOrder = targetOrder + offset;
              const isOccupiedByOther = units.some(
                (u) => u !== unit && testOrder >= u.startOrder && testOrder <= u.endOrder
              );
              if (isOccupiedByOther) {
                slotsFree = false;
                break;
              }
            }

            if (!slotsFree) continue;

            if (unit.isLab) {
              const labBefore = units.some((u) => u !== unit && u.isLab && u.endOrder === targetOrder - 1);
              const labAfter = units.some((u) => u !== unit && u.isLab && u.startOrder === targetOrder + unit.duration);
              if (labBefore || labAfter) continue;
            }

            if (canPlaceUnitAt(unit, targetOrder)) {
              for (let offset = 0; offset < unit.duration; offset++) {
                const targetP = periodByOrder.get(targetOrder + offset);
                const ent = unit.entries[offset];
                ent.period = targetP._id;
                ent.periodOrder = targetP.order || (targetOrder + offset);
                if (typeof ent.period === 'object' && ent.period !== null && ent.period._id) {
                  ent.period = targetP;
                }
              }
              unit.startOrder = targetOrder;
              unit.endOrder = targetOrder + unit.duration - 1;
              changed = true;
              break;
            }
          }
        }
      }
    }
  }

  return entries;
};

/**
 * Intelligent Constraint-Based Timetable Generator for a Class Section.
 * Implements:
 * - Theory 3 credits: 3 classes/week (50m each, 1 period).
 * - Theory 4 credits: 4 classes/week (50m each, 1 period).
 * - Practical 4 credits: 4 lab classes/week (100 continuous minutes each = 2 consecutive periods per session).
 * - Reserves faculty and room slots from live DB AND previously saved workflow classes.
 * - Minimum Remaining Values (MRV) and Least Constraining Value (LCV) heuristics.
 * - Backtracking search with search node limits.
 * - Multi-class feasibility look-ahead across future classes.
 * - Soft-constraint optimization scoring.
 *
 * @param {Object} params
 * @param {string} params.semesterId
 * @param {string} params.sectionId
 * @param {Array} [params.savedTimetables] - Previously saved classes in this workflow session
 * @param {Array} [params.remainingSectionIds] - Unscheduled sections for look-ahead
 * @param {Array} [params.customWorkingDays] - Optional working days (default Monday-Friday)
 * @param {Object} [params.limits] - Search limits { maxNodes, timeoutMs }
 * @returns {Promise<Object>} Generation result
 */
const generateTimetableForSection = async ({
  semesterId,
  sectionId,
  academicYear = null,
  savedTimetables = [],
  remainingSectionIds = [],
  customWorkingDays = null,
  limits = { maxNodes: 20000, timeoutMs: 15000 }
}) => {
  // 1. Verify Section and Semester
  const [sectionDoc, semesterDoc] = await Promise.all([
    ClassSection.findById(sectionId).lean(),
    Semester.findById(semesterId).lean()
  ]);

  if (!sectionDoc) {
    return {
      success: false,
      reason: 'Class section not found in database.',
      code: 'SECTION_NOT_FOUND'
    };
  }

  if (!semesterDoc) {
    return {
      success: false,
      reason: 'Semester not found in database.',
      code: 'SEMESTER_NOT_FOUND'
    };
  }

  // 2. Fetch Active Faculty Assignments for this section
  const rawAssignments = await FacultyAssignment.find({
    semester: semesterId,
    $or: [{ section: sectionId }, { combinedSections: sectionId }],
    status: 'ACTIVE'
  })
    .populate('faculty', 'fullName facultyId designation')
    .populate('subject', 'name code credits subjectType requiredVenueType')
    .populate('combinedSections', 'name')
    .lean();

  const assignments = deduplicateAssignmentsBySubject(rawAssignments, sectionId);

  if (assignments.length === 0) {
    return {
      success: false,
      reason: `No active faculty assignments configured for class section '${sectionDoc.name}'. Please configure faculty course allocations in the Faculty Assignment Module before automatic generation.`,
      code: 'NO_ASSIGNMENTS_CONFIGURED',
      diagnostics: {
        sectionName: sectionDoc.name,
        semesterName: semesterDoc.name
      }
    };
  }

  // 3. Fetch Configured Periods, Venues, and ClassTimingConfig
  const [allPeriods, allClassrooms, allLabs, timingDocSection, timingDocSemester] = await Promise.all([
    Period.find({ status: 'ACTIVE' }).lean(),
    Classroom.find({ status: 'ACTIVE' }).lean(),
    Lab.find({ status: 'ACTIVE' }).lean(),
    ClassTimingConfig.findOne({ semester: semesterId, section: sectionId, status: 'ACTIVE' })
      .populate('startPeriod')
      .populate('endPeriod')
      .lean(),
    ClassTimingConfig.findOne({ semester: semesterId, section: null, status: 'ACTIVE' })
      .populate('startPeriod')
      .populate('endPeriod')
      .lean()
  ]);

  const timingConfig = timingDocSection || timingDocSemester || null;
  let sortedPeriods = filterPeriodsForTimingConfig(allPeriods, timingConfig);

  if (sortedPeriods.length === 0) {
    return {
      success: false,
      reason: 'No active periods configured or available within the academic timing window.',
      code: 'NO_VALID_PERIODS_IN_WINDOW'
    };
  }

  const workingDays = Array.isArray(customWorkingDays) && customWorkingDays.length > 0
    ? customWorkingDays
    : (Array.isArray(timingConfig?.workingDays) && timingConfig.workingDays.length > 0
      ? (timingConfig.workingDays.includes('Saturday') ? timingConfig.workingDays : [...timingConfig.workingDays, 'Saturday'])
      : DEFAULT_ACADEMIC_DAYS);

  // 4. Build Occupancy Maps (Live DB + Previously Saved Timetables)
  const baseOccupancy = await buildOccupancyMap({
    savedTimetables,
    excludeSectionId: sectionId,
    excludeSemesterId: semesterId,
    academicYear: academicYear || semesterDoc?.academicYear
  });

  const solverOccupancy = {
    facultyBusy: new Set(baseOccupancy.facultyBusy),
    roomBusy: new Set(baseOccupancy.roomBusy),
    sectionBusy: new Set(baseOccupancy.sectionBusy)
  };

  // 5. Build Requirements & Consecutive Pairs
  const requirements = expandSessionRequirements({ assignments });

  // 5b. Pre-generation Workload Capacity Validation
  for (const assign of assignments) {
    const isLab = assign.subjectType === 'Practical' || assign.subjectType === 'Lab';
    if (isLab && (assign.periodsPerSession > 2 || assign.durationMinutes > 100 || assign.consecutivePeriodsRequired > 2)) {
      return {
        success: false,
        code: 'EXCEEDS_CONSECUTIVE_PRACTICAL_LIMIT',
        reason: `Practical subject '${assign.subject?.name || 'Lab'}' requires ${assign.periodsPerSession || (assign.durationMinutes ? assign.durationMinutes / 50 : 3)} consecutive periods, which exceeds the maximum limit of two consecutive practical periods. Flagged for administrator review.`,
        diagnostics: {
          sectionName: sectionDoc.name,
          subjectName: assign.subject?.name,
          periodsPerSession: assign.periodsPerSession,
          durationMinutes: assign.durationMinutes
        }
      };
    }
  }

  let totalWeeklyPeriodsRequired = 0;
  let totalLabSessionsRequired = 0;
  for (const req of requirements) {
    totalWeeklyPeriodsRequired += (req.periodCount || 1);
    if (req.periodCount === 2) {
      totalLabSessionsRequired++;
    }
  }

  // Calculate maximum weekly physical slot capacity for this section dynamically
  let capacityInfo = calculateWeeklyCapacity({ periods: sortedPeriods, workingDays });

  // If an artificial timingConfig window pruned periods below requirements, but the authoritative
  // institutional periods provide adequate capacity, fall back to full active institutional periods.
  if (totalWeeklyPeriodsRequired > capacityInfo.maxWeeklyPeriods) {
    const fullCapacityInfo = calculateWeeklyCapacity({ periods: allPeriods, workingDays });
    if (fullCapacityInfo.maxWeeklyPeriods >= totalWeeklyPeriodsRequired) {
      sortedPeriods = sortPeriodsChronologically(allPeriods.filter((p) => p.status === 'ACTIVE' && !p.isBreak));
      capacityInfo = fullCapacityInfo;
    }
  }

  const consecutivePairs = getConsecutivePeriodPairs(sortedPeriods);
  const maxWeeklyPeriods = capacityInfo.maxWeeklyPeriods;

  if (totalWeeklyPeriodsRequired > maxWeeklyPeriods) {
    return {
      success: false,
      reason: `Workload capacity exceeded: Class '${sectionDoc.name}' requires ${totalWeeklyPeriodsRequired} weekly teaching periods across ${assignments.length} assigned subjects, but the weekly academic calendar only provides ${maxWeeklyPeriods} periods (${capacityInfo.capacityFormulaDescription}). Deficit: ${totalWeeklyPeriodsRequired - maxWeeklyPeriods} periods.`,
      code: 'WORKLOAD_EXCEEDS_CAPACITY',
      outcome: 'INFEASIBLE',
      diagnostics: {
        sectionName: sectionDoc.name,
        semesterName: semesterDoc.name,
        totalWeeklyPeriodsRequired,
        maxWeeklyPeriods,
        deficit: totalWeeklyPeriodsRequired - maxWeeklyPeriods,
        totalSubjectsAssigned: assignments.length,
        capacityFormula: capacityInfo.capacityFormulaDescription,
        recommendation: `Adjust subject credits or reassign non-mandatory courses in Configure Class Subjects so total workload fits within the ${maxWeeklyPeriods}-period weekly capacity.`
      }
    };
  }

  // 6. Initialize Solver State
  const subjectDayCounts = {};
  const sectionDayPeriods = {};
  const sectionDayPracticalPeriods = {};
  const searchStats = {
    startTime: Date.now(),
    nodesVisited: 0,
    backtracksCount: 0,
    deadEndsEncountered: 0,
    lookAheadRejections: 0,
    limitExhausted: false,
    lastFailingReq: null
  };

  const solverFacultyDayWorkload = new Map(baseOccupancy.facultyDayWorkload || []);

  // 7. Execute CSP Solver
  const solution = await solveCSP({
    requirements,
    assignedEntries: [],
    occupancy: solverOccupancy,
    facultyDayWorkload: solverFacultyDayWorkload,
    subjectDayCounts,
    sectionDayPeriods,
    sectionDayPracticalPeriods,
    workingDays,
    sortedPeriods,
    consecutivePairs,
    allClassrooms,
    allLabs,
    sectionId: sectionId.toString(),
    remainingSectionIds: (remainingSectionIds || []).map((id) => id.toString()),
    semesterId,
    limits: {
      maxNodes: limits?.maxNodes || 20000,
      timeoutMs: limits?.timeoutMs || 15000
    },
    searchStats,
    enableLookAhead: true
  });

  // 8. Handle Solver Outcome
  if (!solution) {
    if (searchStats.limitExhausted) {
      return {
        success: false,
        reason: `Search node limit reached before a conflict-free timetable could be proven for class '${sectionDoc.name}'. The solver visited ${searchStats.nodesVisited} nodes with ${searchStats.backtracksCount} backtracks.`,
        code: 'SEARCH_LIMIT_EXHAUSTED',
        diagnostics: {
          sectionName: sectionDoc.name,
          nodesVisited: searchStats.nodesVisited,
          backtracksCount: searchStats.backtracksCount,
          deadEndsEncountered: searchStats.deadEndsEncountered,
          lookAheadRejections: searchStats.lookAheadRejections,
          recommendation: 'Increase search limits, adjust faculty assignments, or verify venue availability.'
        }
      };
    }

    const bottleneck = searchStats.lastFailingReq;
    const subName = bottleneck?.subject?.name || 'Academic Course';
    const facName = bottleneck?.faculty?.fullName || 'Faculty Instructor';

    return {
      success: false,
      reason: `Could not satisfy all scheduling constraints for '${sectionDoc.name}'. Bottleneck course: '${subName}' (${bottleneck?.subject?.code || ''}) taught by ${facName}.`,
      code: 'CONSTRAINTS_UNSATISFIABLE',
      diagnostics: {
        sectionName: sectionDoc.name,
        bottleneckSubject: subName,
        bottleneckFaculty: facName,
        bottleneckType: bottleneck?.subjectType || 'Theory',
        nodesVisited: searchStats.nodesVisited,
        backtracksCount: searchStats.backtracksCount,
        deadEndsEncountered: searchStats.deadEndsEncountered,
        lookAheadRejections: searchStats.lookAheadRejections,
        recommendation: 'Verify faculty availability against other assigned semesters, ensure sufficient classroom/lab venues, and check period duration continuity.'
      }
    };
  }

  // 9. Optimize schedule compactness: eliminate leading & internal idle gaps
  // Pass baseOccupancy (external commitments only) so this section's own pre-compacted slots do not self-block
  const compactedSolution = optimizeScheduleCompactness({
    entries: solution,
    sortedPeriods,
    workingDays,
    baseOccupancy,
    assignments,
    sectionId: sectionId.toString()
  });

  // Compute Statistics and Optimization Metrics
  let theoryCount = 0;
  let labSlotCount = 0;
  for (const entry of compactedSolution) {
    if (entry.isContinuousLab) {
      labSlotCount++;
    } else {
      theoryCount++;
    }
  }
  const labSessionsCount = labSlotCount / 2;

  const qualityMetrics = calculateScheduleQualityMetrics(compactedSolution, sortedPeriods, workingDays);

  const subjectMap = new Map(
    assignments
      .filter((a) => a.subject)
      .map((a) => [(a.subject?._id || a.subject).toString(), a.subject])
  );
  const facultyMap = new Map(
    assignments
      .filter((a) => a.faculty)
      .map((a) => [(a.faculty?._id || a.faculty).toString(), a.faculty])
  );

  const populatedSolution = compactedSolution.map((entry) => {
    const sId = (entry.subject?._id || entry.subject)?.toString();
    const fId = (entry.faculty?._id || entry.faculty)?.toString();
    const pId = (entry.period?._id || entry.period)?.toString();
    const periodDoc = sortedPeriods.find((p) => p._id.toString() === pId);
    return {
      ...entry,
      subject: (sId ? subjectMap.get(sId) : null) || entry.subject,
      faculty: (fId ? facultyMap.get(fId) : null) || entry.faculty || undefined,
      facultyCode: entry.facultyCode || (entry.faculty ? (entry.faculty.facultyId || entry.faculty.fullName) : ''),
      period: periodDoc || entry.period
    };
  });

  return {
    success: true,
    section: sectionDoc,
    semester: semesterDoc,
    draftEntries: populatedSolution,
    stats: {
      totalEntries: compactedSolution.length,
      theorySessions: theoryCount,
      labSessions: labSessionsCount,
      labPeriods: labSlotCount,
      totalWeeklyMinutes: theoryCount * 50 + labSessionsCount * 100
    },
    qualityMetrics,
    optimizationScore: qualityMetrics.optimizationScore,
    searchStats: {
      nodesVisited: searchStats.nodesVisited,
      backtracksCount: searchStats.backtracksCount,
      deadEndsEncountered: searchStats.deadEndsEncountered,
      lookAheadRejections: searchStats.lookAheadRejections,
      elapsedMs: Date.now() - searchStats.startTime
    },
    message: `Draft timetable successfully generated for ${sectionDoc.name}: ${theoryCount} theory classes and ${labSessionsCount} continuous lab sessions (${labSlotCount} periods) with optimization score ${qualityMetrics.optimizationScore}/100.`
  };
};

/**
 * Global Automatic Timetable Engine for a selected semester scope.
 * Coordinates all selected class sections together upfront:
 * 1. Retrieves timing configuration (1st Year: 9:30 AM-3:30 PM, 2nd Year: 10:00 AM-4:30 PM with 30m break).
 * 2. Filters periods to match the timing window and break exclusions.
 * 3. Identifies combined classes and models them as single shared teaching events.
 * 4. Coordinates shared resources (faculty, rooms, section availability) across all sections.
 * 5. Returns a complete, verified plan with draft entries for every class in the scope.
 *
 * @param {Object} params
 * @param {string} params.semesterId
 * @param {Array<string>} params.orderedSectionIds
 * @param {string} [params.academicYear]
 * @param {Array} [params.existingSavedTimetables]
 * @param {Object} [params.limits]
 * @returns {Promise<Object>} { success: true, coordinatedPlans: { [secId]: { section, draftEntries, stats } }, timingConfig, sortedPeriods }
 */
const generateGlobalPlanForScope = async ({
  semesterId,
  orderedSectionIds = [],
  academicYear = '2026-2027',
  existingSavedTimetables = [],
  limits = { maxNodes: 25000, timeoutMs: 25000 }
}) => {
  // 1. Validate Semester
  const semesterDoc = await Semester.findById(semesterId).lean();
  if (!semesterDoc) {
    return {
      success: false,
      reason: 'Semester not found.',
      code: 'SEMESTER_NOT_FOUND'
    };
  }

  // 2. Fetch Class Sections in ordered sequence
  let sections = [];
  if (Array.isArray(orderedSectionIds) && orderedSectionIds.length > 0) {
    const fetched = await ClassSection.find({
      _id: { $in: orderedSectionIds },
      semester: semesterId,
      status: 'ACTIVE'
    }).lean();
    const map = new Map(fetched.map((s) => [s._id.toString(), s]));
    sections = orderedSectionIds.map((id) => map.get(id.toString())).filter(Boolean);
  } else {
    sections = await ClassSection.find({
      semester: semesterId,
      status: 'ACTIVE'
    }).sort({ name: 1 }).lean();
  }

  if (sections.length === 0) {
    return {
      success: false,
      reason: `No active class sections found for semester '${semesterDoc.name}'.`,
      code: 'NO_SECTIONS_FOUND'
    };
  }

  // 3. Load Timing Configuration for this semester (or fallback to 1st year default)
  const timingConfig = await ClassTimingConfig.findOne({
    semester: semesterId,
    status: 'ACTIVE'
  }).sort({ createdAt: -1 }).lean();

  // 4. Fetch Periods & Venues, then filter according to timingConfig
  const [allPeriods, allClassrooms, allLabs] = await Promise.all([
    Period.find({ status: 'ACTIVE' }).lean(),
    Classroom.find({ status: 'ACTIVE' }).lean(),
    Lab.find({ status: 'ACTIVE' }).lean()
  ]);

  const sortedPeriods = filterPeriodsForTimingConfig(allPeriods, timingConfig);

  if (sortedPeriods.length === 0) {
    return {
      success: false,
      reason: 'No active periods configured or available within the academic timing window.',
      code: 'NO_VALID_PERIODS_IN_WINDOW'
    };
  }

  const workingDays = Array.isArray(timingConfig?.workingDays) && timingConfig.workingDays.length > 0
    ? (timingConfig.workingDays.includes('Saturday') ? timingConfig.workingDays : [...timingConfig.workingDays, 'Saturday'])
    : DEFAULT_ACADEMIC_DAYS;

  // 5. Initialize Coordinated Global Plan & Occupancy Map
  const baseOccupancy = await buildOccupancyMap({
    savedTimetables: existingSavedTimetables,
    excludeSectionIds: sections.map((s) => s._id),
    excludeSemesterId: semesterId,
    academicYear: academicYear || semesterDoc?.academicYear
  });

  const globalOccupancy = {
    facultyBusy: new Set(baseOccupancy.facultyBusy),
    roomBusy: new Set(baseOccupancy.roomBusy),
    sectionBusy: new Set(baseOccupancy.sectionBusy)
  };
  const globalFacultyDayWorkload = new Map(baseOccupancy.facultyDayWorkload || []);

  const coordinatedPlans = {};
  const scheduledCombinedEvents = new Map(); // key = `${subjectId}_${facultyId}_${sessionNumber}` -> slot details

  // 6. Sequentially solve each section while synchronizing shared combined events & resource occupancy
  for (let idx = 0; idx < sections.length; idx++) {
    const section = sections[idx];
    const sectionIdStr = section._id.toString();

    // Fetch active assignments for this section (including shared combined classes)
    const rawAssignments = await FacultyAssignment.find({
      semester: semesterId,
      $or: [{ section: section._id }, { combinedSections: section._id }],
      status: 'ACTIVE'
    })
      .populate('faculty', 'fullName facultyId designation')
      .populate('subject', 'name code credits subjectType requiredVenueType')
      .populate('combinedSections', 'name')
      .lean();

    const assignments = deduplicateAssignmentsBySubject(rawAssignments, section._id);

    if (assignments.length === 0) {
      if (idx === 0) {
        return {
          success: false,
          reason: `Class section '${section.name}' has no active course-faculty assignments. Configure Class Subjects first.`,
          code: 'NO_ASSIGNMENTS_CONFIGURED',
          diagnostics: { sectionName: section.name }
        };
      } else {
        // Downstream section in multi-class scope is pending configuration.
        // Do not fail the generation for the active class the administrator just configured!
        coordinatedPlans[sectionIdStr] = {
          section,
          draftEntries: [],
          stats: { totalEntries: 0, theorySessions: 0, labSessions: 0, labPeriods: 0 },
          status: 'PENDING',
          unconfigured: true
        };
        continue;
      }
    }

    const requirements = expandSessionRequirements({ assignments });

    // Pre-generation Workload Capacity Validation for this section
    for (const assign of assignments) {
      const isLab = assign.subjectType === 'Practical' || assign.subjectType === 'Lab';
      if (isLab && (assign.periodsPerSession > 2 || assign.durationMinutes > 100 || assign.consecutivePeriodsRequired > 2)) {
        return {
          success: false,
          code: 'EXCEEDS_CONSECUTIVE_PRACTICAL_LIMIT',
          reason: `Practical subject '${assign.subject?.name || 'Lab'}' requires ${assign.periodsPerSession || (assign.durationMinutes ? assign.durationMinutes / 50 : 3)} consecutive periods, which exceeds the maximum limit of two consecutive practical periods. Flagged for administrator review.`,
          diagnostics: {
            sectionName: section.name,
            subjectName: assign.subject?.name,
            periodsPerSession: assign.periodsPerSession,
            durationMinutes: assign.durationMinutes
          }
        };
      }
    }

    let totalWeeklyPeriodsRequired = 0;
    for (const req of requirements) {
      totalWeeklyPeriodsRequired += (req.periodCount || 1);
    }

    let sectionSortedPeriods = sortedPeriods;
    let capacityInfo = calculateWeeklyCapacity({ periods: sectionSortedPeriods, workingDays });

    if (totalWeeklyPeriodsRequired > capacityInfo.maxWeeklyPeriods) {
      const fullCapacityInfo = calculateWeeklyCapacity({ periods: allPeriods, workingDays });
      if (fullCapacityInfo.maxWeeklyPeriods >= totalWeeklyPeriodsRequired) {
        sectionSortedPeriods = sortPeriodsChronologically(allPeriods.filter((p) => p.status === 'ACTIVE' && !p.isBreak));
        capacityInfo = fullCapacityInfo;
      }
    }

    const consecutivePairs = getConsecutivePeriodPairs(sectionSortedPeriods);
    const maxWeeklyPeriods = capacityInfo.maxWeeklyPeriods;

    if (totalWeeklyPeriodsRequired > maxWeeklyPeriods) {
      return {
        success: false,
        reason: `Workload capacity exceeded: Class '${section.name}' requires ${totalWeeklyPeriodsRequired} weekly teaching periods across ${assignments.length} assigned subjects, but the weekly academic calendar only provides ${maxWeeklyPeriods} periods (${capacityInfo.capacityFormulaDescription}). Deficit: ${totalWeeklyPeriodsRequired - maxWeeklyPeriods} periods.`,
        code: 'WORKLOAD_EXCEEDS_CAPACITY',
        outcome: 'INFEASIBLE',
        diagnostics: {
          sectionName: section.name,
          semesterName: semesterDoc.name,
          totalWeeklyPeriodsRequired,
          maxWeeklyPeriods,
          deficit: totalWeeklyPeriodsRequired - maxWeeklyPeriods,
          totalSubjectsAssigned: assignments.length,
          capacityFormula: capacityInfo.capacityFormulaDescription,
          recommendation: `Adjust subject credits or reassign non-mandatory courses in Configure Class Subjects so total workload fits within the ${maxWeeklyPeriods}-period weekly capacity.`
        }
      };
    }

    // Pre-allocate requirements that belong to already scheduled combined events!
    const preAllocatedEntries = [];
    const remainingReqs = [];

    for (const req of requirements) {
      const subIdStr = (req.subject?._id || req.subject).toString();
      const facIdStr = (req.faculty?._id || req.faculty)?.toString() || (req.facultyCode ? `CODE:${req.facultyCode}` : 'UNMAPPED');
      const combinedKey = `${subIdStr}_${facIdStr}_${req.sessionNumber}`;

      if (req.isCombinedClass && scheduledCombinedEvents.has(combinedKey)) {
        // Shared event was already scheduled by a partner section!
        const shared = scheduledCombinedEvents.get(combinedKey);
        const roomDetails = resolveRoomSnapshot(shared.venue, shared.venueType);

        if (shared.isLab) {
          preAllocatedEntries.push(
            {
              _id: new mongoose.Types.ObjectId(),
              section: section._id,
              day: shared.day,
              period: shared.period._id,
              subject: req.subject._id || req.subject,
              faculty: req.faculty?._id || req.faculty || undefined,
              facultyCode: req.facultyCode || '',
              roomType: 'Lab',
              roomId: shared.venue._id,
              roomDetails,
              isCombinedClass: true,
              combinedSections: req.combinedSections,
              isContinuousLab: true,
              linkedSlotId: shared.linkedSlotId,
              labSessionNumber: req.sessionNumber,
              labPeriodIndex: 1
            },
            {
              _id: new mongoose.Types.ObjectId(),
              section: section._id,
              day: shared.day,
              period: shared.period2._id,
              subject: req.subject._id || req.subject,
              faculty: req.faculty?._id || req.faculty || undefined,
              facultyCode: req.facultyCode || '',
              roomType: 'Lab',
              roomId: shared.venue._id,
              roomDetails,
              isCombinedClass: true,
              combinedSections: req.combinedSections,
              isContinuousLab: true,
              linkedSlotId: shared.linkedSlotId,
              labSessionNumber: req.sessionNumber,
              labPeriodIndex: 2
            }
          );
          // Mark section availability busy for these shared slots
          globalOccupancy.sectionBusy.add(`${shared.day}|${shared.period._id.toString()}|${sectionIdStr}`);
          globalOccupancy.sectionBusy.add(`${shared.day}|${shared.period2._id.toString()}|${sectionIdStr}`);
        } else {
          preAllocatedEntries.push({
            _id: new mongoose.Types.ObjectId(),
            section: section._id,
            day: shared.day,
            period: shared.period._id,
            subject: req.subject._id || req.subject,
            faculty: req.faculty?._id || req.faculty || undefined,
            facultyCode: req.facultyCode || '',
            roomType: 'Classroom',
            roomId: shared.venue._id,
            roomDetails,
            isCombinedClass: true,
            combinedSections: req.combinedSections,
            isContinuousLab: false,
            linkedSlotId: null,
            labSessionNumber: null
          });
          globalOccupancy.sectionBusy.add(`${shared.day}|${shared.period._id.toString()}|${sectionIdStr}`);
        }
      } else {
        remainingReqs.push(req);
      }
    }

    // Initialize local search state for remaining requirements
    const subjectDayCounts = {};
    const sectionDayPeriods = {};
    const sectionDayPracticalPeriods = {};

    // Register pre-allocated entries in tracking maps
    for (const entry of preAllocatedEntries) {
      const subIdStr = (entry.subject?._id || entry.subject).toString();
      if (!subjectDayCounts[subIdStr]) subjectDayCounts[subIdStr] = {};
      subjectDayCounts[subIdStr][entry.day] = (subjectDayCounts[subIdStr][entry.day] || 0) + 1;

      if (!sectionDayPeriods[entry.day]) sectionDayPeriods[entry.day] = new Set();
      const pObj = sectionSortedPeriods.find((p) => p._id.toString() === (entry.period?._id || entry.period).toString());
      if (pObj) sectionDayPeriods[entry.day].add(pObj.order || 1);

      if (entry.isContinuousLab || entry.roomType === 'Lab') {
        if (!sectionDayPracticalPeriods[entry.day]) sectionDayPracticalPeriods[entry.day] = new Set();
        if (pObj) sectionDayPracticalPeriods[entry.day].add(pObj.order || 1);
      }
    }

    const searchStats = {
      startTime: Date.now(),
      nodesVisited: 0,
      backtracksCount: 0,
      deadEndsEncountered: 0,
      lookAheadRejections: 0,
      limitExhausted: false,
      lastFailingReq: null
    };

    const remainingSectionIds = sections.slice(idx + 1).map((s) => s._id.toString());

    // Clone global occupancy and faculty workload for this section's CSP search
    // so globalOccupancy remains pristine external commitments for compaction
    const sectionSolverOccupancy = {
      facultyBusy: new Set(globalOccupancy.facultyBusy),
      roomBusy: new Set(globalOccupancy.roomBusy),
      sectionBusy: new Set(globalOccupancy.sectionBusy)
    };
    const sectionFacultyDayWorkload = new Map();
    for (const [k, v] of globalFacultyDayWorkload.entries()) {
      sectionFacultyDayWorkload.set(k, { ...v });
    }

    // Solve remaining requirements for this section
    const solvedEntries = await solveCSP({
      requirements: remainingReqs,
      assignedEntries: preAllocatedEntries,
      occupancy: sectionSolverOccupancy,
      facultyDayWorkload: sectionFacultyDayWorkload,
      subjectDayCounts,
      sectionDayPeriods,
      sectionDayPracticalPeriods,
      workingDays,
      sortedPeriods: sectionSortedPeriods,
      consecutivePairs,
      allClassrooms,
      allLabs,
      sectionId: sectionIdStr,
      remainingSectionIds,
      semesterId,
      limits,
      searchStats,
      enableLookAhead: false
    });

    if (!solvedEntries) {
      if (idx === 0) {
        // The active class the administrator requested failed to solve
        const failingReq = searchStats.lastFailingReq;
        const subName = failingReq?.subject?.name || 'Subject';
        const facName = failingReq?.faculty?.fullName || 'Faculty Member';
        return {
          success: false,
          reason: `Unable to coordinate timetable for class '${section.name}'. Resource bottleneck on subject '${subName}' with faculty '${facName}'.`,
          code: searchStats.limitExhausted ? 'SEARCH_LIMIT_EXHAUSTED' : 'INSUFFICIENT_RESOURCE_CAPACITY',
          diagnostics: {
            sectionName: section.name,
            failingSubject: subName,
            failingFaculty: facName,
            nodesVisited: searchStats.nodesVisited,
            backtracksCount: searchStats.backtracksCount,
            deadEndsEncountered: searchStats.deadEndsEncountered,
            lookAheadRejections: searchStats.lookAheadRejections
          }
        };
      } else {
        // A downstream class in the queue cannot be fully solved right now.
        // Mark as PENDING so the active class draft is preserved and rendered!
        console.log(`[GEN_FAIL] Section ${section.name} failed to solve! stats:`, {
          nodes: searchStats.nodesVisited,
          backtracks: searchStats.backtracksCount,
          deadEnds: searchStats.deadEndsEncountered,
          lookAheadRejections: searchStats.lookAheadRejections,
          limitExhausted: searchStats.limitExhausted,
          lastFailingReq: searchStats.lastFailingReq?.id,
          lastFailingSubject: searchStats.lastFailingReq?.subject?.name,
          lastFailingFaculty: searchStats.lastFailingReq?.facultyCode
        });
        coordinatedPlans[sectionIdStr] = {
          section,
          draftEntries: [],
          stats: { totalEntries: 0, theorySessions: 0, labSessions: 0, labPeriods: 0 },
          status: 'PENDING',
          unconfigured: true
        };
        continue;
      }
    }

    // Optimize schedule compactness: eliminate leading & internal idle gaps
    // Pass globalOccupancy (prior sections + external commitments only) so this section can compact freely
    const compactedSolvedEntries = optimizeScheduleCompactness({
      entries: solvedEntries,
      sortedPeriods: sectionSortedPeriods,
      workingDays,
      baseOccupancy: globalOccupancy,
      assignments,
      sectionId: sectionIdStr
    });

    // Update globalOccupancy and globalFacultyDayWorkload with final compacted entries
    for (const entry of compactedSolvedEntries) {
      const pId = (entry.period?._id || entry.period).toString();
      const fId = (entry.faculty?._id || entry.faculty)?.toString() || (entry.facultyCode ? `CODE:${entry.facultyCode}` : '');
      const rId = (entry.roomId?._id || entry.roomId)?.toString();
      if (fId) globalOccupancy.facultyBusy.add(`${entry.day}|${pId}|${fId}`);
      if (rId) globalOccupancy.roomBusy.add(`${entry.day}|${pId}|${rId}`);
      globalOccupancy.sectionBusy.add(`${entry.day}|${pId}|${sectionIdStr}`);

      if (fId && !preAllocatedEntries.includes(entry)) {
        const facDayKey = `${entry.day}|${fId}`;
        if (!globalFacultyDayWorkload.has(facDayKey)) {
          globalFacultyDayWorkload.set(facDayKey, { morning: 0, afternoon: 0, total: 0 });
        }
        const stat = globalFacultyDayWorkload.get(facDayKey);
        const pObj = sectionSortedPeriods.find((p) => p._id.toString() === pId);
        if (isMorningPeriod(pObj || entry.period)) stat.morning++;
        else stat.afternoon++;
        stat.total++;
      }
    }

    // Register newly scheduled combined events in scheduledCombinedEvents
    for (const entry of compactedSolvedEntries) {
      if (entry.isCombinedClass && !preAllocatedEntries.includes(entry)) {
        const subIdStr = (entry.subject?._id || entry.subject).toString();
        const facIdStr = (entry.faculty?._id || entry.faculty)?.toString() || (entry.facultyCode ? `CODE:${entry.facultyCode}` : 'UNMAPPED');
        const sessionNum = entry.labSessionNumber || 1;
        const combinedKey = `${subIdStr}_${facIdStr}_${sessionNum}`;

        if (!scheduledCombinedEvents.has(combinedKey)) {
          const isLab = entry.isContinuousLab;
          let p2Obj = null;
          if (isLab) {
            const partner = compactedSolvedEntries.find(
              (p) => p !== entry && p.linkedSlotId === entry.linkedSlotId
            );
            if (partner && entry.labPeriodIndex === 1) {
              p2Obj = sectionSortedPeriods.find((p) => p._id.toString() === (partner.period?._id || partner.period).toString());
            }
          }

          const p1Obj = sectionSortedPeriods.find((p) => p._id.toString() === (entry.period?._id || entry.period).toString());
          const venueObj = isLab
            ? allLabs.find((l) => l._id.toString() === entry.roomId.toString())
            : allClassrooms.find((c) => c._id.toString() === entry.roomId.toString());

          if (isLab && p2Obj) {
            scheduledCombinedEvents.set(combinedKey, {
              day: entry.day,
              period: p1Obj,
              period2: p2Obj,
              venue: venueObj,
              venueType: 'Lab',
              isLab: true,
              linkedSlotId: entry.linkedSlotId
            });
          } else if (!isLab) {
            scheduledCombinedEvents.set(combinedKey, {
              day: entry.day,
              period: p1Obj,
              venue: venueObj,
              venueType: 'Classroom',
              isLab: false
            });
          }
        }
      }
    }

    // Calculate quality metrics
    const qualityMetrics = calculateScheduleQualityMetrics(compactedSolvedEntries, sectionSortedPeriods, workingDays);

    let theoryCount = 0;
    let labSlotCount = 0;
    for (const e of compactedSolvedEntries) {
      if (e.isContinuousLab) labSlotCount++;
      else theoryCount++;
    }

    const subjectMap = new Map(
      assignments
        .filter((a) => a.subject)
        .map((a) => [(a.subject?._id || a.subject).toString(), a.subject])
    );
    const facultyMap = new Map(
      assignments
        .filter((a) => a.faculty)
        .map((a) => [(a.faculty?._id || a.faculty).toString(), a.faculty])
    );

    const populatedSolvedEntries = compactedSolvedEntries.map((entry) => {
      const sId = (entry.subject?._id || entry.subject)?.toString();
      const fId = (entry.faculty?._id || entry.faculty)?.toString();
      const pId = (entry.period?._id || entry.period)?.toString();
      const periodDoc = sectionSortedPeriods.find((p) => p._id.toString() === pId);
      return {
        ...entry,
        subject: (sId ? subjectMap.get(sId) : null) || entry.subject,
        faculty: (fId ? facultyMap.get(fId) : null) || entry.faculty || undefined,
        facultyCode: entry.facultyCode || (entry.faculty ? (entry.faculty.facultyId || entry.faculty.fullName) : ''),
        period: periodDoc || entry.period
      };
    });

    coordinatedPlans[sectionIdStr] = {
      section,
      draftEntries: populatedSolvedEntries,
      stats: {
        totalEntries: compactedSolvedEntries.length,
        theorySessions: theoryCount,
        labSessions: labSlotCount / 2,
        labPeriods: labSlotCount,
        optimizationScore: qualityMetrics.optimizationScore,
        qualityRating: qualityMetrics.qualityRating,
        conflictsCount: 0
      }
    };
  }

  return {
    success: true,
    coordinatedPlans,
    timingConfig,
    sortedPeriods,
    sections
  };
};

/**
 * Validate an existing draft timetable against all academic rules and conflicts.
 * Evaluates faculty conflicts, room conflicts, section conflicts, and session completeness.
 *
 * @param {Object} params
 * @param {Array} params.draftEntries - Entries of the current draft
 * @param {string} params.semesterId
 * @param {string} params.sectionId
 * @param {Array} [params.savedTimetables] - Timetables from other classes in this session
 * @returns {Promise<Object>} { isValid, hasConflicts, conflicts, requiredVsAllocated, summary }
 */
const validateDraftSchedule = async ({
  draftEntries = [],
  semesterId,
  sectionId,
  savedTimetables = []
}) => {
  const [allPeriods, rawAssignments, semesterDoc] = await Promise.all([
    Period.find({ status: 'ACTIVE' }).lean(),
    FacultyAssignment.find({
      semester: semesterId,
      $or: [{ section: sectionId }, { combinedSections: sectionId }],
      status: 'ACTIVE'
    })
      .populate('subject', 'name code credits subjectType')
      .populate('faculty', 'fullName facultyId')
      .lean(),
    Semester.findById(semesterId).lean()
  ]);

  const assignments = deduplicateAssignmentsBySubject(rawAssignments, sectionId);

  const periodsMap = new Map(allPeriods.map((p) => [p._id.toString(), p]));

  // 1. Check Conflicts
  const { facultyBusy, roomBusy, sectionBusy, combinedEventsMap } = await buildOccupancyMap({
    savedTimetables,
    excludeSectionId: sectionId,
    excludeSemesterId: semesterId,
    academicYear: semesterDoc?.academicYear
  });

  const conflicts = [];
  const localFaculty = new Set();
  const localRoom = new Set();
  const localSection = new Set();

  for (const entry of draftEntries) {
    const pId = (entry.period?._id || entry.period)?.toString() || '';
    const fId = (entry.faculty?._id || entry.faculty)?.toString() || (entry.facultyCode ? `CODE:${entry.facultyCode}` : '');
    const rId = (entry.roomId?._id || entry.roomId)?.toString() || '';
    const sId = (entry.section?._id || entry.section || sectionId)?.toString() || '';
    const day = entry.day;
    const periodObj = periodsMap.get(pId);
    const periodLabel = periodObj ? `${periodObj.periodNumber} (${periodObj.startTime} - ${periodObj.endTime})` : pId;

    const facKey = `${day}|${pId}|${fId}`;
    const roomKey = `${day}|${pId}|${rId}`;
    const secKey = `${day}|${pId}|${sId}`;

    // Faculty conflict (external live/saved)
    if (facultyBusy.has(facKey)) {
      const isSharedCombined =
        entry.isCombinedClass &&
        combinedEventsMap &&
        combinedEventsMap.has(facKey) &&
        combinedEventsMap.get(facKey).subjectId === (entry.subject?._id || entry.subject)?.toString() &&
        combinedEventsMap.get(facKey).roomId === (entry.roomId?._id || entry.roomId)?.toString();

      if (!isSharedCombined) {
        conflicts.push({
          type: 'FACULTY_CONFLICT',
          severity: 'ERROR',
          message: `Faculty member is already scheduled in another class during ${periodLabel} on ${day}.`,
          day,
          period: pId,
          entityId: fId
        });
      }
    }

    // Faculty conflict (internal draft overlap)
    if (localFaculty.has(facKey)) {
      conflicts.push({
        type: 'DUPLICATE_FACULTY_IN_DRAFT',
        severity: 'ERROR',
        message: `Faculty member has multiple sessions scheduled simultaneously during ${periodLabel} on ${day}.`,
        day,
        period: pId,
        entityId: fId
      });
    }
    localFaculty.add(facKey);

    // Room conflict (external live/saved)
    if (roomBusy.has(roomKey)) {
      const isSharedCombined =
        entry.isCombinedClass &&
        combinedEventsMap &&
        combinedEventsMap.has(facKey) &&
        combinedEventsMap.get(facKey).subjectId === (entry.subject?._id || entry.subject)?.toString() &&
        combinedEventsMap.get(facKey).roomId === (entry.roomId?._id || entry.roomId)?.toString();

      if (!isSharedCombined) {
        conflicts.push({
          type: 'ROOM_CONFLICT',
          severity: 'ERROR',
          message: `Room (${entry.roomDetails?.roomNumber || 'Venue'}) is already occupied by another class during ${periodLabel} on ${day}.`,
          day,
          period: pId,
          entityId: rId
        });
      }
    }

    // Room conflict (internal draft overlap)
    if (localRoom.has(roomKey)) {
      conflicts.push({
        type: 'DUPLICATE_ROOM_IN_DRAFT',
        severity: 'ERROR',
        message: `Room (${entry.roomDetails?.roomNumber || 'Venue'}) is double-booked during ${periodLabel} on ${day}.`,
        day,
        period: pId,
        entityId: rId
      });
    }
    localRoom.add(roomKey);

    // Section double-booking
    if (localSection.has(secKey)) {
      conflicts.push({
        type: 'SECTION_DOUBLE_BOOKED',
        severity: 'ERROR',
        message: `Section has multiple sessions scheduled simultaneously during ${periodLabel} on ${day}.`,
        day,
        period: pId
      });
    }
    localSection.add(secKey);
  }

  // 2. Check Session Completeness against FacultyAssignments
  const requiredVsAllocated = [];
  let isComplete = true;

  for (const assign of assignments) {
    const subId = (assign.subject?._id || assign.subject).toString();
    const isLab = assign.subjectType === 'Practical' || assign.subjectType === 'Lab';
    const numCredits = (assign.credits !== undefined && assign.credits !== null && !isNaN(assign.credits))
      ? Number(assign.credits)
      : (assign.subject?.credits !== undefined && assign.subject?.credits !== null && !isNaN(assign.subject.credits) ? Number(assign.subject.credits) : 3);
    const reqs = calculateSessionRequirements({
      credits: numCredits,
      subjectType: assign.subjectType,
      customWeeklySessions: assign.weeklySessions
    });

    // Report any inconsistency between configured credits and session count
    if (reqs.hasConflict) {
      conflicts.push({
        type: 'CREDIT_SESSION_INCONSISTENCY',
        severity: 'WARNING',
        message: reqs.conflictMessage,
        subjectId: subId,
        subjectName: assign.subject?.name || subId
      });
    }

    // Flag practical requirement exceeding consecutive limit for administrator review
    if (isLab && (assign.periodsPerSession > 2 || assign.durationMinutes > 100 || assign.consecutivePeriodsRequired > 2)) {
      conflicts.push({
        type: 'EXCEEDS_CONSECUTIVE_PRACTICAL_LIMIT',
        severity: 'ERROR',
        message: `Practical subject '${assign.subject?.name || subId}' requires ${assign.periodsPerSession || (assign.durationMinutes ? assign.durationMinutes / 50 : 3)} consecutive periods, which exceeds the maximum limit of two consecutive practical periods. Flagged for administrator review.`,
        subjectId: subId
      });
      isComplete = false;
    }

    const requiredSessions = reqs.weeklySessions;

    // Count scheduled in draft (matches by subject and faculty for multi-instructor theory courses)
    const matchingEntries = draftEntries.filter((e) => {
      const sameSub = (e.subject?._id || e.subject)?.toString() === subId;
      if (!sameSub) return false;
      if (isLab) return true;
      const eFac = (e.faculty?._id || e.faculty)?.toString() || e.facultyCode || '';
      const aFac = (assign.faculty?._id || assign.faculty)?.toString() || assign.facultyCode || '';
      return eFac && aFac ? eFac === aFac : true;
    });

    const allocatedSessions = isLab ? matchingEntries.length / 2 : matchingEntries.length;

    const diff = allocatedSessions - requiredSessions;
    if (diff !== 0) {
      isComplete = false;
    }

    // Practical Subject Day Distribution Validation (Requirement 2 & 6):
    // Practical sessions must be scheduled on distinct days (max 2 periods = 1 session per day)
    if (isLab && matchingEntries.length > 0) {
      const dayCounts = {};
      for (const me of matchingEntries) {
        dayCounts[me.day] = (dayCounts[me.day] || 0) + 1;
      }
      for (const d in dayCounts) {
        if (dayCounts[d] > 2) {
          conflicts.push({
            type: 'MULTIPLE_LAB_SESSIONS_SAME_DAY',
            severity: 'ERROR',
            message: `Practical subject '${assign.subject?.name || subId}' has more than one session scheduled on ${d}. Lab must be scheduled on distinct weekdays.`,
            day: d
          });
          isComplete = false;
        }
      }
    }

    requiredVsAllocated.push({
      subjectId: subId,
      subjectCode: assign.subject?.code || '',
      subjectName: assign.subject?.name || '',
      facultyName: assign.faculty?.fullName || '',
      credits: numCredits,
      subjectType: assign.subjectType,
      isLab,
      requiredSessions,
      allocatedSessions,
      totalWeeklyPeriods: isLab ? requiredSessions * 2 : requiredSessions,
      allocatedWeeklyPeriods: isLab ? allocatedSessions * 2 : allocatedSessions,
      isSatisfied: diff === 0,
      diff,
      hasConflict: Boolean(reqs.hasConflict),
      conflictMessage: reqs.conflictMessage || null
    });
  }

  // 3. Check Institutional Period & Saturday Half-Day Limits (Requirements 1 & 3)
  const dayPeriodCounts = {};
  for (const entry of draftEntries) {
    dayPeriodCounts[entry.day] = (dayPeriodCounts[entry.day] || 0) + 1;
    const pId = (entry.period?._id || entry.period).toString();
    const periodObj = periodsMap.get(pId);

    // Hard Constraint: Saturday teaching periods strictly restricted to P1, P2, and P3 only
    if (entry.day === 'Saturday') {
      const order = periodObj?.order || (typeof entry.period === 'object' ? entry.period?.order : undefined) || 1;
      const pNum = periodObj?.periodNumber || (typeof entry.period === 'object' ? entry.period?.periodNumber : undefined) || '';
      if (order > 3 || (pNum && !['P1', 'P2', 'P3'].includes(pNum))) {
        conflicts.push({
          type: 'INVALID_SATURDAY_PERIOD',
          severity: 'ERROR',
          message: `Period ${pNum || pId} is scheduled on Saturday. Saturday is restricted to P1, P2, and P3 only.`,
          day: 'Saturday',
          period: pId
        });
      }
    }
  }

  // Hard Constraint: Saturday has a maximum of 3 teaching periods per class
  if ((dayPeriodCounts['Saturday'] || 0) > 3) {
    conflicts.push({
      type: 'SATURDAY_LIMIT_EXCEEDED',
      severity: 'ERROR',
      message: `Class exceeds maximum limit of 3 teaching periods on Saturday (${dayPeriodCounts['Saturday']} periods scheduled).`,
      day: 'Saturday'
    });
  }

  // Monday-Friday: Limit is bounded by available valid configured institutional periods
  const maxDayPeriods = allPeriods.length;
  for (const day in dayPeriodCounts) {
    if (day !== 'Saturday' && dayPeriodCounts[day] > maxDayPeriods) {
      conflicts.push({
        type: 'DAILY_PERIOD_LIMIT_EXCEEDED',
        severity: 'ERROR',
        message: `Class exceeds available teaching periods on ${day} (${dayPeriodCounts[day]} periods scheduled, max ${maxDayPeriods}).`,
        day
      });
    }
  }

  // 3b. RULE 4: Practical Session Consecutive Limit Check
  // Maximum of TWO consecutive practical periods for any class-section on a working day.
  // Three or more consecutive practical periods must never be allocated.
  const assignmentMap = new Map(
    assignments.map((a) => [(a.subject?._id || a.subject)?.toString(), a])
  );

  const daysToCheck = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  for (const day of daysToCheck) {
    const dayPracticalEntries = draftEntries.filter((entry) => {
      if (entry.day !== day) return false;
      if (entry.isContinuousLab) return true;
      if (entry.roomType === 'Lab' || entry.venueType === 'Lab') return true;
      const sId = (entry.subject?._id || entry.subject)?.toString();
      if (sId && assignmentMap.has(sId)) {
        const a = assignmentMap.get(sId);
        if (a.subjectType === 'Practical' || a.subjectType === 'Lab') return true;
      }
      if (entry.subject?.subjectType === 'Practical' || entry.subject?.subjectType === 'Lab') return true;
      return false;
    });

    if (dayPracticalEntries.length > 0) {
      const orders = [];
      for (const ent of dayPracticalEntries) {
        const pId = (ent.period?._id || ent.period)?.toString();
        const pObj = periodsMap.get(pId);
        const pOrder = pObj?.order || ent.periodOrder || (typeof ent.period === 'object' ? ent.period?.order : 1) || 1;
        orders.push(pOrder);
      }
      const uniqueOrders = Array.from(new Set(orders)).sort((a, b) => a - b);
      let streak = 0;
      let prev = null;
      let limitExceeded = false;
      for (const o of uniqueOrders) {
        if (prev !== null && o === prev + 1) {
          streak++;
        } else {
          streak = 1;
        }
        if (streak >= 3) {
          limitExceeded = true;
          break;
        }
        prev = o;
      }

      if (limitExceeded) {
        conflicts.push({
          type: 'CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED',
          severity: 'ERROR',
          message: 'Maximum two consecutive practical periods are allowed. Please select another period or day.',
          day
        });
      }
    }
  }

  // 4. RULE 1: Faculty Daily Workload Distribution Audit
  // Target: 4 teaching sessions per faculty per day (2 Morning, 2 Afternoon)
  const facultyDayAllocations = new Map(); // key = `${day}|${facultyId}` -> { day, facultyId, morning, afternoon, total }
  const facultyMetaMap = new Map(); // key = facultyId -> display name

  for (const entry of draftEntries) {
    const fId = (entry.faculty?._id || entry.faculty)?.toString() || (entry.facultyCode ? `CODE:${entry.facultyCode}` : null);
    if (!fId) continue;

    if (!facultyMetaMap.has(fId)) {
      facultyMetaMap.set(fId, entry.faculty?.fullName || entry.facultyCode || fId);
    }

    const day = entry.day;
    const pId = (entry.period?._id || entry.period)?.toString() || '';
    const periodObj = periodsMap.get(pId);
    const isMorning = isMorningPeriod(periodObj || entry.period);

    const key = `${day}|${fId}`;
    if (!facultyDayAllocations.has(key)) {
      facultyDayAllocations.set(key, { day, facultyId: fId, morning: 0, afternoon: 0, total: 0 });
    }
    const stat = facultyDayAllocations.get(key);
    if (isMorning) stat.morning++;
    else stat.afternoon++;
    stat.total++;
  }

  const facultyWorkloadSummary = [];
  const facultyIds = Array.from(facultyMetaMap.keys());

  for (const fId of facultyIds) {
    const fName = facultyMetaMap.get(fId);
    const dailyBreakdown = [];
    let weeklyTotal = 0;

    for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']) {
      const key = `${day}|${fId}`;
      const stat = facultyDayAllocations.get(key) || { morning: 0, afternoon: 0, total: 0 };
      const deficit = Math.max(0, 4 - stat.total);
      weeklyTotal += stat.total;

      // Check daily limit (Hard limit: max 4 teaching sessions per day)
      // Only for individual mapped faculty (not shared department codes like CODE:MATHS/STAT)
      if (stat.total > 4 && !fId.startsWith('CODE:')) {
        conflicts.push({
          type: 'FACULTY_EXCEEDS_DAILY_LIMIT',
          severity: 'ERROR',
          message: `Faculty '${fName}' has ${stat.total} sessions scheduled on ${day}. Maximum allowed is 4 teaching sessions per day.`,
          day,
          facultyId: fId
        });
      }

      let statusDescription = 'No sessions scheduled';
      if (stat.total > 0) {
        if (stat.morning === 2 && stat.afternoon === 2) {
          statusDescription = 'Target Met (2 Morning, 2 Afternoon)';
        } else if (stat.total === 4) {
          statusDescription = `Target Met (4/4) — Distribution: ${stat.morning} Morning, ${stat.afternoon} Afternoon`;
        } else {
          statusDescription = `${stat.morning} Morning, ${stat.afternoon} Afternoon (Deficit: ${deficit} below daily target 4)`;
        }
      }

      dailyBreakdown.push({
        day,
        morning: stat.morning,
        afternoon: stat.afternoon,
        total: stat.total,
        target: 4,
        targetMorning: 2,
        targetAfternoon: 2,
        remainingDeficit: deficit,
        status: statusDescription
      });
    }

    facultyWorkloadSummary.push({
      facultyId: fId,
      facultyName: fName,
      weeklyTotalSessions: weeklyTotal,
      dailyBreakdown
    });
  }

  // 5. RULE 2: Subject Daily Repetition Restriction Check
  // Max occurrences of same subject per class-section per day is 2. (Lab continuous 2-period counts as 1 session)
  const subjectDayOccurrences = {}; // key = `${day}|${subjectId}` -> count
  const subjectMetaMap = new Map();

  for (const entry of draftEntries) {
    const sId = (entry.subject?._id || entry.subject)?.toString() || '';
    if (!sId) continue;
    if (!subjectMetaMap.has(sId)) {
      subjectMetaMap.set(sId, entry.subject?.name || entry.subject?.code || sId);
    }
    // If practical continuous lab, period 2 has labPeriodIndex === 2; count the continuous session once
    if (entry.isContinuousLab && entry.labPeriodIndex === 2) {
      continue;
    }
    const key = `${entry.day}|${sId}`;
    subjectDayOccurrences[key] = (subjectDayOccurrences[key] || 0) + 1;
  }

  const subjectRepetitionSummary = [];
  for (const key in subjectDayOccurrences) {
    const [d, sId] = key.split('|');
    const occCount = subjectDayOccurrences[key];
    const sName = subjectMetaMap.get(sId) || sId;
    subjectRepetitionSummary.push({
      day: d,
      subjectId: sId,
      subjectName: sName,
      occurrences: occCount,
      isAllowed: occCount <= 2
    });
    if (occCount > 2) {
      conflicts.push({
        type: 'SUBJECT_EXCEEDS_DAILY_LIMIT',
        severity: 'ERROR',
        message: `Subject '${sName}' appears ${occCount} times on ${d}. Maximum allowed is 2 occurrences per class per day.`,
        day: d,
        subjectId: sId
      });
    }
  }

  // 6. RULE 3: Mixed & Balanced Timetable Pattern Check
  // Detect repetitive subject sequences across days (e.g. identical subject order on Monday and Tuesday)
  const dailySubjectSequences = {};
  for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']) {
    const dayEntries = draftEntries
      .filter((e) => e.day === day && (!e.isContinuousLab || e.labPeriodIndex !== 2))
      .sort((a, b) => {
        const pA = periodsMap.get((a.period?._id || a.period)?.toString())?.order || a.period?.order || 1;
        const pB = periodsMap.get((b.period?._id || b.period)?.toString())?.order || b.period?.order || 1;
        return pA - pB;
      });
    if (dayEntries.length > 0) {
      dailySubjectSequences[day] = dayEntries.map((e) => ({
        id: (e.subject?._id || e.subject)?.toString() || '',
        name: subjectMetaMap.get((e.subject?._id || e.subject)?.toString()) || 'Course'
      }));
    }
  }

  const repetitivePatterns = [];
  const daysList = Object.keys(dailySubjectSequences);
  for (let i = 0; i < daysList.length; i++) {
    for (let j = i + 1; j < daysList.length; j++) {
      const dayA = daysList[i];
      const dayB = daysList[j];
      const seqA = dailySubjectSequences[dayA];
      const seqB = dailySubjectSequences[dayB];
      if (seqA.length >= 3 && seqA.length === seqB.length) {
        const isIdentical = seqA.every((s, idx) => s.id === seqB[idx].id);
        if (isIdentical) {
          const names = seqA.map((s) => s.name);
          repetitivePatterns.push({
            dayA,
            dayB,
            sequence: names
          });
          conflicts.push({
            type: 'REPETITIVE_DAILY_PATTERN',
            severity: 'WARNING',
            message: `Timetable follows an identical subject sequence on ${dayA} and ${dayB}: [${names.join(' → ')}]. Varied allocation across days is recommended.`
          });
        }
      }
    }
  }

  const patternReport = {
    isVaried: repetitivePatterns.length === 0,
    hasRepetitivePatterns: repetitivePatterns.length > 0,
    repetitivePatterns,
    dailySequences: Object.fromEntries(
      Object.entries(dailySubjectSequences).map(([day, seq]) => [day, seq.map((s) => s.name)])
    )
  };

  // 7. Schedule Compactness & Gap Inspection
  const gapReport = inspectDailyScheduleGaps(draftEntries, allPeriods, daysToCheck);
  if (gapReport.hasGaps) {
    conflicts.push({
      type: 'SCHEDULE_GAPS_DETECTED',
      severity: 'WARNING',
      message: `Timetable has ${gapReport.totalGaps} avoidable gap(s) (${gapReport.leadingGaps} leading, ${gapReport.internalGaps} internal). Compacting schedules into consecutive periods starting from P1 is recommended.`
    });
  }

  const hardConflicts = conflicts.filter((c) => c.severity === 'ERROR');
  const isValid = hardConflicts.length === 0 && isComplete;

  const warnings = conflicts.filter((c) => c.severity === 'WARNING');

  return {
    isValid,
    hasConflicts: hardConflicts.length > 0,
    hasWarnings: warnings.length > 0,
    conflicts: hardConflicts,
    warnings,
    isComplete,
    requiredVsAllocated,
    facultyWorkloadSummary,
    subjectRepetitionSummary,
    patternReport,
    scheduleCompactness: gapReport,
    summary: isValid
      ? 'Timetable satisfies all credit requirements, daily limits, and has zero conflicts.'
      : `Timetable has ${hardConflicts.length} conflict(s) and ${isComplete ? 'all' : 'incomplete'} session requirements.`
  };
};

/**
 * Comprehensive Validation of the Entire Generation Session Scope for Publishing.
 * Re-validates every saved class, cross-semester faculty non-collision,
 * room availability, and consecutive laboratory period continuity.
 *
 * @param {Object} params
 * @param {Object} params.sessionDoc - TimetableGenerationSession document
 * @returns {Promise<Object>} Comprehensive scope audit report
 */
const validateEntireSessionScope = async ({ sessionDoc }) => {
  if (!sessionDoc) {
    return {
      canPublish: false,
      reason: 'Generation session document is required.'
    };
  }

  const queue = sessionDoc.sectionsQueue || [];
  const savedTimetables = sessionDoc.savedTimetables || [];

  // 1. Verify Queue Completeness: Every section in queue must be saved
  if (queue.length === 0) {
    return {
      canPublish: false,
      reason: 'No class sections found in generation queue.',
      code: 'EMPTY_QUEUE'
    };
  }

  const unsavedSections = queue.filter((q) => q.status !== 'SAVED');
  if (unsavedSections.length > 0) {
    return {
      canPublish: false,
      reason: `Cannot publish: ${unsavedSections.length} of ${queue.length} class sections are not yet saved.`,
      code: 'UNFINISHED_SECTIONS',
      unsavedCount: unsavedSections.length
    };
  }

  if (savedTimetables.length < queue.length) {
    return {
      canPublish: false,
      reason: `Cannot publish: Only ${savedTimetables.length} of ${queue.length} class timetables are saved in session.`,
      code: 'MISSING_SAVED_TIMETABLES'
    };
  }

  const allPeriods = await Period.find({ status: 'ACTIVE' }).lean();
  const periodsMap = new Map(allPeriods.map((p) => [p._id.toString(), p]));

  // 2. Fetch External Live Entries (excluding sections being published)
  const targetSectionIds = savedTimetables.map((s) => (s.section?._id || s.section).toString());
  const externalLiveEntries = await TimetableEntry.find({
    status: 'ACTIVE',
    section: { $nin: targetSectionIds },
    semester: sessionDoc.semester
  }).lean();

  const externalFacultyBusy = new Set();
  const externalRoomBusy = new Set();
  for (const entry of externalLiveEntries) {
    const fId = entry.faculty || entry.substituteFaculty;
    if (entry.day && entry.period) {
      const pStr = entry.period.toString();
      if (fId) externalFacultyBusy.add(`${entry.day}|${pStr}|${fId.toString()}`);
      if (entry.roomId) externalRoomBusy.add(`${entry.day}|${pStr}|${entry.roomId.toString()}`);
    }
  }

  // 3. Cross-Class Non-Collision Check across all saved classes
  const conflicts = [];
  const sessionFacultySlots = new Map(); // key -> { sectionId, day, period }
  const sessionRoomSlots = new Map();

  const sectionReports = [];

  for (const saved of savedTimetables) {
    const secId = (saved.section?._id || saved.section).toString();
    const entries = saved.entries || [];

    // Per-class validation
    const classVal = await validateDraftSchedule({
      draftEntries: entries,
      semesterId: sessionDoc.semester,
      sectionId: secId,
      savedTimetables: savedTimetables.filter(
        (s) => (s.section?._id || s.section).toString() !== secId
      )
    });

    if (classVal.hasConflicts) {
      for (const c of classVal.conflicts) {
        conflicts.push({
          ...c,
          sectionId: secId
        });
      }
    }

    if (!classVal.isComplete) {
      conflicts.push({
        type: 'INCOMPLETE_REQUIRED_SESSIONS',
        severity: 'ERROR',
        sectionId: secId,
        message: `Section has unallocated mandatory sessions.`
      });
    }

    // Check external collision and cross-section collision
    for (const e of entries) {
      const pId = (e.period?._id || e.period)?.toString() || '';
      const fId = (e.faculty?._id || e.faculty)?.toString() || (e.facultyCode ? `CODE:${e.facultyCode}` : '');
      const rId = (e.roomId?._id || e.roomId)?.toString() || '';
      const day = e.day;
      const periodObj = periodsMap.get(pId);
      const periodLabel = periodObj
        ? `Period ${periodObj.periodNumber} (${periodObj.startTime} - ${periodObj.endTime})`
        : pId;

      const facKey = fId ? `${day}|${pId}|${fId}` : null;
      const rmKey = `${day}|${pId}|${rId}`;

      // External conflict
      if (facKey && externalFacultyBusy.has(facKey)) {
        conflicts.push({
          type: 'EXTERNAL_FACULTY_CONFLICT',
          severity: 'ERROR',
          sectionId: secId,
          day,
          period: pId,
          message: `Faculty is booked in another semester during ${periodLabel} on ${day}.`
        });
      }

      if (externalRoomBusy.has(rmKey)) {
        conflicts.push({
          type: 'EXTERNAL_ROOM_CONFLICT',
          severity: 'ERROR',
          sectionId: secId,
          day,
          period: pId,
          message: `Room is booked by another semester during ${periodLabel} on ${day}.`
        });
      }

      // Cross-section conflict within the session
      if (facKey && sessionFacultySlots.has(facKey)) {
        const otherSec = sessionFacultySlots.get(facKey);
        const isSharedCombined =
          (e.isCombinedClass || otherSec.isCombinedClass) &&
          (e.subject?._id || e.subject)?.toString() === (otherSec.subject?._id || otherSec.subject)?.toString() &&
          (e.roomId?._id || e.roomId)?.toString() === (otherSec.roomId?._id || otherSec.roomId)?.toString();

        if (otherSec.sectionId !== secId && !isSharedCombined) {
          conflicts.push({
            type: 'CROSS_SECTION_FACULTY_CONFLICT',
            severity: 'ERROR',
            sectionId: secId,
            conflictingSectionId: otherSec.sectionId,
            day,
            period: pId,
            message: `Faculty member is double-booked between two classes in this semester during ${periodLabel} on ${day}.`
          });
        }
      } else if (facKey) {
        sessionFacultySlots.set(facKey, {
          sectionId: secId,
          day,
          period: pId,
          isCombinedClass: e.isCombinedClass,
          subject: e.subject,
          roomId: e.roomId
        });
      }

      if (sessionRoomSlots.has(rmKey)) {
        const otherSec = sessionRoomSlots.get(rmKey);
        const otherFacId = (otherSec.faculty?._id || otherSec.faculty)?.toString() || otherSec.facultyCode || '';
        const currentFacId = (e.faculty?._id || e.faculty)?.toString() || e.facultyCode || '';
        const isSharedCombined =
          (e.isCombinedClass || otherSec.isCombinedClass) &&
          (e.subject?._id || e.subject)?.toString() === (otherSec.subject?._id || otherSec.subject)?.toString() &&
          (currentFacId && otherFacId ? currentFacId === otherFacId : true);

        if (otherSec.sectionId !== secId && !isSharedCombined) {
          conflicts.push({
            type: 'CROSS_SECTION_ROOM_CONFLICT',
            severity: 'ERROR',
            sectionId: secId,
            conflictingSectionId: otherSec.sectionId,
            day,
            period: pId,
            message: `Room is double-booked between two classes in this semester during ${periodLabel} on ${day}.`
          });
        }
      } else {
        sessionRoomSlots.set(rmKey, {
          sectionId: secId,
          day,
          period: pId,
          isCombinedClass: e.isCombinedClass,
          subject: e.subject,
          faculty: e.faculty
        });
      }
    }

    sectionReports.push({
      sectionId: secId,
      totalEntries: entries.length,
      isValid: classVal.isValid,
      allocationStats: saved.allocationStats
    });
  }

  const canPublish = conflicts.length === 0;

  return {
    canPublish,
    totalSectionsCount: queue.length,
    savedSectionsCount: savedTimetables.length,
    hasConflicts: conflicts.length > 0,
    conflictsCount: conflicts.length,
    conflicts,
    sectionReports,
    summary: canPublish
      ? 'All class sections in generation scope are 100% verified and eligible for publication.'
      : `Publication blocked due to ${conflicts.length} unresolved scheduling conflicts across the scope.`
  };
};

module.exports = {
  buildOccupancyMap,
  getConsecutivePeriodPairs,
  expandSessionRequirements,
  generateCandidatesForReq,
  scoreCandidate,
  solveCSP,
  evaluateFutureClassFeasibility,
  calculateScheduleQualityMetrics,
  inspectDailyScheduleGaps,
  optimizeScheduleCompactness,
  parseFlexibleTimeToMinutes,
  isMorningPeriod,
  filterPeriodsForTimingConfig,
  generateTimetableForSection,
  generateGlobalPlanForScope,
  calculateWeeklyCapacity,
  deduplicateAssignmentsBySubject,
  validateDraftSchedule,
  validateEntireSessionScope,
  wouldExceedConsecutivePracticalLimit
};

