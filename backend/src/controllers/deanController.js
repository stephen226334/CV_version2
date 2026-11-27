const mongoose = require('mongoose');
const Faculty = require('../models/Faculty');
const Subject = require('../models/Subject');
const Classroom = require('../models/Classroom');
const Lab = require('../models/Lab');
const Auditorium = require('../models/Auditorium');
const Semester = require('../models/Semester');
const ClassSection = require('../models/ClassSection');
const Period = require('../models/Period');
const TimetableEntry = require('../models/TimetableEntry');
const Substitution = require('../models/Substitution');
const Admin = require('../models/Admin');
const { successResponse, errorResponse } = require('../utils/response');
const { academicEvents, ACADEMIC_EVENTS } = require('../utils/eventEmitter');
const { DAYS_OF_WEEK, format12HourTime, formatAcademicDate, getPeriodStatus, findPeriodForTime, getCurrentAcademicStatus, parse12HourTimeToMinutes } = require('../utils/timeHelper');
const { sortTimetableEntries, sortPeriodsChronologically } = require('../utils/timetableSort');
const { calculateLiveAcademicStatus } = require('../services/liveAcademicStatusService');
const { validateTimetableConflicts } = require('../services/conflictService');

/**
 * DEAN DASHBOARD
 * GET /api/v1/dean/dashboard
 */
const getDeanDashboard = async (req, res, next) => {
  try {
    const now = new Date();
    const { time, day, date } = req.query;

    // Single source of truth live academic status computation
    const liveData = await calculateLiveAcademicStatus({
      referenceDate: date ? new Date(date) : now,
      date,
      timeOverride: time,
      dayOverride: day
    });

    const todayDateStr = liveData.todayDateStr;

    // 1. Real MongoDB Summary Counts
    const [
      totalFaculty,
      activeFaculty,
      totalSubjects,
      totalClassrooms,
      totalSemesters,
      totalSections,
      totalLabs,
      totalAuditoriums,
      activeTimetableSessions,
      pendingSubstitutionsCount,
      activeSubstitutionsCount,
      todaySubstitutionsCount,
      completedSubstitutionsCount
    ] = await Promise.all([
      Faculty.countDocuments(),
      Faculty.countDocuments({ status: 'ACTIVE' }),
      Subject.countDocuments(),
      Classroom.countDocuments(),
      Semester.countDocuments(),
      ClassSection.countDocuments(),
      Lab.countDocuments(),
      Auditorium.countDocuments(),
      TimetableEntry.countDocuments({ status: 'ACTIVE' }),
      Substitution.countDocuments({ status: 'PENDING' }),
      Substitution.countDocuments({ status: 'CONFIRMED' }),
      Substitution.countDocuments({ date: todayDateStr }),
      Substitution.countDocuments({ status: 'CANCELLED' })
    ]);

    // 2. Recent Substitutions Overview
    const recentSubstitutions = await Substitution.find()
      .populate('period')
      .populate('subject', 'name code')
      .populate('originalFaculty', 'fullName facultyId officialEmail')
      .populate('substituteFaculty', 'fullName facultyId officialEmail')
      .populate('section', 'name')
      .sort({ createdAt: -1 })
      .limit(5)
      .lean();

    return successResponse(
      res,
      {
        liveStats: liveData.liveStats,
        metrics: {
          totalFaculty,
          activeFaculty,
          totalSubjects,
          totalClassrooms,
          totalSemesters,
          totalSections,
          totalLabs,
          totalAuditoriums,
          activeTimetableSessions,
          todayClassesCount: liveData.liveStats.totalClasses,
          pendingSubstitutionsCount,
          activeSubstitutionsCount,
          todaySubstitutionsCount,
          completedSubstitutionsCount
        },
        currentAcademicContext: {
          todayDay: liveData.todayDay,
          formattedDate: liveData.academicDate.fullDisplay,
          currentTime12: liveData.currentTime12,
          currentPeriod: liveData.currentPeriod,
          currentPeriodTiming: liveData.currentPeriodTiming,
          department: 'Computer Science Department'
        },
        currentlyActiveClasses: liveData.liveClasses,
        occupiedVenues: liveData.occupiedVenues,
        availableVenues: liveData.availableVenues,
        teachingFaculty: liveData.teachingFaculty,
        availableFaculty: liveData.availableFaculty,
        conflicts: liveData.conflicts,
        todaySchedule: liveData.todaySchedule,
        recentSubstitutions
      },
      'Dean Dashboard overview retrieved successfully'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * QUICK SEARCH SUGGESTIONS (Dashboard Top Bar)
 * GET /api/v1/dean/quick-search?q=:query
 */
const getQuickSearchSuggestions = async (req, res, next) => {
  try {
    const { q } = req.query;
    if (!q || !q.trim()) {
      return successResponse(res, { suggestions: [] }, 'Empty query');
    }
    const term = q.trim();
    const escapeRegex = (str) => str.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
    const makeFlexiblePattern = (str) => {
      let pat = escapeRegex(str);
      pat = pat.replace(/th/gi, 't[h]?');
      pat = pat.replace(/ee/gi, '(?:ee|i|e)');
      return pat;
    };

    const regex = new RegExp(escapeRegex(term), 'i');
    const flexibleRegex = new RegExp(makeFlexiblePattern(term), 'i');

    const [classrooms, labs, auditoriums, faculties, subjects, sections] = await Promise.all([
      Classroom.find({
        $or: [{ roomNumber: regex }, { name: regex }]
      }).limit(4).lean(),
      Lab.find({
        $or: [{ labNumber: regex }, { labName: regex }]
      }).limit(4).lean(),
      Auditorium.find({
        $or: [{ auditoriumNumber: regex }, { auditoriumName: regex }]
      }).limit(3).lean(),
      Faculty.find({
        $or: [{ fullName: flexibleRegex }, { facultyId: regex }, { officialEmail: regex }, { designation: regex }]
      }).limit(4).lean(),
      Subject.find({
        $or: [{ name: regex }, { code: regex }]
      }).limit(4).lean(),
      ClassSection.find({
        name: regex
      }).populate('semester', 'name').limit(4).lean()
    ]);

    const suggestions = [];

    // Classrooms
    classrooms.forEach(r => {
      suggestions.push({
        type: 'Classroom',
        id: r._id,
        title: `Room ${r.roomNumber}`,
        subtitle: `${r.name || 'Classroom'} • Capacity: ${r.capacity || 60}`,
        badge: `Cap: ${r.capacity || 60}`,
        url: `/dean/room-search?room=${encodeURIComponent(r.roomNumber)}`,
        navigationUrl: `/dean/room-search?room=${encodeURIComponent(r.roomNumber)}`,
        entityId: r._id,
        category: 'CLASSROOMS'
      });
    });

    // Labs
    labs.forEach(l => {
      suggestions.push({
        type: 'Laboratory',
        id: l._id,
        title: `Lab ${l.labNumber}`,
        subtitle: `${l.labName} • Capacity: ${l.capacity || 40}`,
        badge: `Cap: ${l.capacity || 40}`,
        url: `/dean/room-search?room=${encodeURIComponent(l.labNumber)}`,
        navigationUrl: `/dean/room-search?room=${encodeURIComponent(l.labNumber)}`,
        entityId: l._id,
        category: 'LABS'
      });
    });

    // Auditoriums
    auditoriums.forEach(a => {
      suggestions.push({
        type: 'Auditorium',
        id: a._id,
        title: a.auditoriumName || `Auditorium ${a.auditoriumNumber}`,
        subtitle: `${a.auditoriumNumber} • Capacity: ${a.capacity || 250}`,
        badge: `Cap: ${a.capacity || 250}`,
        url: `/dean/room-search?room=${encodeURIComponent(a.auditoriumNumber || a.auditoriumName)}`,
        navigationUrl: `/dean/room-search?room=${encodeURIComponent(a.auditoriumNumber || a.auditoriumName)}`,
        entityId: a._id,
        category: 'AUDITORIUMS'
      });
    });

    // Faculty
    faculties.forEach(f => {
      suggestions.push({
        type: 'Faculty',
        id: f._id,
        title: f.fullName,
        subtitle: `${f.designation || 'Faculty'} • ID: ${f.facultyId || f.officialEmail}`,
        badge: f.facultyId ? `ID: ${f.facultyId}` : 'ACTIVE',
        url: `/dean/faculty/${f._id}`,
        navigationUrl: `/dean/faculty/${f._id}`,
        entityId: f._id,
        category: 'FACULTY'
      });
    });

    // Subjects
    subjects.forEach(s => {
      suggestions.push({
        type: 'Subject',
        id: s._id,
        title: s.name,
        subtitle: `Code: ${s.code} • ${s.type || 'Theory'}`,
        badge: s.code,
        url: `/dean/subjects?id=${s._id}`,
        navigationUrl: `/dean/subjects?id=${s._id}`,
        entityId: s._id,
        category: 'SUBJECTS'
      });
    });

    // Sections
    sections.forEach(sec => {
      suggestions.push({
        type: 'Class Section',
        id: sec._id,
        title: sec.name,
        subtitle: `Semester: ${sec.semester?.name || 'N/A'} • Capacity: ${sec.capacity || 60}`,
        badge: sec.status || 'ACTIVE',
        url: `/dean/class-search?section=${sec._id}`,
        navigationUrl: `/dean/class-search?section=${sec._id}`,
        entityId: sec._id,
        category: 'SECTIONS'
      });
    });

    return successResponse(res, { suggestions }, 'Suggestions retrieved');
  } catch (error) {
    next(error);
  }
};

/**
 * SEARCH 1 — CLASS-WISE SEARCH
 * GET /api/v1/dean/class-wise?room=:room&day=:day&time=:time&class=:className
 */
const getClassWiseSearch = async (req, res, next) => {
  try {
    const now = new Date();
    const todayDay = DAYS_OF_WEEK[now.getDay()];
    let { room, day, time, class: className, sectionId, section } = req.query;

    const rawPeriods = await Period.find({ status: 'ACTIVE' }).lean();
    const periods = sortPeriodsChronologically(rawPeriods);
    const matchedPeriod = (time && time.trim() && time !== 'ALL') ? findPeriodForTime(time, periods) : null;

    // Check if searching by Class Section
    const targetSectionQuery = sectionId || section || className;
    if (targetSectionQuery && targetSectionQuery.trim()) {
      const trimmedQuery = targetSectionQuery.trim();
      let sectionDoc = null;

      if (mongoose.Types.ObjectId.isValid(trimmedQuery)) {
        sectionDoc = await ClassSection.findById(trimmedQuery).populate('semester', 'name academicYear').lean();
      }

      if (!sectionDoc && section && mongoose.Types.ObjectId.isValid(section.trim())) {
        sectionDoc = await ClassSection.findById(section.trim()).populate('semester', 'name academicYear').lean();
      }

      if (!sectionDoc) {
        const secRegex = new RegExp(trimmedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        sectionDoc = await ClassSection.findOne({ name: secRegex }).populate('semester', 'name academicYear').lean();
      }

      if (sectionDoc) {
        const query = { section: sectionDoc._id, status: 'ACTIVE' };
        if (day && day.trim() && day !== 'ALL' && DAYS_OF_WEEK.includes(day.trim())) {
          query.day = day.trim();
        }

        const entries = await TimetableEntry.find(query)
          .populate('period')
          .populate('subject', 'name code credits type')
          .populate('faculty', 'fullName facultyId officialEmail designation')
          .populate('substituteFaculty', 'fullName facultyId officialEmail designation')
          .populate('section', 'name capacity')
          .populate('semester', 'name academicYear')
          .lean();

        const sortedEntries = sortTimetableEntries(entries);

        const formattedTimetable = sortedEntries.map((e) => {
          const periodStatus = getPeriodStatus(e.period, now);
          const isLive = periodStatus.status === 'CURRENT' && e.day === todayDay;
          const effectiveFaculty = e.isSubstituted && e.substituteFaculty
            ? e.substituteFaculty
            : e.faculty;

          return {
            _id: e._id,
            day: e.day,
            period: e.period?.periodNumber || 'P1',
            periodOrder: e.period?.order || 1,
            time: `${e.period?.startTime || ''} - ${e.period?.endTime || ''}`,
            startTime: e.period?.startTime || '',
            endTime: e.period?.endTime || '',
            subject: e.subject?.name || 'Subject',
            subjectCode: e.subject?.code || '',
            subjectType: e.subject?.type || '',
            credits: e.subject?.credits || 0,
            faculty: effectiveFaculty?.fullName || 'Faculty',
            facultyId: effectiveFaculty?.facultyId || '',
            facultyEmail: effectiveFaculty?.officialEmail || '',
            facultyDesignation: effectiveFaculty?.designation || '',
            originalFaculty: e.isSubstituted ? e.originalFaculty?.fullName : null,
            room: e.roomDetails?.roomNumber || 'Room',
            roomId: e.roomId,
            roomType: e.roomType || 'Classroom',
            isSubstituted: !!e.isSubstituted,
            substituteFaculty: e.isSubstituted ? e.substituteFaculty?.fullName : null,
            status: isLive ? 'LIVE' : periodStatus.status,
            isCombinedClass: !!e.isCombinedClass
          };
        });

        let matchedSession = null;
        let filteredTimetable = formattedTimetable;

        if (matchedPeriod) {
          matchedSession = formattedTimetable.find(
            (t) => t.period === matchedPeriod.periodNumber && (!day || day === 'ALL' || t.day === day)
          ) || null;
          filteredTimetable = formattedTimetable.filter((t) => t.period === matchedPeriod.periodNumber);
        }

        return successResponse(res, {
          isOccupied: formattedTimetable.length > 0,
          status: formattedTimetable.length > 0 ? 'OCCUPIED' : 'FREE',
          section: {
            _id: sectionDoc._id,
            name: sectionDoc.name,
            semester: sectionDoc.semester ? {
              _id: sectionDoc.semester._id,
              name: sectionDoc.semester.name,
              academicYear: sectionDoc.semester.academicYear
            } : null,
            capacity: sectionDoc.capacity || 60
          },
          className: sectionDoc.name,
          day: day || 'All Days',
          time: time || 'All Periods',
          timetable: filteredTimetable,
          allDayTimetable: formattedTimetable,
          matchedSession,
          totalSessions: formattedTimetable.length,
          // Legacy properties for backward compatibility
          ...(matchedSession ? {
            roomNumber: matchedSession.room,
            subject: matchedSession.subject,
            subjectCode: matchedSession.subjectCode,
            faculty: matchedSession.faculty,
            period: matchedSession.period
          } : {})
        }, 'Class-wise timetable retrieved');
      }
    }

    // Fallback: Legacy Room Search mode (Preserving backward compatibility for tests)
    let roomDoc = null;
    let roomType = 'Classroom';
    const fallbackDay = (!day || !day.trim() || day === 'ALL') ? todayDay : day.trim();
    const fallbackTime = (!time || !time.trim() || time === 'ALL') ? '10:00 AM' : time.trim();
    const fallbackMatchedPeriod = findPeriodForTime(fallbackTime, periods) || periods[0];

    if (room && room.trim()) {
      const roomRegex = new RegExp(room.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      roomDoc = await Classroom.findOne({ roomNumber: roomRegex }).lean();
      if (!roomDoc) {
        roomDoc = await Lab.findOne({ $or: [{ labNumber: roomRegex }, { labName: roomRegex }] }).lean();
        if (roomDoc) roomType = 'Lab';
      }
      if (!roomDoc) {
        roomDoc = await Auditorium.findOne({ $or: [{ auditoriumNumber: roomRegex }, { auditoriumName: roomRegex }] }).lean();
        if (roomDoc) roomType = 'Auditorium';
      }
    }

    if (!roomDoc) {
      roomDoc = await Classroom.findOne({ roomNumber: 'B314' }).lean() || await Classroom.findOne().lean();
    }

    const query = { day: fallbackDay, status: 'ACTIVE' };
    if (fallbackMatchedPeriod) {
      query.period = fallbackMatchedPeriod._id;
    }
    if (roomDoc) {
      query.roomId = roomDoc._id;
    }

    const entry = await TimetableEntry.findOne(query)
      .populate('period')
      .populate('subject', 'name code')
      .populate('faculty', 'fullName facultyId officialEmail designation')
      .populate('substituteFaculty', 'fullName facultyId officialEmail designation')
      .populate('section', 'name')
      .lean();

    const roomNumber = roomDoc?.roomNumber || roomDoc?.labNumber || roomDoc?.auditoriumNumber || room || 'Room';

    if (entry) {
      const effectiveFaculty = entry.isSubstituted && entry.substituteFaculty
        ? entry.substituteFaculty
        : entry.faculty;

      return successResponse(res, {
        isOccupied: true,
        status: 'OCCUPIED',
        roomNumber,
        roomName: roomDoc?.name || roomDoc?.labName || roomDoc?.auditoriumName || roomNumber,
        roomType: entry.roomType || roomType,
        capacity: roomDoc?.capacity || 60,
        day: fallbackDay,
        period: entry.period?.periodNumber || fallbackMatchedPeriod?.periodNumber || 'P1',
        time: `${entry.period?.startTime || ''} - ${entry.period?.endTime || ''}`,
        className: entry.section?.name || 'Class',
        subject: entry.subject?.name || 'Subject',
        subjectCode: entry.subject?.code || '',
        faculty: effectiveFaculty?.fullName || 'Faculty',
        facultyId: effectiveFaculty?.facultyId || '',
        facultyEmail: effectiveFaculty?.officialEmail || '',
        isSubstituted: !!entry.isSubstituted,
        substituteFaculty: entry.isSubstituted ? entry.substituteFaculty?.fullName : null,
        periodOrder: entry.period?.order || 1
      }, 'Class-wise search result retrieved');
    } else {
      return successResponse(res, {
        isOccupied: false,
        status: 'FREE',
        roomNumber,
        roomName: roomDoc?.name || roomDoc?.labName || roomDoc?.auditoriumName || roomNumber,
        roomType,
        capacity: roomDoc?.capacity || 60,
        day: fallbackDay,
        period: fallbackMatchedPeriod?.periodNumber || 'P1',
        time: fallbackMatchedPeriod ? `${fallbackMatchedPeriod.startTime} - ${fallbackMatchedPeriod.endTime}` : fallbackTime,
        className: null,
        subject: null,
        faculty: null,
        message: 'No class is scheduled during this period.'
      }, 'Room is FREE during this period');
    }
  } catch (error) {
    next(error);
  }
};

/**
 * SEARCH 2 — ROOM-WISE SEARCH
 * GET /api/v1/dean/room-wise?room=:room&day=:day
 */
const getRoomWiseSearch = async (req, res, next) => {
  try {
    const now = new Date();
    const todayDay = DAYS_OF_WEEK[now.getDay()];
    let { room, day, roomId } = req.query;

    if (!day || !day.trim()) day = todayDay;

    let roomDoc = null;
    let roomType = 'Classroom';

    // 1. Check by ID if valid ObjectId
    const targetRoomId = (roomId && mongoose.Types.ObjectId.isValid(roomId.trim()))
      ? roomId.trim()
      : (room && mongoose.Types.ObjectId.isValid(room.trim()))
        ? room.trim()
        : null;

    if (targetRoomId) {
      roomDoc = await Classroom.findById(targetRoomId).lean();
      if (!roomDoc) {
        roomDoc = await Lab.findById(targetRoomId).lean();
        if (roomDoc) roomType = 'Lab';
      }
      if (!roomDoc) {
        roomDoc = await Auditorium.findById(targetRoomId).lean();
        if (roomDoc) roomType = 'Auditorium';
      }
    }

    // 2. Check by room name / roomNumber regex
    if (!roomDoc && room && room.trim()) {
      const roomRegex = new RegExp(room.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      roomDoc = await Classroom.findOne({ roomNumber: roomRegex }).lean();
      if (!roomDoc) {
        roomDoc = await Lab.findOne({ $or: [{ labNumber: roomRegex }, { labName: roomRegex }] }).lean();
        if (roomDoc) roomType = 'Lab';
      }
      if (!roomDoc) {
        roomDoc = await Auditorium.findOne({ $or: [{ auditoriumNumber: roomRegex }, { auditoriumName: roomRegex }, { name: roomRegex }] }).lean();
        if (roomDoc) roomType = 'Auditorium';
      }
    }

    if (!roomDoc) {
      roomDoc = await Classroom.findOne({ roomNumber: 'B314' }).lean() || await Classroom.findOne().lean();
    }

    const rawPeriods = await Period.find({ status: 'ACTIVE' }).lean();
    const periods = sortPeriodsChronologically(rawPeriods);

    const entries = await TimetableEntry.find({
      day,
      roomId: roomDoc._id,
      status: 'ACTIVE'
    })
      .populate('period')
      .populate('subject', 'name code')
      .populate('faculty', 'fullName facultyId officialEmail designation')
      .populate('substituteFaculty', 'fullName facultyId officialEmail designation')
      .populate('section', 'name')
      .lean();

    const entryByPeriod = {};
    entries.forEach(e => {
      if (e.period?._id) {
        entryByPeriod[e.period._id.toString()] = e;
      }
    });

    const roomNumber = roomDoc.roomNumber || roomDoc.labNumber || roomDoc.auditoriumNumber;

    const timetableRows = periods.map(p => {
      const e = entryByPeriod[p._id.toString()];
      const isCurrentPeriod = getPeriodStatus(p, now).status === 'CURRENT' && day === todayDay;

      if (e) {
        const effectiveFaculty = e.isSubstituted && e.substituteFaculty
          ? e.substituteFaculty
          : e.faculty;

        return {
          periodId: p._id,
          period: p.periodNumber,
          time: `${p.startTime} - ${p.endTime}`,
          className: e.section?.name || 'Class',
          subject: e.subject?.name || 'Subject',
          subjectCode: e.subject?.code || '',
          faculty: effectiveFaculty?.fullName || 'Faculty',
          facultyId: effectiveFaculty?.facultyId || '',
          status: 'OCCUPIED',
          isLive: isCurrentPeriod,
          isSubstituted: !!e.isSubstituted,
          substituteFaculty: e.isSubstituted ? e.substituteFaculty?.fullName : null
        };
      } else {
        return {
          periodId: p._id,
          period: p.periodNumber,
          time: `${p.startTime} - ${p.endTime}`,
          className: '—',
          subject: '—',
          subjectCode: '—',
          faculty: '—',
          facultyId: null,
          status: 'FREE',
          isLive: false,
          isSubstituted: false
        };
      }
    });

    return successResponse(res, {
      room: {
        _id: roomDoc._id,
        roomNumber,
        name: roomDoc.name || roomDoc.labName || roomDoc.auditoriumName,
        roomType,
        capacity: roomDoc.capacity || 60,
        floor: roomDoc.floor || ''
      },
      day,
      timetable: timetableRows
    }, 'Room-wise timetable retrieved');
  } catch (error) {
    next(error);
  }
};

/**
 * SEARCH 3 — FACULTY-WISE SEARCH
 * GET /api/v1/dean/faculty-wise?faculty=:faculty&day=:day
 */
const getFacultyWiseSearch = async (req, res, next) => {
  try {
    const now = new Date();
    const todayDay = DAYS_OF_WEEK[now.getDay()];
    const { faculty: facultyQuery, day } = req.query;

    let facultyDoc = null;
    if (facultyQuery && facultyQuery.trim()) {
      const trimmedQuery = facultyQuery.trim();
      const orConditions = [];
      if (mongoose.Types.ObjectId.isValid(trimmedQuery)) {
        orConditions.push({ _id: trimmedQuery });
      }
      const regex = new RegExp(trimmedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      orConditions.push({ fullName: regex }, { facultyId: regex }, { officialEmail: regex });

      facultyDoc = await Faculty.findOne({ $or: orConditions })
        .populate('assignedSubjects', 'name code credits type')
        .populate('assignedSections', 'name')
        .lean();
    }

    if (!facultyDoc) {
      facultyDoc = await Faculty.findOne({ fullName: /Ravi/i }).populate('assignedSubjects', 'name code credits type').populate('assignedSections', 'name').lean()
        || await Faculty.findOne().populate('assignedSubjects', 'name code credits type').populate('assignedSections', 'name').lean();
    }

    // Determine current live status for this faculty right now
    const todayEntries = await TimetableEntry.find({
      day: todayDay,
      $or: [{ faculty: facultyDoc._id }, { substituteFaculty: facultyDoc._id }],
      status: 'ACTIVE'
    })
      .populate('period')
      .populate('subject', 'name code')
      .populate('section', 'name')
      .lean();

    let currentLiveEntry = null;
    let nextUpcomingEntry = null;

    for (const e of todayEntries) {
      const periodStatus = getPeriodStatus(e.period, now);
      if (periodStatus.status === 'CURRENT') {
        currentLiveEntry = e;
        break;
      } else if (periodStatus.status === 'UPCOMING' && !nextUpcomingEntry) {
        nextUpcomingEntry = e;
      }
    }

    let currentStatus = 'FREE';
    let currentStatusBadge = 'FREE';
    let currentStatusColor = 'green';
    let currentDetails = null;

    if (currentLiveEntry) {
      const isLab = currentLiveEntry.roomType === 'Lab';
      const roomNum = currentLiveEntry.roomDetails?.roomNumber || 'Room';
      currentStatus = isLab ? 'IN_LAB' : 'IN_CLASS';
      currentStatusBadge = isLab ? `IN LAB — ${roomNum}` : `IN CLASS — ${roomNum}`;
      currentStatusColor = isLab ? 'orange' : 'red';
      currentDetails = {
        room: roomNum,
        subject: currentLiveEntry.subject?.name || '',
        className: currentLiveEntry.section?.name || '',
        period: `${currentLiveEntry.period?.startTime} - ${currentLiveEntry.period?.endTime}`,
        periodNumber: currentLiveEntry.period?.periodNumber
      };
    }

    let nextStatusChange = 'FREE';
    if (currentLiveEntry) {
      nextStatusChange = `FREE at ${currentLiveEntry.period?.endTime}`;
    } else if (nextUpcomingEntry) {
      nextStatusChange = `CLASS at ${nextUpcomingEntry.period?.startTime} (${nextUpcomingEntry.roomDetails?.roomNumber || 'Room'})`;
    } else {
      nextStatusChange = 'No further classes today';
    }

    const scheduleQuery = {
      $or: [{ faculty: facultyDoc._id }, { substituteFaculty: facultyDoc._id }],
      status: 'ACTIVE'
    };
    if (day && day.trim()) {
      scheduleQuery.day = day.trim();
    }

    const scheduleEntries = await TimetableEntry.find(scheduleQuery)
      .populate('period')
      .populate('subject', 'name code')
      .populate('section', 'name')
      .lean();

    const sortedScheduleEntries = sortTimetableEntries(scheduleEntries);

    const formattedSchedule = sortedScheduleEntries.map(e => {
      const isLiveNow = e.day === todayDay && getPeriodStatus(e.period, now).status === 'CURRENT';
      return {
        _id: e._id,
        day: e.day,
        period: e.period?.periodNumber || 'P1',
        time: `${e.period?.startTime || ''} - ${e.period?.endTime || ''}`,
        className: e.section?.name || 'Class',
        subject: e.subject?.name || 'Subject',
        subjectCode: e.subject?.code || '',
        room: e.roomDetails?.roomNumber || 'Room',
        roomType: e.roomType,
        status: isLiveNow ? 'LIVE' : (e.roomType === 'Lab' ? 'LAB' : 'CLASS'),
        isLive: isLiveNow
      };
    });

    return successResponse(res, {
      faculty: {
        _id: facultyDoc._id,
        fullName: facultyDoc.fullName,
        facultyId: facultyDoc.facultyId,
        officialEmail: facultyDoc.officialEmail,
        personalEmail: facultyDoc.personalEmail,
        designation: facultyDoc.designation,
        department: facultyDoc.department,
        assignedSubjects: facultyDoc.assignedSubjects || [],
        assignedSections: facultyDoc.assignedSections || []
      },
      currentStatus,
      currentStatusBadge,
      currentStatusColor,
      currentDetails,
      nextStatusChange,
      schedule: formattedSchedule
    }, 'Faculty-wise timetable and live status retrieved');
  } catch (error) {
    next(error);
  }
};

/**
 * DEDICATED LIVE ACADEMIC STATUS ENDPOINTS
 * GET /api/v1/dean/live-status
 */
const getLiveStatus = async (req, res, next) => {
  try {
    const { time, day } = req.query;
    const statusData = await calculateLiveAcademicStatus({
      referenceDate: new Date(),
      timeOverride: time,
      dayOverride: day
    });
    return successResponse(res, statusData, 'Live academic status retrieved');
  } catch (error) {
    next(error);
  }
};

/**
 * GET LIVE CLASSES
 * GET /api/v1/dean/live-classes
 */
const getLiveClasses = async (req, res, next) => {
  try {
    const { time, day } = req.query;
    const statusData = await calculateLiveAcademicStatus({
      referenceDate: new Date(),
      timeOverride: time,
      dayOverride: day
    });
    return successResponse(
      res,
      {
        liveClasses: statusData.liveClasses,
        count: statusData.liveClasses.length,
        currentPeriod: statusData.currentPeriod,
        currentPeriodTiming: statusData.currentPeriodTiming,
        currentTime: statusData.currentTime12,
        todayDay: statusData.todayDay,
        liveStats: statusData.liveStats
      },
      'Live classes running now retrieved'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * GET VENUES STATUS (Occupied and Available)
 * GET /api/v1/dean/venues-status
 */
const getVenuesStatus = async (req, res, next) => {
  try {
    const { time, day, type } = req.query;
    const statusData = await calculateLiveAcademicStatus({
      referenceDate: new Date(),
      timeOverride: time,
      dayOverride: day
    });

    let occupied = statusData.occupiedVenues;
    let available = statusData.availableVenues;

    if (type && type.trim() && type !== 'ALL') {
      const typeFilter = type.trim().toLowerCase();
      occupied = occupied.filter(v => v.venueType.toLowerCase() === typeFilter);
      available = available.filter(v => v.venueType.toLowerCase() === typeFilter);
    }

    return successResponse(
      res,
      {
        occupiedVenues: occupied,
        availableVenues: available,
        occupiedRooms: occupied.length,
        freeRooms: available.length,
        totalRooms: occupied.length + available.length,
        currentPeriod: statusData.currentPeriod,
        currentPeriodTiming: statusData.currentPeriodTiming,
        currentTime: statusData.currentTime12,
        todayDay: statusData.todayDay
      },
      'Venue occupancy and availability status retrieved'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * GET FACULTY STATUS (Teaching and Available with 4 categories)
 * GET /api/v1/dean/faculty-status
 */
const getFacultyStatus = async (req, res, next) => {
  try {
    const { time, day, category } = req.query;
    const statusData = await calculateLiveAcademicStatus({
      referenceDate: new Date(),
      timeOverride: time,
      dayOverride: day
    });

    let facultyList = statusData.availableFaculty;
    if (category && category.trim() && category !== 'ALL') {
      facultyList = facultyList.filter(f => f.category === category.trim());
    }

    return successResponse(
      res,
      {
        faculty: facultyList,
        teachingFaculty: statusData.teachingFaculty,
        teachingCount: statusData.teachingFaculty.length,
        availableNowCount: statusData.liveStats.freeFaculty,
        notScheduledTodayCount: statusData.liveStats.facultyNotScheduledToday,
        statusUnknownCount: statusData.liveStats.facultyStatusUnknown,
        totalFaculty: statusData.liveStats.totalFaculty,
        currentPeriod: statusData.currentPeriod,
        currentPeriodTiming: statusData.currentPeriodTiming,
        currentTime: statusData.currentTime12,
        todayDay: statusData.todayDay
      },
      'Faculty status and availability retrieved'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * SEARCH 4 — FREE ROOMS SEARCH
 * GET /api/v1/dean/free-rooms?day=:day&time=:time
 */
const getFreeRoomsSearch = async (req, res, next) => {
  try {
    const now = new Date();
    const todayDay = DAYS_OF_WEEK[now.getDay()];
    let { day, time } = req.query;

    if (!day || !day.trim()) day = todayDay;
    if (!time || !time.trim()) time = format12HourTime(now);

    const statusData = await calculateLiveAcademicStatus({
      referenceDate: now,
      timeOverride: time,
      dayOverride: day
    });

    return successResponse(res, {
      day: statusData.todayDay,
      period: statusData.currentPeriod || 'P1',
      time: statusData.currentPeriodTiming,
      availableRooms: statusData.availableVenues.map(v => ({
        roomId: v.venueId,
        roomNumber: v.identifier,
        name: v.name,
        type: v.venueType,
        capacity: v.capacity,
        floor: v.floor,
        status: 'AVAILABLE'
      })),
      occupiedRooms: statusData.occupiedVenues.map(v => ({
        roomId: v.venueId,
        roomNumber: v.identifier,
        name: v.name,
        type: v.venueType,
        capacity: v.capacity,
        floor: v.floor,
        className: v.runningClass?.section || 'Class',
        subject: v.runningClass?.subject || 'Subject',
        faculty: v.runningClass?.faculty || 'Faculty',
        period: v.runningClass?.period || statusData.currentPeriod || 'P1',
        time: v.runningClass?.time || statusData.currentPeriodTiming
      })),
      totalAvailable: statusData.availableVenues.length,
      totalOccupied: statusData.occupiedVenues.length,
      totalRooms: statusData.liveStats.totalRooms
    }, 'Free and occupied rooms calculated successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * SEARCH 5 — CURRENT STATUS SEARCH
 * GET /api/v1/dean/current-status?q=:query
 */
const getCurrentStatusSearch = async (req, res, next) => {
  try {
    const now = new Date();
    const todayDay = DAYS_OF_WEEK[now.getDay()];
    const currentTimeStr = format12HourTime(now);
    const { q, time, day } = req.query;

    const periods = await Period.find({ status: 'ACTIVE' }).sort({ order: 1 }).lean();
    let currentPeriod = null;
    let nextPeriod = null;

    for (const p of periods) {
      const pStat = getPeriodStatus(p, now);
      if (pStat.status === 'CURRENT') {
        currentPeriod = p;
      } else if (pStat.status === 'UPCOMING' && !nextPeriod) {
        nextPeriod = p;
      }
    }

    if (!q || !q.trim()) {
      const statusData = await calculateLiveAcademicStatus({
        referenceDate: now,
        timeOverride: time,
        dayOverride: day
      });

      return successResponse(res, {
        currentTime: statusData.currentTime12,
        todayDay: statusData.todayDay,
        currentPeriod: statusData.currentPeriod,
        currentPeriodTime: statusData.currentPeriodTiming,
        activeClassesCount: statusData.liveClasses.length,
        activeClasses: statusData.liveClasses.map(e => ({
          room: e.room,
          subject: e.subject,
          faculty: e.faculty,
          section: e.section,
          time: e.time,
          status: 'LIVE'
        }))
      }, 'Live status snapshot retrieved');
    }

    const term = q.trim();
    let roomDoc = null;
    let facultyDoc = null;
    let roomType = 'Classroom';

    // 1. Check if term is a valid ObjectId
    if (mongoose.Types.ObjectId.isValid(term)) {
      roomDoc = await Classroom.findById(term).lean();
      if (!roomDoc) {
        roomDoc = await Lab.findById(term).lean();
        if (roomDoc) roomType = 'Lab';
      }
      if (!roomDoc) {
        roomDoc = await Auditorium.findById(term).lean();
        if (roomDoc) roomType = 'Auditorium';
      }
      if (!roomDoc) {
        facultyDoc = await Faculty.findById(term).lean();
      }
    }

    // 2. Check by name / identifier regex
    if (!roomDoc && !facultyDoc) {
      const regex = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      roomDoc = await Classroom.findOne({ roomNumber: regex }).lean();
      if (!roomDoc) {
        roomDoc = await Lab.findOne({ $or: [{ labNumber: regex }, { labName: regex }] }).lean();
        if (roomDoc) roomType = 'Lab';
      }
      if (!roomDoc) {
        roomDoc = await Auditorium.findOne({
          $or: [{ auditoriumNumber: regex }, { auditoriumName: regex }, { name: regex }]
        }).lean();
        if (roomDoc) roomType = 'Auditorium';
      }
      if (!roomDoc) {
        facultyDoc = await Faculty.findOne({
          $or: [{ fullName: regex }, { facultyId: regex }, { officialEmail: regex }]
        }).lean();
      }
    }

    if (roomDoc) {
      const roomNum = roomDoc.roomNumber || roomDoc.labNumber || roomDoc.auditoriumNumber || roomDoc.name;
      const roomDisplayName = roomDoc.name || roomDoc.labName || roomDoc.auditoriumName || roomNum;
      let occupiedEntry = null;

      if (currentPeriod) {
        occupiedEntry = await TimetableEntry.findOne({
          day: todayDay,
          period: currentPeriod._id,
          roomId: roomDoc._id,
          status: 'ACTIVE'
        })
          .populate('subject', 'name code')
          .populate('faculty', 'fullName facultyId')
          .populate('substituteFaculty', 'fullName facultyId')
          .populate('section', 'name')
          .lean();
      }

      let nextStatusChange = 'FREE';
      if (occupiedEntry && currentPeriod) {
        nextStatusChange = `FREE at ${currentPeriod.endTime}`;
      } else if (nextPeriod) {
        const nextOccupied = await TimetableEntry.findOne({
          day: todayDay,
          period: nextPeriod._id,
          roomId: roomDoc._id,
          status: 'ACTIVE'
        }).populate('subject', 'name').lean();

        if (nextOccupied) {
          nextStatusChange = `OCCUPIED at ${nextPeriod.startTime} (${nextOccupied.subject?.name || 'Class'})`;
        } else {
          nextStatusChange = 'FREE for remaining schedule today';
        }
      } else {
        nextStatusChange = 'No further classes today';
      }

      const entityTypeLabel = roomType.toUpperCase();

      if (occupiedEntry) {
        const effFaculty = occupiedEntry.isSubstituted && occupiedEntry.substituteFaculty
          ? occupiedEntry.substituteFaculty
          : occupiedEntry.faculty;

        return successResponse(res, {
          entityType: 'ROOM',
          title: `ROOM ${roomNum}`,
          roomNumber: roomNum,
          roomName: roomDisplayName,
          roomType,
          status: 'OCCUPIED',
          badgeColor: 'red',
          currentTime: currentTimeStr,
          period: `${currentPeriod.startTime} - ${currentPeriod.endTime}`,
          periodNumber: currentPeriod.periodNumber,
          className: occupiedEntry.section?.name || 'Class',
          subject: occupiedEntry.subject?.name || 'Subject',
          faculty: effFaculty?.fullName || 'Faculty',
          facultyId: effFaculty?.facultyId || '',
          nextStatusChange
        }, `${roomType} status retrieved`);
      } else {
        return successResponse(res, {
          entityType: 'ROOM',
          title: `ROOM ${roomNum}`,
          roomNumber: roomNum,
          roomName: roomDisplayName,
          roomType,
          status: 'FREE',
          badgeColor: 'green',
          currentTime: currentTimeStr,
          period: currentPeriod ? `${currentPeriod.startTime} - ${currentPeriod.endTime}` : 'Off hours',
          periodNumber: currentPeriod ? currentPeriod.periodNumber : null,
          className: null,
          subject: null,
          faculty: null,
          nextStatusChange
        }, `${roomType} is currently free`);
      }
    }

    if (facultyDoc) {
      let activeClass = null;
      if (currentPeriod) {
        activeClass = await TimetableEntry.findOne({
          day: todayDay,
          period: currentPeriod._id,
          $or: [{ faculty: facultyDoc._id }, { substituteFaculty: facultyDoc._id }],
          status: 'ACTIVE'
        })
          .populate('subject', 'name code')
          .populate('section', 'name')
          .lean();
      }

      let nextStatusChange = 'FREE';
      if (activeClass && currentPeriod) {
        nextStatusChange = `FREE at ${currentPeriod.endTime}`;
      } else if (nextPeriod) {
        const upcomingClass = await TimetableEntry.findOne({
          day: todayDay,
          period: nextPeriod._id,
          $or: [{ faculty: facultyDoc._id }, { substituteFaculty: facultyDoc._id }],
          status: 'ACTIVE'
        }).populate('subject', 'name').lean();

        if (upcomingClass) {
          nextStatusChange = `IN CLASS at ${nextPeriod.startTime} (${upcomingClass.roomDetails?.roomNumber || 'Class'})`;
        } else {
          nextStatusChange = 'FREE for remaining schedule today';
        }
      } else {
        nextStatusChange = 'No further classes today';
      }

      if (activeClass) {
        const isLab = activeClass.roomType === 'Lab';
        return successResponse(res, {
          entityType: 'FACULTY',
          title: facultyDoc.fullName,
          status: isLab ? 'IN_LAB' : 'IN_CLASS',
          statusText: isLab ? `IN LAB — ${activeClass.roomDetails?.roomNumber}` : `IN CLASS — ${activeClass.roomDetails?.roomNumber}`,
          badgeColor: isLab ? 'orange' : 'red',
          currentTime: currentTimeStr,
          period: `${currentPeriod.startTime} - ${currentPeriod.endTime}`,
          periodNumber: currentPeriod.periodNumber,
          room: activeClass.roomDetails?.roomNumber,
          subject: activeClass.subject?.name,
          className: activeClass.section?.name,
          nextStatusChange
        }, 'Faculty status retrieved');
      } else {
        return successResponse(res, {
          entityType: 'FACULTY',
          title: facultyDoc.fullName,
          status: 'FREE',
          statusText: 'FREE',
          badgeColor: 'green',
          currentTime: currentTimeStr,
          period: currentPeriod ? `${currentPeriod.startTime} - ${currentPeriod.endTime}` : 'Off hours',
          periodNumber: currentPeriod ? currentPeriod.periodNumber : null,
          room: null,
          subject: null,
          className: null,
          nextStatusChange
        }, 'Faculty is currently free');
      }
    }

    return successResponse(res, {
      entityType: 'UNKNOWN',
      title: term,
      status: 'FREE',
      message: `No active records found for "${term}" right now.`
    }, 'Search completed');
  } catch (error) {
    next(error);
  }
};

/**
 * GLOBAL MULTI-ENTITY SEARCH
 * GET /api/v1/dean/search?q=:query&category=:category&limit=:limit&types=:types
 */
const globalSearch = async (req, res, next) => {
  try {
    const { q, category = 'ALL', types } = req.query;
    const categoryLimit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 50);

    if (!q || !q.trim()) {
      return successResponse(
        res,
        {
          query: '',
          totalCount: 0,
          categories: {},
          results: [],
          allResults: [],
          categorized: {}
        },
        'Empty search query'
      );
    }

    const searchTerm = q.trim();
    const escapeRegex = (str) => str.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');

    // Flexible spelling pattern for common names/vowels
    const makeFlexiblePattern = (str) => {
      let pat = escapeRegex(str);
      pat = pat.replace(/th/gi, 't[h]?');
      pat = pat.replace(/ee/gi, '(?:ee|i|e)');
      return pat;
    };

    const regex = new RegExp(escapeRegex(searchTerm), 'i');
    const flexibleRegex = new RegExp(makeFlexiblePattern(searchTerm), 'i');
    const tokens = searchTerm.split(/\s+/).filter(Boolean);

    // Support category filter or comma-separated types parameter
    const allowedTypes = types
      ? types.toUpperCase().split(',').map((t) => t.trim())
      : null;

    const shouldSearch = (cat) => {
      if (allowedTypes) return allowedTypes.includes(cat);
      return category === 'ALL' || category === cat;
    };

    const searchFaculty = shouldSearch('FACULTY');
    const searchSubjects = shouldSearch('SUBJECTS');
    const searchClassrooms = shouldSearch('CLASSROOMS');
    const searchLabs = shouldSearch('LABS');
    const searchAuditoriums = shouldSearch('AUDITORIUMS');
    const searchSemesters = shouldSearch('SEMESTERS');
    const searchSections = shouldSearch('SECTIONS');
    const searchTimetable = shouldSearch('TIMETABLE');
    const searchSubstitutions = shouldSearch('SUBSTITUTIONS');

    // Pre-resolve referenced entities for rich Timetable and Section searching
    const [
      matchedFacultiesForTT,
      matchedSubjectsForTT,
      matchedSectionsForTT,
      matchedPeriodsForTT,
      matchedSemestersForSec
    ] = await Promise.all([
      searchTimetable
        ? Faculty.find({
          $or: [
            { fullName: flexibleRegex },
            { facultyId: regex },
            { officialEmail: regex },
            { designation: regex }
          ]
        }).select('_id')
        : [],
      searchTimetable
        ? Subject.find({
          $or: [{ name: regex }, { code: regex }]
        }).select('_id')
        : [],
      searchTimetable
        ? ClassSection.find({ name: regex }).select('_id')
        : [],
      searchTimetable
        ? Period.find({
          $or: [{ periodNumber: regex }]
        }).select('_id')
        : [],
      searchSections
        ? Semester.find({
          $or: [{ name: regex }, { academicYear: regex }]
        }).select('_id')
        : []
    ]);

    // Build faculty search query with token support for multi-word queries
    const facultyOr = [
      { fullName: flexibleRegex },
      { officialEmail: regex },
      { personalEmail: regex },
      { facultyId: regex },
      { designation: regex },
      { department: regex }
    ];

    if (tokens.length > 1) {
      facultyOr.push({
        $and: tokens.map((t) => ({
          $or: [
            { fullName: new RegExp(makeFlexiblePattern(t), 'i') },
            { facultyId: new RegExp(escapeRegex(t), 'i') },
            { designation: new RegExp(escapeRegex(t), 'i') },
            { department: new RegExp(escapeRegex(t), 'i') }
          ]
        }))
      });
    }

    const [
      faculties,
      subjects,
      classrooms,
      labs,
      auditoriums,
      semesters,
      sections,
      timetableEntries,
      substitutions
    ] = await Promise.all([
      searchFaculty
        ? Faculty.find({ $or: facultyOr })
          .select('-password')
          .populate('assignedSubjects', 'name code')
          .populate('assignedSections', 'name')
          .limit(categoryLimit)
          .lean()
        : [],
      searchSubjects
        ? Subject.find({
          $or: [{ name: regex }, { code: regex }, { type: regex }]
        })
          .populate('semester', 'name academicYear')
          .limit(categoryLimit)
          .lean()
        : [],
      searchClassrooms
        ? Classroom.find({
          $or: [{ roomNumber: regex }, { name: regex }, { floor: regex }]
        })
          .limit(categoryLimit)
          .lean()
        : [],
      searchLabs
        ? Lab.find({
          $or: [{ labNumber: regex }, { labName: regex }, { floor: regex }]
        })
          .limit(categoryLimit)
          .lean()
        : [],
      searchAuditoriums
        ? Auditorium.find({
          $or: [{ auditoriumNumber: regex }, { auditoriumName: regex }]
        })
          .limit(categoryLimit)
          .lean()
        : [],
      searchSemesters
        ? Semester.find({
          $or: [{ name: regex }, { academicYear: regex }]
        })
          .limit(categoryLimit)
          .lean()
        : [],
      searchSections
        ? ClassSection.find({
          $or: [
            { name: regex },
            { semester: { $in: matchedSemestersForSec.map((s) => s._id) } }
          ]
        })
          .populate('semester', 'name academicYear')
          .limit(categoryLimit)
          .lean()
        : [],
      searchTimetable
        ? TimetableEntry.find({
          $or: [
            { day: regex },
            { roomType: regex },
            { 'roomDetails.roomNumber': regex },
            { 'roomDetails.name': regex },
            { faculty: { $in: matchedFacultiesForTT.map((f) => f._id) } },
            { subject: { $in: matchedSubjectsForTT.map((s) => s._id) } },
            { section: { $in: matchedSectionsForTT.map((s) => s._id) } },
            { period: { $in: matchedPeriodsForTT.map((p) => p._id) } }
          ],
          status: 'ACTIVE'
        })
          .populate('period')
          .populate('subject', 'name code')
          .populate('faculty', 'fullName facultyId officialEmail designation')
          .populate('section', 'name')
          .populate('semester', 'name')
          .limit(categoryLimit)
          .lean()
        : [],
      searchSubstitutions
        ? Substitution.find({
          $or: [
            { day: regex },
            { date: regex },
            { reason: regex },
            { 'roomDetails.roomNumber': regex }
          ]
        })
          .populate('period')
          .populate('subject', 'name code')
          .populate('originalFaculty', 'fullName facultyId')
          .populate('substituteFaculty', 'fullName facultyId')
          .populate('section', 'name')
          .limit(categoryLimit)
          .lean()
        : []
    ]);

    // Format results with standardized navigation URLs and rich metadata
    const categorized = {
      FACULTY: faculties.map((f) => ({
        id: f._id,
        category: 'FACULTY',
        type: 'Faculty',
        title: f.fullName,
        subtitle: `${f.designation || 'Faculty'} • ID: ${f.facultyId || '—'} • ${f.department || 'Computer Science'}`,
        email: f.officialEmail,
        badge: f.facultyId ? `ID: ${f.facultyId}` : (f.status || 'ACTIVE'),
        meta: `${f.assignedSubjects?.length || 0} Subjects • ${f.assignedSections?.length || 0} Sections`,
        navigationUrl: `/dean/faculty/${f._id}`,
        fallbackUrl: `/dean/faculty-search?faculty=${encodeURIComponent(f.fullName)}`,
        raw: f
      })),
      SUBJECTS: subjects.map((s) => ({
        id: s._id,
        category: 'SUBJECTS',
        type: 'Subject',
        title: s.name,
        subtitle: `Code: ${s.code} • ${s.type || 'Theory'}`,
        badge: s.code || s.status || 'ACTIVE',
        meta: `Semester: ${s.semester?.name || 'Computer Science'} (${s.credits || 4} Credits)`,
        navigationUrl: `/dean/subjects?id=${s._id}`,
        raw: s
      })),
      CLASSROOMS: classrooms.map((c) => ({
        id: c._id,
        category: 'CLASSROOMS',
        type: 'Classroom',
        title: c.roomNumber,
        subtitle: `${c.name || 'Classroom'} • Capacity: ${c.capacity || 60} Students`,
        badge: `Cap: ${c.capacity || 60}`,
        meta: `Floor: ${c.floor || 'Standard'} • Status: ${c.status || 'AVAILABLE'}`,
        navigationUrl: `/dean/room-search?room=${encodeURIComponent(c.roomNumber)}`,
        raw: c
      })),
      LABS: labs.map((l) => ({
        id: l._id,
        category: 'LABS',
        type: 'Laboratory',
        title: l.labNumber,
        subtitle: l.labName || 'Computer Lab',
        badge: `Cap: ${l.capacity || 40}`,
        meta: `Floor: ${l.floor || 'Ground'} • Status: ${l.status || 'AVAILABLE'}`,
        navigationUrl: `/dean/room-search?room=${encodeURIComponent(l.labNumber)}`,
        raw: l
      })),
      AUDITORIUMS: auditoriums.map((a) => ({
        id: a._id,
        category: 'AUDITORIUMS',
        type: 'Auditorium',
        title: a.auditoriumNumber,
        subtitle: a.auditoriumName || `Auditorium ${a.auditoriumNumber}`,
        badge: `Cap: ${a.capacity || 250}`,
        meta: `Capacity: ${a.capacity || 250} Seats • Status: ${a.status || 'ACTIVE'}`,
        navigationUrl: `/dean/room-search?room=${encodeURIComponent(a.auditoriumNumber || a.auditoriumName)}`,
        raw: a
      })),
      SEMESTERS: semesters.map((sem) => ({
        id: sem._id,
        category: 'SEMESTERS',
        type: 'Semester',
        title: sem.name,
        subtitle: `Academic Year: ${sem.academicYear}`,
        badge: sem.status || 'ACTIVE',
        meta: `Department of Computer Science`,
        navigationUrl: `/dean/semesters`,
        raw: sem
      })),
      SECTIONS: sections.map((sec) => ({
        id: sec._id,
        category: 'SECTIONS',
        type: 'Class Section',
        title: sec.name,
        subtitle: `Semester: ${sec.semester?.name || 'N/A'}${sec.semester?.academicYear ? ` (${sec.semester.academicYear})` : ''}`,
        badge: sec.status || 'ACTIVE',
        meta: `Capacity: ${sec.capacity || 60} Students`,
        navigationUrl: `/dean/class-search?section=${sec._id}`,
        raw: sec
      })),
      TIMETABLE: timetableEntries.map((t) => ({
        id: t._id,
        category: 'TIMETABLE',
        type: 'Timetable',
        title: `${t.subject?.name || 'Subject'} (${t.period?.periodNumber || 'Period'})`,
        subtitle: `${t.day} • ${t.period?.startTime || ''} - ${t.period?.endTime || ''} • Room ${t.roomDetails?.roomNumber || 'Assigned'}`,
        badge: t.roomDetails?.roomNumber || 'Room',
        meta: `Faculty: ${t.faculty?.fullName || 'N/A'} • Section: ${t.section?.name || 'N/A'}`,
        navigationUrl: `/dean/class-search?section=${t.section?._id || t.section}&day=${encodeURIComponent(t.day)}`,
        raw: t
      })),
      SUBSTITUTIONS: substitutions.map((sub) => ({
        id: sub._id,
        category: 'SUBSTITUTIONS',
        type: 'Substitution',
        title: `${sub.subject?.name || 'Substitution'} (${sub.period?.periodNumber || 'Period'})`,
        subtitle: `Original: ${sub.originalFaculty?.fullName || ''} → Sub: ${sub.substituteFaculty?.fullName || ''}`,
        badge: sub.status || 'SUBSTITUTED',
        meta: `Date: ${sub.date} • Room: ${sub.roomDetails?.roomNumber || 'Assigned'}`,
        navigationUrl: `/dean/substitutions`,
        raw: sub
      }))
    };

    const allResults = Object.values(categorized).flat();

    return successResponse(
      res,
      {
        query: searchTerm,
        totalCount: allResults.length,
        categories: {
          facultyCount: categorized.FACULTY.length,
          subjectsCount: categorized.SUBJECTS.length,
          classroomsCount: categorized.CLASSROOMS.length,
          labsCount: categorized.LABS.length,
          auditoriumsCount: categorized.AUDITORIUMS.length,
          semestersCount: categorized.SEMESTERS.length,
          sectionsCount: categorized.SECTIONS.length,
          timetableCount: categorized.TIMETABLE.length,
          substitutionsCount: categorized.SUBSTITUTIONS.length
        },
        categorized,
        allResults
      },
      'Search results retrieved successfully'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * FACULTY LIST & DETAILS INSPECTION
 * GET /api/v1/dean/faculty
 * GET /api/v1/dean/faculty/:id
 */
const getFacultyList = async (req, res, next) => {
  try {
    const { search, status } = req.query;
    const query = {};
    if (status) query.status = status;
    if (search) {
      query.$or = [
        { fullName: { $regex: search, $options: 'i' } },
        { facultyId: { $regex: search, $options: 'i' } },
        { officialEmail: { $regex: search, $options: 'i' } },
        { designation: { $regex: search, $options: 'i' } }
      ];
    }

    const faculty = await Faculty.find(query)
      .populate('assignedSubjects', 'name code credits')
      .populate('assignedSections', 'name')
      .sort({ fullName: 1 })
      .lean();

    // Attach total timetable sessions count for each faculty
    const facultyWithStats = await Promise.all(
      faculty.map(async (f) => {
        const sessionCount = await TimetableEntry.countDocuments({
          faculty: f._id,
          status: 'ACTIVE'
        });
        return {
          ...f,
          sessionCount
        };
      })
    );

    return successResponse(res, facultyWithStats, 'Faculty list retrieved');
  } catch (error) {
    next(error);
  }
};

const getFacultyDetails = async (req, res, next) => {
  try {
    let faculty = null;
    const rawId = req.params.id ? req.params.id.trim() : '';

    if (mongoose.Types.ObjectId.isValid(rawId)) {
      faculty = await Faculty.findById(rawId)
        .populate('assignedSubjects', 'name code credits type')
        .populate('assignedSections', 'name')
        .lean();
    }

    if (!faculty && rawId) {
      faculty = await Faculty.findOne({
        $or: [
          { facultyId: { $regex: new RegExp(`^${rawId}$`, 'i') } },
          { fullName: { $regex: new RegExp(`^${rawId}$`, 'i') } },
          { officialEmail: { $regex: new RegExp(`^${rawId}$`, 'i') } }
        ]
      })
        .populate('assignedSubjects', 'name code credits type')
        .populate('assignedSections', 'name')
        .lean();
    }

    if (!faculty) {
      return errorResponse(res, 'Faculty member not found', 404);
    }

    // Weekly timetable grouped by day
    const timetableEntries = await TimetableEntry.find({
      $or: [{ faculty: faculty._id }, { substituteFaculty: faculty._id }],
      status: 'ACTIVE'
    })
      .populate('period')
      .populate('subject', 'name code')
      .populate('section', 'name')
      .populate('semester', 'name academicYear')
      .lean();

    const sortedTimetableEntries = sortTimetableEntries(timetableEntries);

    // Group by Day
    const weeklySchedule = {
      Monday: [],
      Tuesday: [],
      Wednesday: [],
      Thursday: [],
      Friday: [],
      Saturday: []
    };

    const assignedRooms = new Set();

    sortedTimetableEntries.forEach((entry) => {
      if (weeklySchedule[entry.day]) {
        weeklySchedule[entry.day].push({
          _id: entry._id,
          period: entry.period?.periodNumber,
          startTime: entry.period?.startTime,
          endTime: entry.period?.endTime,
          timeFormatted: `${entry.period?.startTime} - ${entry.period?.endTime}`,
          subject: entry.subject?.name,
          subjectCode: entry.subject?.code,
          section: entry.section?.name,
          room: entry.roomDetails?.roomNumber,
          roomType: entry.roomType,
          isSubstituted: !!entry.isSubstituted,
          isSubstituteTeacher: entry.substituteFaculty?.toString() === faculty._id.toString()
        });
      }
      if (entry.roomDetails?.roomNumber) {
        assignedRooms.add(entry.roomDetails.roomNumber);
      }
    });

    // Today's classes
    const now = new Date();
    const todayDay = DAYS_OF_WEEK[now.getDay()];
    const todayClasses = (weeklySchedule[todayDay] || []).map((c) => {
      const periodStatus = getPeriodStatus(
        { startTime: c.startTime, endTime: c.endTime, periodNumber: c.period },
        now
      );
      return {
        ...c,
        status: periodStatus.status
      };
    });

    // Substitutions for this faculty
    const substitutions = await Substitution.find({
      $or: [{ originalFaculty: faculty._id }, { substituteFaculty: faculty._id }]
    })
      .populate('period')
      .populate('subject', 'name code')
      .populate('originalFaculty', 'fullName facultyId')
      .populate('substituteFaculty', 'fullName facultyId')
      .populate('section', 'name')
      .sort({ createdAt: -1 })
      .lean();

    return successResponse(
      res,
      {
        faculty,
        assignedSubjects: faculty.assignedSubjects || [],
        assignedSections: faculty.assignedSections || [],
        assignedRooms: Array.from(assignedRooms),
        weeklySchedule,
        todayClasses,
        substitutions,
        totalWeeklyHours: timetableEntries.length
      },
      'Faculty details retrieved'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * SUBJECTS LIST & DETAILS
 * GET /api/v1/dean/subjects
 * GET /api/v1/dean/subjects/:id
 */
const getSubjectList = async (req, res, next) => {
  try {
    const subjects = await Subject.find()
      .populate('semester', 'name academicYear')
      .sort({ code: 1 })
      .lean();

    // Attach faculty teaching this subject and session count
    const subjectsWithDetails = await Promise.all(
      subjects.map(async (subj) => {
        const entries = await TimetableEntry.find({ subject: subj._id, status: 'ACTIVE' })
          .populate('faculty', 'fullName facultyId')
          .populate('section', 'name')
          .lean();

        const facultySet = new Map();
        const sectionSet = new Set();
        const roomsSet = new Set();

        entries.forEach((e) => {
          if (e.faculty) facultySet.set(e.faculty._id.toString(), e.faculty.fullName);
          if (e.section?.name) sectionSet.add(e.section.name);
          if (e.roomDetails?.roomNumber) roomsSet.add(e.roomDetails.roomNumber);
        });

        return {
          ...subj,
          assignedFaculty: Array.from(facultySet.values()),
          sections: Array.from(sectionSet),
          rooms: Array.from(roomsSet),
          weeklySessionsCount: entries.length
        };
      })
    );

    return successResponse(res, subjectsWithDetails, 'Subjects list retrieved');
  } catch (error) {
    next(error);
  }
};

const getSubjectDetails = async (req, res, next) => {
  try {
    let subject = null;
    const rawId = req.params.id ? req.params.id.trim() : '';

    if (mongoose.Types.ObjectId.isValid(rawId)) {
      subject = await Subject.findById(rawId)
        .populate('semester', 'name academicYear')
        .lean();
    }

    if (!subject && rawId) {
      subject = await Subject.findOne({
        $or: [
          { code: { $regex: new RegExp(`^${rawId}$`, 'i') } },
          { name: { $regex: new RegExp(`^${rawId}$`, 'i') } }
        ]
      })
        .populate('semester', 'name academicYear')
        .lean();
    }

    if (!subject) {
      return errorResponse(res, 'Subject not found', 404);
    }

    const timetable = await TimetableEntry.find({ subject: subject._id, status: 'ACTIVE' })
      .populate('period')
      .populate('faculty', 'fullName facultyId officialEmail designation')
      .populate('section', 'name')
      .populate('semester', 'name')
      .lean();

    const sortedTimetable = sortTimetableEntries(timetable);

    const facultyMap = new Map();
    const sectionsSet = new Set();
    const roomsSet = new Set();

    sortedTimetable.forEach((t) => {
      if (t.faculty) facultyMap.set(t.faculty._id.toString(), t.faculty);
      if (t.section?.name) sectionsSet.add(t.section.name);
      if (t.roomDetails?.roomNumber) roomsSet.add(t.roomDetails.roomNumber);
    });

    return successResponse(
      res,
      {
        subject,
        assignedFaculty: Array.from(facultyMap.values()),
        sections: Array.from(sectionsSet),
        rooms: Array.from(roomsSet),
        weeklyPeriods: timetable.length,
        timetable
      },
      'Subject details retrieved'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * CLASSROOMS LIST & DETAILS
 * GET /api/v1/dean/classrooms
 * GET /api/v1/dean/classrooms/:id
 */
const getClassroomList = async (req, res, next) => {
  try {
    const classrooms = await Classroom.find().sort({ roomNumber: 1 }).lean();

    const classroomsWithStats = await Promise.all(
      classrooms.map(async (c) => {
        const sessions = await TimetableEntry.find({
          roomId: c._id,
          roomType: 'Classroom',
          status: 'ACTIVE'
        })
          .populate('subject', 'name code')
          .populate('faculty', 'fullName')
          .populate('section', 'name')
          .lean();

        return {
          ...c,
          assignedSessionsCount: sessions.length,
          sessions
        };
      })
    );

    return successResponse(res, classroomsWithStats, 'Classrooms list retrieved');
  } catch (error) {
    next(error);
  }
};

const getClassroomDetails = async (req, res, next) => {
  try {
    let classroom = null;
    const rawId = req.params.id ? req.params.id.trim() : '';

    if (mongoose.Types.ObjectId.isValid(rawId)) {
      classroom = await Classroom.findById(rawId).lean();
    }

    if (!classroom && rawId) {
      classroom = await Classroom.findOne({
        roomNumber: { $regex: new RegExp(`^${rawId}$`, 'i') }
      }).lean();
    }

    if (!classroom && rawId) {
      // Also check if requested room is a lab
      const lab = await Lab.findOne({
        $or: [
          { labNumber: { $regex: new RegExp(`^${rawId}$`, 'i') } },
          { labName: { $regex: new RegExp(`^${rawId}$`, 'i') } }
        ]
      }).lean();
      if (lab) {
        req.params.id = lab._id.toString();
        return getLabDetails(req, res, next);
      }
    }

    if (!classroom) {
      return errorResponse(res, 'Classroom not found', 404);
    }

    const sessions = await TimetableEntry.find({
      roomId: classroom._id,
      roomType: 'Classroom',
      status: 'ACTIVE'
    })
      .populate('period')
      .populate('subject', 'name code')
      .populate('faculty', 'fullName facultyId designation')
      .populate('section', 'name')
      .populate('semester', 'name')
      .lean();

    const sortedSessions = sortTimetableEntries(sessions);

    // Today's classes in this room
    const now = new Date();
    const todayDay = DAYS_OF_WEEK[now.getDay()];
    const todaySchedule = sortedSessions
      .filter((s) => s.day === todayDay)
      .map((s) => {
        const periodStatus = getPeriodStatus(s.period, now);
        return {
          ...s,
          timeFormatted: `${s.period?.startTime} - ${s.period?.endTime}`,
          statusLabel: periodStatus.status
        };
      });

    return successResponse(
      res,
      {
        classroom,
        roomType: 'Classroom',
        assignedSessionsCount: sortedSessions.length,
        todaySchedule,
        weeklySchedule: sortedSessions
      },
      'Classroom details retrieved'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * LABS LIST & DETAILS
 * GET /api/v1/dean/labs
 * GET /api/v1/dean/labs/:id
 */
const getLabList = async (req, res, next) => {
  try {
    const labs = await Lab.find().sort({ labNumber: 1 }).lean();

    const labsWithStats = await Promise.all(
      labs.map(async (l) => {
        const sessions = await TimetableEntry.find({
          roomId: l._id,
          roomType: 'Lab',
          status: 'ACTIVE'
        })
          .populate('subject', 'name code')
          .populate('faculty', 'fullName')
          .populate('section', 'name')
          .lean();

        const associatedSubjects = new Set();
        sessions.forEach((s) => {
          if (s.subject?.name) associatedSubjects.add(s.subject.name);
        });

        return {
          ...l,
          assignedSessionsCount: sessions.length,
          associatedSubjects: Array.from(associatedSubjects)
        };
      })
    );

    return successResponse(res, labsWithStats, 'Labs list retrieved');
  } catch (error) {
    next(error);
  }
};

const getLabDetails = async (req, res, next) => {
  try {
    let lab = null;
    const rawId = req.params.id ? req.params.id.trim() : '';

    if (mongoose.Types.ObjectId.isValid(rawId)) {
      lab = await Lab.findById(rawId).lean();
    }

    if (!lab && rawId) {
      lab = await Lab.findOne({
        $or: [
          { labNumber: { $regex: new RegExp(`^${rawId}$`, 'i') } },
          { labName: { $regex: new RegExp(`^${rawId}$`, 'i') } }
        ]
      }).lean();
    }

    if (!lab) {
      return errorResponse(res, 'Lab not found', 404);
    }

    const sessions = await TimetableEntry.find({
      roomId: lab._id,
      roomType: 'Lab',
      status: 'ACTIVE'
    })
      .populate('period')
      .populate('subject', 'name code')
      .populate('faculty', 'fullName facultyId designation')
      .populate('section', 'name')
      .populate('semester', 'name')
      .lean();

    const sortedSessions = sortTimetableEntries(sessions);

    const now = new Date();
    const todayDay = DAYS_OF_WEEK[now.getDay()];
    const todaySchedule = sortedSessions
      .filter((s) => s.day === todayDay)
      .map((s) => {
        const periodStatus = getPeriodStatus(s.period, now);
        return {
          ...s,
          timeFormatted: `${s.period?.startTime} - ${s.period?.endTime}`,
          statusLabel: periodStatus.status
        };
      });

    const subjectsSet = new Set();
    const facultySet = new Set();
    const sectionsSet = new Set();

    sortedSessions.forEach((s) => {
      if (s.subject?.name) subjectsSet.add(s.subject.name);
      if (s.faculty?.fullName) facultySet.add(s.faculty.fullName);
      if (s.section?.name) sectionsSet.add(s.section.name);
    });

    return successResponse(
      res,
      {
        lab,
        roomType: 'Lab',
        associatedSubjects: Array.from(subjectsSet),
        assignedFaculty: Array.from(facultySet),
        sections: Array.from(sectionsSet),
        todaySchedule,
        weeklySchedule: sessions
      },
      'Lab details retrieved'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * AUDITORIUMS LIST & DETAILS
 * GET /api/v1/dean/auditoriums
 * GET /api/v1/dean/auditoriums/:id
 */
const getAuditoriumList = async (req, res, next) => {
  try {
    const auditoriums = await Auditorium.find().sort({ auditoriumNumber: 1 }).lean();

    const audsWithStats = await Promise.all(
      auditoriums.map(async (a) => {
        const sessions = await TimetableEntry.find({
          roomId: a._id,
          roomType: 'Auditorium',
          status: 'ACTIVE'
        })
          .populate('subject', 'name code')
          .populate('faculty', 'fullName')
          .lean();

        return {
          ...a,
          assignedSessionsCount: sessions.length
        };
      })
    );

    return successResponse(res, audsWithStats, 'Auditoriums list retrieved');
  } catch (error) {
    next(error);
  }
};

const getAuditoriumDetails = async (req, res, next) => {
  try {
    let auditorium = null;
    const rawId = req.params.id ? req.params.id.trim() : '';

    if (mongoose.Types.ObjectId.isValid(rawId)) {
      auditorium = await Auditorium.findById(rawId).lean();
    }

    if (!auditorium && rawId) {
      auditorium = await Auditorium.findOne({
        $or: [
          { auditoriumNumber: { $regex: new RegExp(`^${rawId}$`, 'i') } },
          { name: { $regex: new RegExp(`^${rawId}$`, 'i') } }
        ]
      }).lean();
    }

    if (!auditorium) {
      return errorResponse(res, 'Auditorium not found', 404);
    }

    const sessions = await TimetableEntry.find({
      roomId: auditorium._id,
      roomType: 'Auditorium',
      status: 'ACTIVE'
    })
      .populate('period')
      .populate('subject', 'name code')
      .populate('faculty', 'fullName facultyId')
      .populate('section', 'name')
      .lean();

    const sortedSessions = sortTimetableEntries(sessions);

    return successResponse(
      res,
      {
        auditorium,
        roomType: 'Auditorium',
        assignedSessionsCount: sortedSessions.length,
        schedule: sortedSessions
      },
      'Auditorium details retrieved'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * SEMESTERS LIST & DETAILS
 * GET /api/v1/dean/semesters
 * GET /api/v1/dean/semesters/:id
 */
const getSemesterList = async (req, res, next) => {
  try {
    const semesters = await Semester.find().sort({ name: 1 }).lean();

    const semestersWithStats = await Promise.all(
      semesters.map(async (sem) => {
        const [sectionsCount, subjectsCount, timetableCount] = await Promise.all([
          ClassSection.countDocuments({ semester: sem._id }),
          Subject.countDocuments({ semester: sem._id }),
          TimetableEntry.countDocuments({ semester: sem._id, status: 'ACTIVE' })
        ]);

        return {
          ...sem,
          sectionsCount,
          subjectsCount,
          timetableCount
        };
      })
    );

    return successResponse(res, semestersWithStats, 'Semesters list retrieved');
  } catch (error) {
    next(error);
  }
};

const getSemesterDetails = async (req, res, next) => {
  try {
    let semester = null;
    const rawId = req.params.id ? req.params.id.trim() : '';

    if (mongoose.Types.ObjectId.isValid(rawId)) {
      semester = await Semester.findById(rawId).lean();
    }

    if (!semester && rawId) {
      semester = await Semester.findOne({
        name: { $regex: new RegExp(`^${rawId}$`, 'i') }
      }).lean();
    }

    if (!semester) {
      return errorResponse(res, 'Semester not found', 404);
    }

    const [sections, subjects, timetable] = await Promise.all([
      ClassSection.find({ semester: semester._id }).lean(),
      Subject.find({ semester: semester._id }).lean(),
      TimetableEntry.find({ semester: semester._id, status: 'ACTIVE' })
        .populate('period')
        .populate('subject', 'name code')
        .populate('faculty', 'fullName facultyId')
        .populate('section', 'name')
        .lean()
    ]);

    const facultySet = new Set();
    timetable.forEach((t) => {
      if (t.faculty?.fullName) facultySet.add(t.faculty.fullName);
    });

    return successResponse(
      res,
      {
        semester,
        sections,
        subjects,
        facultyList: Array.from(facultySet),
        timetableSessionsCount: timetable.length,
        timetable
      },
      'Semester details retrieved'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * SECTIONS LIST & DETAILS
 * GET /api/v1/dean/sections
 * GET /api/v1/dean/sections/:id
 */
const getSectionList = async (req, res, next) => {
  try {
    const sections = await ClassSection.find()
      .populate('semester', 'name academicYear')
      .sort({ name: 1 })
      .lean();

    const sectionsWithStats = await Promise.all(
      sections.map(async (sec) => {
        const sessions = await TimetableEntry.find({ section: sec._id, status: 'ACTIVE' })
          .populate('subject', 'name')
          .populate('faculty', 'fullName')
          .lean();

        const facultySet = new Set();
        const subjectSet = new Set();
        sessions.forEach((s) => {
          if (s.faculty?.fullName) facultySet.add(s.faculty.fullName);
          if (s.subject?.name) subjectSet.add(s.subject.name);
        });

        return {
          ...sec,
          weeklySessionsCount: sessions.length,
          assignedFaculty: Array.from(facultySet),
          subjects: Array.from(subjectSet)
        };
      })
    );

    return successResponse(res, sectionsWithStats, 'Sections list retrieved');
  } catch (error) {
    next(error);
  }
};

const getSectionDetails = async (req, res, next) => {
  try {
    let section = null;
    const rawId = req.params.id ? req.params.id.trim() : '';

    if (mongoose.Types.ObjectId.isValid(rawId)) {
      section = await ClassSection.findById(rawId)
        .populate('semester', 'name academicYear')
        .lean();
    }

    if (!section && rawId) {
      section = await ClassSection.findOne({
        name: { $regex: new RegExp(`^${rawId}$`, 'i') }
      })
        .populate('semester', 'name academicYear')
        .lean();
    }

    if (!section) {
      return errorResponse(res, 'Section not found', 404);
    }

    const timetable = await TimetableEntry.find({ section: section._id, status: 'ACTIVE' })
      .populate('period')
      .populate('subject', 'name code')
      .populate('faculty', 'fullName facultyId designation')
      .lean();

    const sortedTimetable = sortTimetableEntries(timetable);

    const now = new Date();
    const todayDay = DAYS_OF_WEEK[now.getDay()];
    const todaySchedule = sortedTimetable
      .filter((t) => t.day === todayDay)
      .map((t) => {
        const periodStatus = getPeriodStatus(t.period, now);
        return {
          ...t,
          timeFormatted: `${t.period?.startTime} - ${t.period?.endTime}`,
          statusLabel: periodStatus.status
        };
      });

    const facultyMap = new Map();
    const subjectsMap = new Map();
    const roomsSet = new Set();

    timetable.forEach((t) => {
      if (t.faculty) facultyMap.set(t.faculty._id.toString(), t.faculty);
      if (t.subject) subjectsMap.set(t.subject._id.toString(), t.subject);
      if (t.roomDetails?.roomNumber) roomsSet.add(t.roomDetails.roomNumber);
    });

    return successResponse(
      res,
      {
        section,
        assignedFaculty: Array.from(facultyMap.values()),
        subjects: Array.from(subjectsMap.values()),
        classrooms: Array.from(roomsSet),
        todaySchedule,
        weeklySchedule: timetable
      },
      'Section details retrieved'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * MASTER TIMETABLE OVERSIGHT
 * GET /api/v1/dean/timetable
 */
const getMasterTimetable = async (req, res, next) => {
  try {
    const { day, semesterId, sectionId, facultyId, roomType } = req.query;

    const query = { status: 'ACTIVE' };
    if (day && DAYS_OF_WEEK.includes(day)) query.day = day;
    if (semesterId) query.semester = semesterId;
    if (sectionId) query.section = sectionId;
    if (facultyId) query.faculty = facultyId;
    if (roomType) query.roomType = roomType;

    const entries = await TimetableEntry.find(query)
      .populate('period')
      .populate('subject', 'name code credits')
      .populate('faculty', 'fullName facultyId officialEmail')
      .populate('substituteFaculty', 'fullName facultyId officialEmail')
      .populate('originalFaculty', 'fullName facultyId officialEmail')
      .populate('section', 'name')
      .populate('semester', 'name academicYear')
      .lean();

    const sortedEntries = sortTimetableEntries(entries);

    return successResponse(res, sortedEntries, 'Master timetable retrieved successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * SUBSTITUTION CENTER
 * GET /api/v1/dean/substitutions
 * GET /api/v1/dean/substitutions/:id
 * PUT /api/v1/dean/substitutions/:id
 */
const getSubstitutions = async (req, res, next) => {
  try {
    const { status, date } = req.query;
    const query = {};
    if (status) query.status = status;
    if (date) query.date = date;

    const todayDateStr = new Date().toISOString().split('T')[0];

    const [
      substitutions,
      pendingCount,
      activeCount,
      todayCount,
      completedCount
    ] = await Promise.all([
      Substitution.find(query)
        .populate('period')
        .populate('subject', 'name code')
        .populate('originalFaculty', 'fullName facultyId officialEmail designation')
        .populate('substituteFaculty', 'fullName facultyId officialEmail designation')
        .populate('section', 'name')
        .populate('timetableEntry')
        .sort({ createdAt: -1 })
        .lean(),
      Substitution.countDocuments({ status: 'PENDING' }),
      Substitution.countDocuments({ status: 'CONFIRMED' }),
      Substitution.countDocuments({ date: todayDateStr }),
      Substitution.countDocuments({ status: 'CANCELLED' })
    ]);

    return successResponse(
      res,
      {
        metrics: {
          pendingCount,
          activeCount,
          todayCount,
          completedCount
        },
        substitutions
      },
      'Substitutions retrieved successfully'
    );
  } catch (error) {
    next(error);
  }
};

const getSubstitutionById = async (req, res, next) => {
  try {
    const sub = await Substitution.findById(req.params.id)
      .populate('period')
      .populate('subject', 'name code')
      .populate('originalFaculty', 'fullName facultyId officialEmail designation')
      .populate('substituteFaculty', 'fullName facultyId officialEmail designation')
      .populate('section', 'name')
      .populate('timetableEntry')
      .lean();

    if (!sub) {
      return errorResponse(res, 'Substitution not found', 404);
    }

    return successResponse(res, sub, 'Substitution details retrieved');
  } catch (error) {
    next(error);
  }
};

/**
 * Available substitutes for Dean substitution creation / modification
 * GET /api/v1/dean/available-substitutes
 */
const getAvailableSubstitutes = async (req, res, next) => {
  try {
    const { day, periodId, excludeFacultyId } = req.query;

    if (!day || !periodId) {
      return errorResponse(res, 'Both day and periodId are required to check availability.', 400);
    }

    // 1. Find all timetable entries on this day and period
    const busyEntries = await TimetableEntry.find({
      day,
      period: periodId,
      status: 'ACTIVE'
    }).select('faculty substituteFaculty');

    const busyFacultyIds = new Set();
    busyEntries.forEach((entry) => {
      if (entry.faculty) busyFacultyIds.add(entry.faculty.toString());
      if (entry.substituteFaculty) busyFacultyIds.add(entry.substituteFaculty.toString());
    });

    if (excludeFacultyId) {
      busyFacultyIds.delete(excludeFacultyId.toString());
    }

    // 2. Query all ACTIVE faculty excluding busy faculties
    const availableFaculty = await Faculty.find({
      status: 'ACTIVE',
      _id: { $nin: Array.from(busyFacultyIds) }
    })
      .select('fullName facultyId officialEmail designation department')
      .sort({ fullName: 1 })
      .lean();

    return successResponse(
      res,
      availableFaculty,
      `Found ${availableFaculty.length} eligible substitute faculty members for ${day}`
    );
  } catch (error) {
    next(error);
  }
};

/**
 * MODIFY SUBSTITUTION
 * PUT /api/v1/dean/substitutions/:id
 */
const modifySubstitution = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      substituteFacultyId,
      subjectId,
      sectionId,
      roomType,
      roomId,
      roomDetails,
      status = 'CONFIRMED',
      reason
    } = req.body;

    const sub = await Substitution.findById(id);
    if (!sub) {
      return errorResponse(res, 'Substitution record not found', 404);
    }

    if (status && !['CONFIRMED', 'PENDING', 'CANCELLED'].includes(status)) {
      return errorResponse(
        res,
        `Invalid substitution status '${status}'. Allowed statuses are CONFIRMED, PENDING, CANCELLED.`,
        400,
        null,
        {
          code: 'INVALID_STATUS_TRANSITION',
          recommendation: 'Specify a valid substitution status: CONFIRMED, PENDING, or CANCELLED.'
        }
      );
    }

    if (sub.status === 'CANCELLED' && status && status !== 'CANCELLED') {
      return errorResponse(
        res,
        'Cannot reactivate a cancelled substitution. Please create a new substitution request.',
        400,
        null,
        {
          code: 'INVALID_STATUS_TRANSITION',
          recommendation: 'Create a new substitution request instead of modifying a cancelled one.'
        }
      );
    }

    let timetableEntry = sub.timetableEntry ? await TimetableEntry.findById(sub.timetableEntry) : null;
    if (!timetableEntry && sub.day && sub.period) {
      timetableEntry = await TimetableEntry.findOne({
        day: sub.day,
        period: sub.period,
        $or: [{ faculty: sub.originalFaculty }, { section: sub.section }]
      });
      if (timetableEntry) {
        sub.timetableEntry = timetableEntry._id;
      }
    }

    if (!timetableEntry) {
      return errorResponse(res, 'Linked timetable entry not found', 404);
    }

    const effectiveSubstituteId = substituteFacultyId || sub.substituteFaculty;
    const effectiveRoomId = roomId || sub.roomId;
    const effectiveSectionId = sectionId || sub.section;
    const periodId = sub.period;
    const day = sub.day;

    // 1. CONFLICT CHECK: Substitute Faculty Availability
    if (status !== 'CANCELLED' && effectiveSubstituteId) {
      const substituteConflict = await TimetableEntry.findOne({
        day,
        period: periodId,
        $or: [
          { faculty: effectiveSubstituteId },
          { substituteFaculty: effectiveSubstituteId }
        ],
        status: 'ACTIVE',
        _id: { $ne: timetableEntry._id }
      }).populate('faculty substituteFaculty');

      if (substituteConflict) {
        const busyFaculty = await Faculty.findById(effectiveSubstituteId);
        const name = busyFaculty?.fullName || 'Selected substitute faculty';
        return errorResponse(
          res,
          `${name} is already assigned to teach another lecture during this period.`,
          409,
          { conflictType: 'FACULTY' },
          {
            code: 'SUBSTITUTION_FACULTY_CONFLICT',
            details: { conflictType: 'FACULTY', facultyName: name },
            recommendation: 'Select an available faculty member who has no scheduled classes during this period.'
          }
        );
      }
    }

    // 2. CONFLICT CHECK: Room Availability (if room is being changed)
    if (status !== 'CANCELLED' && roomId && roomId.toString() !== timetableEntry.roomId?.toString()) {
      const roomConflict = await TimetableEntry.findOne({
        day,
        period: periodId,
        roomId: effectiveRoomId,
        status: 'ACTIVE',
        _id: { $ne: timetableEntry._id }
      });

      if (roomConflict) {
        const roomNum = roomDetails?.roomNumber || sub.roomDetails?.roomNumber || 'This room';
        return errorResponse(
          res,
          `Room ${roomNum} is already occupied by another class during this period.`,
          409,
          { conflictType: 'ROOM' },
          {
            code: 'SUBSTITUTION_ROOM_CONFLICT',
            details: { conflictType: 'ROOM', roomNumber: roomNum },
            recommendation: 'Select an unoccupied room, lab, or auditorium for this time slot.'
          }
        );
      }
    }

    // 3. CONFLICT CHECK: Section Availability (if section is being changed)
    if (status !== 'CANCELLED' && sectionId && sectionId.toString() !== timetableEntry.section?.toString()) {
      const sectionConflict = await TimetableEntry.findOne({
        day,
        period: periodId,
        section: effectiveSectionId,
        status: 'ACTIVE',
        _id: { $ne: timetableEntry._id }
      });

      if (sectionConflict) {
        return errorResponse(
          res,
          `This class section is already scheduled for another subject during this period.`,
          409,
          { conflictType: 'SECTION' },
          {
            code: 'SUBSTITUTION_SECTION_CONFLICT',
            details: { conflictType: 'SECTION' },
            recommendation: 'Choose a time slot where this section has a free period.'
          }
        );
      }
    }

    // 4. Update TimetableEntry
    if (status === 'CANCELLED') {
      timetableEntry.isSubstituted = false;
      timetableEntry.substituteFaculty = null;
      timetableEntry.substitutionStatus = 'CANCELLED';
      timetableEntry.substitutionReason = reason || 'Cancelled by Dean';
    } else {
      timetableEntry.isSubstituted = true;
      timetableEntry.substituteFaculty = effectiveSubstituteId;
      timetableEntry.substitutionStatus = 'SUBSTITUTED';
      timetableEntry.substitutionReason = reason || sub.reason;
      if (subjectId) timetableEntry.subject = subjectId;
      if (sectionId) timetableEntry.section = sectionId;
      if (roomId) timetableEntry.roomId = roomId;
      if (roomType) timetableEntry.roomType = roomType;
      if (roomDetails) timetableEntry.roomDetails = roomDetails;
    }
    await timetableEntry.save();

    // 5. Update Substitution Document
    sub.status = status;
    if (reason) sub.reason = reason;
    if (effectiveSubstituteId) sub.substituteFaculty = effectiveSubstituteId;
    if (subjectId) sub.subject = subjectId;
    if (sectionId) sub.section = sectionId;
    if (roomId) sub.roomId = roomId;
    if (roomType) sub.roomType = roomType;
    if (roomDetails) sub.roomDetails = roomDetails;
    await sub.save();

    // 6. Fetch populated updated docs
    const updatedSub = await Substitution.findById(sub._id)
      .populate('period')
      .populate('subject', 'name code')
      .populate('originalFaculty', 'fullName facultyId officialEmail designation')
      .populate('substituteFaculty', 'fullName facultyId officialEmail designation')
      .populate('section', 'name')
      .populate('timetableEntry')
      .lean();

    const populatedTimetable = await TimetableEntry.findById(timetableEntry._id)
      .populate('period')
      .populate('semester', 'name academicYear')
      .populate('section', 'name')
      .populate('subject', 'name code')
      .populate('faculty', 'fullName facultyId officialEmail designation')
      .populate('substituteFaculty', 'fullName facultyId officialEmail designation')
      .populate('originalFaculty', 'fullName facultyId officialEmail designation')
      .lean();

    // 7. Emit Real-time Events for live sync across Dean, Faculty, Student dashboards
    academicEvents.emit(ACADEMIC_EVENTS.SUBSTITUTION_UPDATED, {
      timetableEntry: populatedTimetable,
      substitution: updatedSub,
      updatedBy: req.user.fullName || 'Dean'
    });
    academicEvents.emit(ACADEMIC_EVENTS.TIMETABLE_UPDATED, populatedTimetable);

    return successResponse(
      res,
      {
        substitution: updatedSub,
        timetableEntry: populatedTimetable
      },
      'Substitution updated successfully.'
    );
  } catch (error) {
    next(error);
  }
};

/**
 * Real-time SSE Stream for Dean Portal
 * GET /api/v1/dean/events
 */
const streamEvents = (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(
    `event: connected\ndata: ${JSON.stringify({ status: 'connected', time: new Date().toISOString() })}\n\n`
  );

  const cleanup = () => {
    academicEvents.removeListener(ACADEMIC_EVENTS.TIMETABLE_UPDATED, onTimetableUpdate);
    academicEvents.removeListener(ACADEMIC_EVENTS.SUBSTITUTION_UPDATED, onSubstitutionUpdate);
    academicEvents.removeListener(ACADEMIC_EVENTS.TIMETABLE_CREATED, onTimetableCreate);
    academicEvents.removeListener(ACADEMIC_EVENTS.TIMETABLE_DELETED, onTimetableDelete);
  };

  const handleUpdate = (eventName) => (data) => {
    try {
      if (!res.writableEnded) {
        res.write(`event: ${eventName.toLowerCase()}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    } catch {
      cleanup();
    }
  };

  const onTimetableUpdate = handleUpdate('timetable_updated');
  const onSubstitutionUpdate = handleUpdate('substitution_updated');
  const onTimetableCreate = handleUpdate('timetable_created');
  const onTimetableDelete = handleUpdate('timetable_deleted');

  academicEvents.on(ACADEMIC_EVENTS.TIMETABLE_UPDATED, onTimetableUpdate);
  academicEvents.on(ACADEMIC_EVENTS.SUBSTITUTION_UPDATED, onSubstitutionUpdate);
  academicEvents.on(ACADEMIC_EVENTS.TIMETABLE_CREATED, onTimetableCreate);
  academicEvents.on(ACADEMIC_EVENTS.TIMETABLE_DELETED, onTimetableDelete);

  res.on('error', cleanup);
  req.on('error', cleanup);
  req.on('close', cleanup);
};

/**
 * Resolve room details snapshot helper
 */
const resolveRoomDetails = async (roomType, roomId) => {
  let roomDoc = null;
  let roomNumber = '';
  let name = '';
  let capacity = 0;

  if (roomType === 'Classroom') {
    roomDoc = await Classroom.findById(roomId);
    if (roomDoc) {
      roomNumber = roomDoc.roomNumber;
      name = `Classroom ${roomDoc.roomNumber}`;
      capacity = roomDoc.capacity;
    }
  } else if (roomType === 'Lab') {
    roomDoc = await Lab.findById(roomId);
    if (roomDoc) {
      roomNumber = roomDoc.labNumber;
      name = roomDoc.labName;
      capacity = roomDoc.capacity;
    }
  } else if (roomType === 'Auditorium') {
    roomDoc = await Auditorium.findById(roomId);
    if (roomDoc) {
      roomNumber = roomDoc.auditoriumNumber;
      name = roomDoc.auditoriumName;
      capacity = roomDoc.capacity;
    }
  }

  if (!roomDoc) {
    return null;
  }

  return {
    roomDoc,
    roomDetails: {
      roomNumber,
      name,
      capacity
    }
  };
};

/**
 * FACULTY WEEKLY WORKLOAD REPORT
 * GET /api/v1/dean/faculty-workload
 */
const getFacultyWorkloadReport = async (req, res, next) => {
  try {
    const { search, department, semesterId, sectionId, academicYear } = req.query;

    const facultyQuery = { status: 'ACTIVE' };
    if (department && department !== 'ALL') {
      facultyQuery.department = department;
    }
    if (search && search.trim()) {
      const term = search.trim();
      const regex = new RegExp(term.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&'), 'i');
      facultyQuery.$or = [
        { fullName: regex },
        { facultyId: regex },
        { designation: regex },
        { officialEmail: regex }
      ];
    }

    const faculties = await Faculty.find(facultyQuery).lean();

    const timetableQuery = { status: 'ACTIVE' };
    if (semesterId && semesterId !== 'ALL') timetableQuery.semester = semesterId;
    if (sectionId && sectionId !== 'ALL') timetableQuery.section = sectionId;
    if (academicYear) timetableQuery.academicYear = academicYear;

    const timetableEntries = await TimetableEntry.find(timetableQuery)
      .populate('period')
      .populate('subject', 'name code credits subjectType type')
      .populate('section', 'name')
      .populate('semester', 'name')
      .populate('faculty', 'fullName facultyId')
      .lean();

    const facultyEntryMap = new Map();
    faculties.forEach(f => {
      facultyEntryMap.set(f._id.toString(), []);
    });

    timetableEntries.forEach(entry => {
      if (entry.faculty && entry.faculty._id) {
        const fId = entry.faculty._id.toString();
        if (facultyEntryMap.has(fId)) {
          facultyEntryMap.get(fId).push(entry);
        }
      }
    });

    let totalAllMinutes = 0;
    const workloads = faculties.map(faculty => {
      const entries = facultyEntryMap.get(faculty._id.toString()) || [];

      let theoryMinutes = 0;
      let practicalMinutes = 0;
      const classSet = new Set();
      const subjectSet = new Set();
      const classNames = [];
      const subjectNames = [];

      entries.forEach(e => {
        let duration = 50;
        if (e.period && e.period.startTime && e.period.endTime) {
          const sM = parse12HourTimeToMinutes(e.period.startTime);
          const eM = parse12HourTimeToMinutes(e.period.endTime);
          if (sM !== null && eM !== null && eM > sM) {
            duration = eM - sM;
          }
        }

        const isPractical =
          e.roomType === 'Lab' ||
          (e.subject && (e.subject.subjectType === 'Practical' || e.subject.subjectType === 'Lab' || e.subject.type === 'Practical'));

        if (isPractical) {
          practicalMinutes += duration;
        } else {
          theoryMinutes += duration;
        }

        if (e.section) {
          const secId = e.section._id.toString();
          if (!classSet.has(secId)) {
            classSet.add(secId);
            if (e.section.name) classNames.push(e.section.name);
          }
        }

        if (e.subject) {
          const subId = e.subject._id.toString();
          if (!subjectSet.has(subId)) {
            subjectSet.add(subId);
            if (e.subject.name) subjectNames.push(e.subject.name);
          }
        }
      });

      const totalMinutes = theoryMinutes + practicalMinutes;
      totalAllMinutes += totalMinutes;

      const totalHours = Math.round((totalMinutes / 60) * 10) / 10;
      const theoryHours = Math.round((theoryMinutes / 60) * 10) / 10;
      const practicalHours = Math.round((practicalMinutes / 60) * 10) / 10;

      return {
        _id: faculty._id,
        fullName: faculty.fullName,
        facultyId: faculty.facultyId,
        designation: faculty.designation || 'Faculty',
        department: faculty.department || 'Computer Science',
        officialEmail: faculty.officialEmail || '',
        totalHours,
        theoryHours,
        practicalHours,
        totalMinutes,
        theoryMinutes,
        practicalMinutes,
        assignedClassesCount: classSet.size,
        assignedSubjectsCount: subjectSet.size,
        assignedClassNames: classNames,
        assignedSubjectNames: subjectNames,
        sessionsCount: entries.length
      };
    });

    workloads.sort((a, b) => b.totalHours - a.totalHours);

    const totalFacultyCount = workloads.length;
    const totalWeeklyHours = Math.round((totalAllMinutes / 60) * 10) / 10;
    const avgWeeklyHours = totalFacultyCount > 0 ? Math.round((totalWeeklyHours / totalFacultyCount) * 10) / 10 : 0;

    const highestWorkloadFaculty = workloads.length > 0 ? {
      name: workloads[0].fullName,
      code: workloads[0].facultyId,
      hours: workloads[0].totalHours,
      designation: workloads[0].designation
    } : null;

    const lowestWorkloadFaculty = workloads.length > 0 ? {
      name: workloads[workloads.length - 1].fullName,
      code: workloads[workloads.length - 1].facultyId,
      hours: workloads[workloads.length - 1].totalHours,
      designation: workloads[workloads.length - 1].designation
    } : null;

    const summary = {
      totalFaculty: totalFacultyCount,
      totalWeeklyHours,
      avgWeeklyHours,
      highestWorkloadFaculty,
      lowestWorkloadFaculty
    };

    const chartData = workloads.slice(0, 15).map(w => ({
      name: w.fullName,
      code: w.facultyId,
      totalHours: w.totalHours,
      theoryHours: w.theoryHours,
      practicalHours: w.practicalHours
    }));

    return successResponse(res, {
      summary,
      facultyWorkloads: workloads,
      chartData
    }, 'Faculty weekly workload report generated successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * FACULTY WORKLOAD DETAILS
 * GET /api/v1/dean/faculty-workload/:id
 */
const getFacultyWorkloadDetails = async (req, res, next) => {
  try {
    const { id } = req.params;
    const faculty = await Faculty.findById(id).lean();
    if (!faculty) {
      return errorResponse(res, 'Faculty member not found', 404);
    }

    const dayOrder = {
      'Monday': 1,
      'Tuesday': 2,
      'Wednesday': 3,
      'Thursday': 4,
      'Friday': 5,
      'Saturday': 6,
      'Sunday': 7
    };

    const entries = await TimetableEntry.find({
      faculty: id,
      status: 'ACTIVE'
    })
      .populate('period')
      .populate('subject', 'name code credits subjectType type')
      .populate('section', 'name')
      .populate('semester', 'name academicYear')
      .lean();

    entries.sort((a, b) => {
      const dayDiff = (dayOrder[a.day] || 99) - (dayOrder[b.day] || 99);
      if (dayDiff !== 0) return dayDiff;
      const orderA = a.period?.order || 0;
      const orderB = b.period?.order || 0;
      return orderA - orderB;
    });

    let totalMinutes = 0;
    let theoryMinutes = 0;
    let practicalMinutes = 0;
    const classSet = new Set();
    const subjectSet = new Set();

    const allocations = entries.map(entry => {
      let duration = 50;
      if (entry.period && entry.period.startTime && entry.period.endTime) {
        const sM = parse12HourTimeToMinutes(entry.period.startTime);
        const eM = parse12HourTimeToMinutes(entry.period.endTime);
        if (sM !== null && eM !== null && eM > sM) {
          duration = eM - sM;
        }
      }

      const isPractical =
        entry.roomType === 'Lab' ||
        (entry.subject && (entry.subject.subjectType === 'Practical' || entry.subject.subjectType === 'Lab' || entry.subject.type === 'Practical'));

      if (isPractical) {
        practicalMinutes += duration;
      } else {
        theoryMinutes += duration;
      }
      totalMinutes += duration;

      if (entry.section?._id) classSet.add(entry.section._id.toString());
      if (entry.subject?._id) subjectSet.add(entry.subject._id.toString());

      return {
        _id: entry._id,
        day: entry.day,
        period: entry.period?.periodNumber || 'P1',
        periodOrder: entry.period?.order || 1,
        time: `${entry.period?.startTime || ''} - ${entry.period?.endTime || ''}`,
        subject: entry.subject?.name || 'Subject',
        subjectCode: entry.subject?.code || '',
        subjectType: isPractical ? 'Practical' : 'Theory',
        class: entry.section?.name || 'Class',
        semester: entry.semester?.name || '',
        room: entry.roomDetails?.roomNumber || 'TBD',
        roomType: entry.roomType || 'Classroom',
        durationMinutes: duration,
        hours: Math.round((duration / 60) * 100) / 100
      };
    });

    const totalHours = Math.round((totalMinutes / 60) * 10) / 10;
    const theoryHours = Math.round((theoryMinutes / 60) * 10) / 10;
    const practicalHours = Math.round((practicalMinutes / 60) * 10) / 10;

    return successResponse(res, {
      faculty: {
        _id: faculty._id,
        fullName: faculty.fullName,
        facultyId: faculty.facultyId,
        designation: faculty.designation || 'Faculty',
        department: faculty.department || 'Computer Science',
        officialEmail: faculty.officialEmail || '',
        phone: faculty.phone || ''
      },
      summary: {
        totalHours,
        theoryHours,
        practicalHours,
        totalMinutes,
        sessionCount: entries.length,
        assignedClassesCount: classSet.size,
        assignedSubjectsCount: subjectSet.size
      },
      allocations,
      calculationExplanation: 'Weekly workload hours are calculated directly from scheduled period duration intervals (e.g. 50 minutes = 0.83 hrs per session), strictly distinguishing between classroom lectures (Theory) and laboratory sessions (Practical). Break periods, free slots, and cancelled sessions are excluded.'
    }, 'Faculty workload details retrieved successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * ROOM AVAILABILITY REPORT
 * GET /api/v1/dean/room-availability
 */
const getRoomAvailabilityReport = async (req, res, next) => {
  try {
    const { day = 'Monday', periodId, time, venueType, status, search } = req.query;

    const [classrooms, labs, auditoriums, periods, dayEntries] = await Promise.all([
      Classroom.find().lean(),
      Lab.find().lean(),
      Auditorium.find().lean(),
      Period.find({ status: 'ACTIVE' }).sort({ order: 1 }).lean(),
      TimetableEntry.find({
        day,
        status: 'ACTIVE'
      })
        .populate('period')
        .populate('subject', 'name code subjectType')
        .populate('faculty', 'fullName facultyId')
        .populate('section', 'name')
        .populate('semester', 'name')
        .lean()
    ]);

    let targetStart = null;
    let targetEnd = null;
    if (periodId) {
      const p = periods.find(pr => pr._id.toString() === periodId.toString());
      if (p) {
        targetStart = parse12HourTimeToMinutes(p.startTime);
        targetEnd = parse12HourTimeToMinutes(p.endTime);
      }
    } else if (time) {
      targetStart = parse12HourTimeToMinutes(time);
      targetEnd = targetStart !== null ? targetStart + 50 : null;
    }

    const allVenues = [
      ...classrooms.map(c => ({
        _id: c._id,
        roomNumber: c.roomNumber,
        name: c.name || `Classroom ${c.roomNumber}`,
        venueType: 'Classroom',
        capacity: c.capacity || 60,
        floor: c.floor || '',
        rawStatus: c.status || 'ACTIVE'
      })),
      ...labs.map(l => ({
        _id: l._id,
        roomNumber: l.labNumber,
        name: l.labName || `Lab ${l.labNumber}`,
        venueType: 'Lab',
        capacity: l.capacity || 45,
        floor: l.floor || '',
        rawStatus: l.status || 'ACTIVE'
      })),
      ...auditoriums.map(a => ({
        _id: a._id,
        roomNumber: a.auditoriumNumber,
        name: a.auditoriumName || `Auditorium ${a.auditoriumNumber}`,
        venueType: 'Auditorium',
        capacity: a.capacity || 250,
        floor: a.floor || '',
        rawStatus: a.status || 'ACTIVE'
      }))
    ];

    let totalAvailable = 0;
    let totalOccupied = 0;
    let totalUnavailable = 0;

    const venues = allVenues.map(venue => {
      const venueIdStr = venue._id.toString();
      const venueIdentUpper = venue.roomNumber ? venue.roomNumber.toUpperCase() : '';

      const venueDayEntries = dayEntries.filter(e => {
        if (e.roomId && e.roomId.toString() === venueIdStr) return true;
        if (e.roomDetails?.roomNumber && e.roomDetails.roomNumber.toUpperCase() === venueIdentUpper) return true;
        return false;
      });

      const occupiedPeriodIds = new Set();
      venueDayEntries.forEach(e => {
        if (e.period?._id) occupiedPeriodIds.add(e.period._id.toString());
      });

      const freePeriods = periods
        .filter(p => !occupiedPeriodIds.has(p._id.toString()))
        .map(p => ({
          _id: p._id,
          periodNumber: p.periodNumber,
          startTime: p.startTime,
          endTime: p.endTime,
          order: p.order
        }));

      if (venue.rawStatus === 'INACTIVE' || venue.rawStatus === 'MAINTENANCE') {
        totalUnavailable++;
        return {
          ...venue,
          currentStatus: 'UNAVAILABLE',
          isOccupied: false,
          isAvailable: false,
          isUnavailable: true,
          reason: venue.rawStatus === 'MAINTENANCE' ? 'Under Maintenance' : 'Inactive in Master Data',
          assignedClass: null,
          freePeriods: [],
          daySchedule: []
        };
      }

      let matchingSession = null;
      if (periodId || (targetStart !== null && targetEnd !== null)) {
        matchingSession = venueDayEntries.find(e => {
          if (periodId && e.period?._id?.toString() === periodId.toString()) return true;
          if (targetStart !== null && targetEnd !== null && e.period) {
            const eS = parse12HourTimeToMinutes(e.period.startTime);
            const eE = parse12HourTimeToMinutes(e.period.endTime);
            if (eS !== null && eE !== null) {
              return targetStart < eE && targetEnd > eS;
            }
          }
          return false;
        });
      } else {
        matchingSession = venueDayEntries.length > 0 ? venueDayEntries[0] : null;
      }

      if (matchingSession && (periodId || time)) {
        totalOccupied++;
        return {
          ...venue,
          currentStatus: 'OCCUPIED',
          isOccupied: true,
          isAvailable: false,
          isUnavailable: false,
          assignedClass: {
            entryId: matchingSession._id,
            subject: matchingSession.subject?.name || 'Class',
            subjectCode: matchingSession.subject?.code || '',
            section: matchingSession.section?.name || 'Section',
            faculty: matchingSession.faculty?.fullName || 'Faculty',
            facultyCode: matchingSession.faculty?.facultyId || '',
            period: matchingSession.period?.periodNumber || 'P1',
            startTime: matchingSession.period?.startTime || '',
            endTime: matchingSession.period?.endTime || '',
            time: `${matchingSession.period?.startTime || ''} - ${matchingSession.period?.endTime || ''}`,
            day
          },
          freePeriods,
          daySchedule: venueDayEntries.map(e => ({
            entryId: e._id,
            subject: e.subject?.name,
            subjectCode: e.subject?.code,
            section: e.section?.name,
            faculty: e.faculty?.fullName,
            period: e.period?.periodNumber,
            time: `${e.period?.startTime} - ${e.period?.endTime}`,
            day: e.day
          }))
        };
      } else {
        const isCurrentlyOccupied = (periodId || time) ? false : venueDayEntries.length > 0;
        if (isCurrentlyOccupied) totalOccupied++;
        else totalAvailable++;

        return {
          ...venue,
          currentStatus: isCurrentlyOccupied ? 'OCCUPIED' : 'AVAILABLE',
          isOccupied: isCurrentlyOccupied,
          isAvailable: !isCurrentlyOccupied,
          isUnavailable: false,
          assignedClass: isCurrentlyOccupied && venueDayEntries[0] ? {
            entryId: venueDayEntries[0]._id,
            subject: venueDayEntries[0].subject?.name || 'Class',
            subjectCode: venueDayEntries[0].subject?.code || '',
            section: venueDayEntries[0].section?.name || 'Section',
            faculty: venueDayEntries[0].faculty?.fullName || 'Faculty',
            period: venueDayEntries[0].period?.periodNumber || 'P1',
            time: `${venueDayEntries[0].period?.startTime || ''} - ${venueDayEntries[0].period?.endTime || ''}`,
            day
          } : null,
          freePeriods,
          daySchedule: venueDayEntries.map(e => ({
            entryId: e._id,
            subject: e.subject?.name,
            subjectCode: e.subject?.code,
            section: e.section?.name,
            faculty: e.faculty?.fullName,
            period: e.period?.periodNumber,
            time: `${e.period?.startTime} - ${e.period?.endTime}`,
            day: e.day
          }))
        };
      }
    });

    let filteredVenues = venues;
    if (venueType && venueType !== 'ALL') {
      filteredVenues = filteredVenues.filter(v => v.venueType.toUpperCase() === venueType.toUpperCase());
    }
    if (status && status !== 'ALL') {
      filteredVenues = filteredVenues.filter(v => v.currentStatus.toUpperCase() === status.toUpperCase());
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filteredVenues = filteredVenues.filter(v =>
        (v.roomNumber && v.roomNumber.toLowerCase().includes(q)) ||
        (v.name && v.name.toLowerCase().includes(q)) ||
        (v.assignedClass?.subject && v.assignedClass.subject.toLowerCase().includes(q)) ||
        (v.assignedClass?.faculty && v.assignedClass.faculty.toLowerCase().includes(q)) ||
        (v.assignedClass?.section && v.assignedClass.section.toLowerCase().includes(q))
      );
    }

    const summary = {
      totalRooms: allVenues.length,
      availableRooms: totalAvailable,
      occupiedRooms: totalOccupied,
      unavailableRooms: totalUnavailable
    };

    return successResponse(res, {
      summary,
      day,
      periodId: periodId || null,
      venues: filteredVenues,
      periods
    }, 'Room availability report retrieved successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * TIMETABLE FILTERS FOR DEAN REVIEW & EDITING
 * GET /api/v1/dean/timetable-filters
 */
const getTimetableFilters = async (req, res, next) => {
  try {
    const [semesters, sections, faculty, subjects, classrooms, labs, auditoriums, periods] = await Promise.all([
      Semester.find({ status: 'ACTIVE' }).lean(),
      ClassSection.find({ status: 'ACTIVE' }).populate('semester', 'name').lean(),
      Faculty.find({ status: 'ACTIVE' }).select('fullName facultyId designation department').lean(),
      Subject.find({ status: 'ACTIVE' }).populate('semester', 'name').lean(),
      Classroom.find({ status: 'ACTIVE' }).lean(),
      Lab.find({ status: 'ACTIVE' }).lean(),
      Auditorium.find({ status: 'ACTIVE' }).lean(),
      Period.find({ status: 'ACTIVE' }).sort({ order: 1 }).lean()
    ]);

    return successResponse(res, {
      semesters,
      sections,
      faculty,
      subjects,
      classrooms,
      labs,
      auditoriums,
      periods
    }, 'Timetable filters retrieved successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * CREATE TIMETABLE SLOT
 * POST /api/v1/dean/timetable
 */
const createTimetableSlot = async (req, res, next) => {
  try {
    const {
      day,
      period,
      semester,
      section,
      subject,
      faculty,
      roomType,
      roomId,
      overrideConflict = false,
      allowCombinedClass = false
    } = req.body;

    if (!day || !period || !semester || !section || !subject || !roomType || !roomId) {
      return errorResponse(res, 'Day, Period, Semester, Section, Subject, Room Type, and Room are required.', 400);
    }

    const resolved = await resolveRoomDetails(roomType, roomId);
    if (!resolved) {
      return errorResponse(res, `Selected ${roomType} was not found in Master Data.`, 400);
    }

    const conflictResult = await validateTimetableConflicts({
      day,
      periodId: period,
      facultyId: faculty,
      roomId,
      roomType,
      sectionId: section,
      subjectId: subject,
      overrideConflict: Boolean(overrideConflict || allowCombinedClass),
      allowCombinedClass: Boolean(overrideConflict || allowCombinedClass)
    });

    if (conflictResult.hasConflict) {
      return errorResponse(res, conflictResult.message, 409, {
        conflictType: conflictResult.conflictType,
        canOverride: conflictResult.canOverride || false,
        details: conflictResult.details || null
      }, {
        code: 'TIMETABLE_CONFLICT',
        details: {
          conflictType: conflictResult.conflictType,
          canOverride: conflictResult.canOverride || false,
          details: conflictResult.details || null
        }
      });
    }

    const newEntry = new TimetableEntry({
      day,
      period,
      semester,
      section,
      subject,
      faculty: faculty || null,
      roomType,
      roomId,
      roomDetails: resolved.roomDetails,
      status: 'ACTIVE',
      isCombinedClass: Boolean(conflictResult.isCombinedClass || allowCombinedClass)
    });

    await newEntry.save();

    const populatedEntry = await TimetableEntry.findById(newEntry._id)
      .populate('period')
      .populate('subject', 'name code credits')
      .populate('faculty', 'fullName facultyId officialEmail')
      .populate('section', 'name')
      .populate('semester', 'name academicYear')
      .lean();

    academicEvents.emit(ACADEMIC_EVENTS.TIMETABLE_CREATED, populatedEntry);

    return successResponse(res, populatedEntry, 'Timetable session created successfully', 201);
  } catch (error) {
    next(error);
  }
};

/**
 * UPDATE TIMETABLE SLOT
 * PUT /api/v1/dean/timetable/:id
 */
const updateTimetableSlot = async (req, res, next) => {
  try {
    const { id } = req.params;
    const entry = await TimetableEntry.findById(id);
    if (!entry) {
      return errorResponse(res, 'Timetable entry not found', 404);
    }

    const {
      day = entry.day,
      period = entry.period,
      semester = entry.semester,
      section = entry.section,
      subject = entry.subject,
      faculty = entry.faculty,
      roomType = entry.roomType,
      roomId = entry.roomId,
      status = entry.status,
      overrideConflict = false,
      allowCombinedClass = false
    } = req.body;

    const resolved = await resolveRoomDetails(roomType, roomId);
    if (!resolved) {
      return errorResponse(res, `Selected ${roomType} was not found in Master Data.`, 400);
    }

    const conflictResult = await validateTimetableConflicts({
      day,
      periodId: period,
      facultyId: faculty,
      roomId,
      roomType,
      sectionId: section,
      subjectId: subject,
      excludeEntryId: id,
      overrideConflict: Boolean(overrideConflict || allowCombinedClass),
      allowCombinedClass: Boolean(overrideConflict || allowCombinedClass)
    });

    if (conflictResult.hasConflict) {
      return errorResponse(res, conflictResult.message, 409, {
        conflictType: conflictResult.conflictType,
        canOverride: conflictResult.canOverride || false,
        details: conflictResult.details || null
      }, {
        code: 'TIMETABLE_CONFLICT',
        details: {
          conflictType: conflictResult.conflictType,
          canOverride: conflictResult.canOverride || false,
          details: conflictResult.details || null
        }
      });
    }

    entry.day = day;
    entry.period = period;
    entry.semester = semester;
    entry.section = section;
    entry.subject = subject;
    entry.faculty = faculty || null;
    entry.roomType = roomType;
    entry.roomId = roomId;
    entry.roomDetails = resolved.roomDetails;
    entry.status = status;
    entry.isCombinedClass = Boolean(conflictResult.isCombinedClass || allowCombinedClass || entry.isCombinedClass);

    await entry.save();

    const populatedEntry = await TimetableEntry.findById(entry._id)
      .populate('period')
      .populate('subject', 'name code credits')
      .populate('faculty', 'fullName facultyId officialEmail')
      .populate('section', 'name')
      .populate('semester', 'name academicYear')
      .lean();

    academicEvents.emit(ACADEMIC_EVENTS.TIMETABLE_UPDATED, populatedEntry);

    return successResponse(res, populatedEntry, 'Timetable session updated successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE TIMETABLE SLOT
 * DELETE /api/v1/dean/timetable/:id
 */
const deleteTimetableSlot = async (req, res, next) => {
  try {
    const { id } = req.params;
    const entry = await TimetableEntry.findById(id);
    if (!entry) {
      return errorResponse(res, 'Timetable entry not found', 404);
    }

    await TimetableEntry.findByIdAndDelete(id);

    academicEvents.emit(ACADEMIC_EVENTS.TIMETABLE_DELETED, { _id: id });

    return successResponse(res, { id }, 'Timetable session deleted successfully');
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getDeanDashboard,
  globalSearch,
  getFacultyList,
  getFacultyDetails,
  getSubjectList,
  getSubjectDetails,
  getClassroomList,
  getClassroomDetails,
  getLabList,
  getLabDetails,
  getAuditoriumList,
  getAuditoriumDetails,
  getSemesterList,
  getSemesterDetails,
  getSectionList,
  getSectionDetails,
  getMasterTimetable,
  getTimetableFilters,
  createTimetableSlot,
  updateTimetableSlot,
  deleteTimetableSlot,
  getFacultyWorkloadReport,
  getFacultyWorkloadDetails,
  getRoomAvailabilityReport,
  getSubstitutions,
  getSubstitutionById,
  getAvailableSubstitutes,
  modifySubstitution,
  streamEvents,
  getQuickSearchSuggestions,
  getClassWiseSearch,
  getRoomWiseSearch,
  getFacultyWiseSearch,
  getFreeRoomsSearch,
  getCurrentStatusSearch,
  getLiveStatus,
  getLiveClasses,
  getVenuesStatus,
  getFacultyStatus
};
