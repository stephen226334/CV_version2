/**
 * Excel-driven timetable matching, assignment persistence, and generation.
 * Generation reuses the existing Campus Synq CSP engine and never wipes
 * unrelated section/semester timetable records.
 */

const mongoose = require('mongoose');
const ClassSection = require('../models/ClassSection');
const Semester = require('../models/Semester');
const Subject = require('../models/Subject');
const Faculty = require('../models/Faculty');
const Period = require('../models/Period');
const Classroom = require('../models/Classroom');
const Lab = require('../models/Lab');
const Auditorium = require('../models/Auditorium');
const FacultyAssignment = require('../models/FacultyAssignment');
const TimetableGenerationSession = require('../models/TimetableGenerationSession');
const {
  generateTimetableForSection,
  generateGlobalPlanForScope,
  validateDraftSchedule,
  validateEntireSessionScope
} = require('./timetableGeneratorService');
const { calculateSessionRequirements } = require('./academicRulesService');
const { normalizeHeader } = require('./excelTimetableParser');
const { academicEvents, ACADEMIC_EVENTS } = require('../utils/eventEmitter');
const TimetableEntry = require('../models/TimetableEntry');

const ROMAN = {
  i: '1',
  ii: '2',
  iii: '3',
  iv: '4',
  v: '5',
  vi: '6',
  vii: '7',
  viii: '8',
  ix: '9',
  x: '10'
};

const normalizeText = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/\u00a0/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const normalizePersonName = (value) =>
  normalizeText(value)
    .replace(/\b(dr|prof|professor|mr|mrs|ms|miss|faculty|staff|teacher|lecturer|instructor)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const extractSemesterNumber = (value) => {
  const normalized = normalizeText(value);
  if (!normalized) return null;
  const direct = normalized.match(/\b(\d{1,2})\b/);
  if (direct) return String(parseInt(direct[1], 10));
  for (const [roman, num] of Object.entries(ROMAN)) {
    if (new RegExp(`\\b${roman}\\b`).test(normalized)) return num;
  }
  return null;
};

const compactClassName = (value) =>
  normalizeText(value)
    .replace(/\bm\s+sc\b/g, 'msc')
    .replace(/\bmsc\b/g, 'msc')
    .replace(/\bcomputer science\b/g, 'cs')
    .replace(/\bdata science\b/g, 'ds')
    .replace(/\bcyber\b/g, 'cyber security')
    .replace(/\bsection\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const serializeDoc = (doc, fields) => {
  if (!doc) return null;
  const out = { _id: doc._id };
  fields.forEach((field) => {
    if (doc[field] !== undefined) out[field] = doc[field];
  });
  return out;
};

const loadCatalogs = async () => {
  const [semesters, sections, subjects, faculties, periods, classrooms, labs, auditoriums] =
    await Promise.all([
      Semester.find({ status: 'ACTIVE' }).lean(),
      ClassSection.find({ status: 'ACTIVE' }).populate('semester', 'name academicYear status').lean(),
      Subject.find({ status: 'ACTIVE' }).populate('semester', 'name academicYear').lean(),
      Faculty.find({ status: 'ACTIVE' }).select('fullName facultyId designation department').lean(),
      Period.find({ status: 'ACTIVE' }).sort({ order: 1 }).lean(),
      Classroom.find({ status: 'ACTIVE' }).lean(),
      Lab.find({ status: 'ACTIVE' }).lean(),
      Auditorium.find({ status: 'ACTIVE' }).lean()
    ]);

  return { semesters, sections, subjects, faculties, periods, classrooms, labs, auditoriums };
};

const matchSemester = (label, semesters, academicSession = '') => {
  const normalized = normalizeText(label);
  const sessionNorm = normalizeText(academicSession);
  const number = extractSemesterNumber(label);

  // If explicit academic session is provided (e.g. 'EVEN SEM 2025-26'), prefer semester in that session/year
  if (sessionNorm) {
    const sessionMatch = semesters.filter(
      (sem) =>
        normalizeText(sem.name) === sessionNorm ||
        normalizeText(sem.name).includes(sessionNorm) ||
        (sem.academicYear && sessionNorm.includes(normalizeText(sem.academicYear)))
    );
    if (sessionMatch.length === 1) return { match: sessionMatch[0], status: 'MATCHED' };
    if (sessionMatch.length > 1) {
      // Pick matching semester number within the session
      const numberedInSession = number
        ? sessionMatch.filter((sem) => extractSemesterNumber(sem.name) === number)
        : [];
      if (numberedInSession.length === 1) return { match: numberedInSession[0], status: 'MATCHED' };
    }
  }

  const exact = semesters.filter((sem) => normalizeText(sem.name) === normalized);
  if (exact.length === 1) return { match: exact[0], status: 'MATCHED' };
  if (exact.length > 1) return { match: null, status: 'AMBIGUOUS', candidates: exact };

  const numbered = number
    ? semesters.filter((sem) => extractSemesterNumber(sem.name) === number)
    : [];
  if (numbered.length === 1) return { match: numbered[0], status: 'MATCHED' };
  if (numbered.length > 1) return { match: null, status: 'AMBIGUOUS', candidates: numbered };

  const contains = semesters.filter(
    (sem) => normalizeText(sem.name).includes(normalized) || normalized.includes(normalizeText(sem.name))
  );
  if (contains.length === 1) return { match: contains[0], status: 'MATCHED' };
  if (contains.length > 1) return { match: null, status: 'AMBIGUOUS', candidates: contains };
  return { match: null, status: 'UNMATCHED', candidates: [] };
};

const matchSection = (className, semesterId, sections) => {
  const compact = compactClassName(className);
  const cleanClassName = className.replace(/\s*\(\s*batch\s*\d+\s*\)/i, '').trim();
  const cleanCompact = compactClassName(cleanClassName);
  const coreClassName = cleanClassName.replace(/^(?:i|ii|iii|iv|v|vi)\s+/i, '').trim();
  const coreCompact = compactClassName(coreClassName);

  const inSemester = semesterId
    ? sections.filter((sec) => (sec.semester?._id || sec.semester)?.toString() === semesterId.toString())
    : sections;

  const pool = inSemester.length > 0 ? inSemester : sections;
  const exact = pool.filter(
    (sec) =>
      compactClassName(sec.name) === compact ||
      compactClassName(sec.name) === cleanCompact ||
      normalizeText(sec.name) === normalizeText(className) ||
      normalizeText(sec.name) === normalizeText(cleanClassName)
  );
  if (exact.length === 1) return { match: exact[0], status: 'MATCHED' };
  if (exact.length > 1) return { match: null, status: 'AMBIGUOUS', candidates: exact };

  // Match core (e.g. "MCA A" matches "I MCA A")
  const coreMatches = pool.filter(
    (sec) =>
      compactClassName(sec.name) === coreCompact ||
      normalizeText(sec.name) === normalizeText(coreClassName)
  );
  if (coreMatches.length === 1) return { match: coreMatches[0], status: 'MATCHED' };

  const contains = pool.filter((sec) => {
    const name = compactClassName(sec.name);
    return (
      name.includes(cleanCompact) ||
      cleanCompact.includes(name) ||
      name.includes(coreCompact) ||
      coreCompact.includes(name)
    );
  });
  if (contains.length === 1) return { match: contains[0], status: 'MATCHED' };
  if (contains.length > 1) return { match: null, status: 'AMBIGUOUS', candidates: contains };
  return { match: null, status: 'UNMATCHED', candidates: [] };
};

const matchSubject = (subjectName, semesterId, subjects) => {
  const normalized = normalizeText(subjectName);
  const codeNorm = normalized.replace(/\s+/g, '');
  const inSemester = semesterId
    ? subjects.filter((sub) => (sub.semester?._id || sub.semester)?.toString() === semesterId.toString())
    : subjects;
  const searchPools = [inSemester, subjects];

  for (const pool of searchPools) {
    const exact = pool.filter(
      (sub) =>
        normalizeText(sub.name) === normalized ||
        normalizeText(sub.code) === normalized ||
        String(sub.code || '').replace(/\s+/g, '').toLowerCase() === codeNorm
    );
    if (exact.length === 1) {
      const match = exact[0];
      const sameSemester = !semesterId || (match.semester?._id || match.semester)?.toString() === semesterId.toString();
      return {
        match,
        status: sameSemester ? 'MATCHED' : 'SEMESTER_MISMATCH'
      };
    }
    if (exact.length > 1) return { match: null, status: 'AMBIGUOUS', candidates: exact };
  }

  const contains = inSemester.filter(
    (sub) => normalizeText(sub.name).includes(normalized) || normalized.includes(normalizeText(sub.name))
  );
  if (contains.length === 1) return { match: contains[0], status: 'MATCHED' };
  if (contains.length > 1) return { match: null, status: 'AMBIGUOUS', candidates: contains };
  return { match: null, status: 'UNMATCHED', candidates: [] };
};

const matchFaculty = (facultyName, faculties) => {
  const normalized = normalizePersonName(facultyName);
  const raw = normalizeText(facultyName);
  if (!normalized && !raw) return { match: null, status: 'UNMATCHED', candidates: [] };

  const exactId = faculties.filter((fac) => normalizeText(fac.facultyId) === raw.replace(/\s+/g, ''));
  if (exactId.length === 1) return { match: exactId[0], status: 'MATCHED' };

  const exactName = faculties.filter((fac) => normalizePersonName(fac.fullName) === normalized);
  if (exactName.length === 1) return { match: exactName[0], status: 'MATCHED' };
  if (exactName.length > 1) return { match: null, status: 'AMBIGUOUS', candidates: exactName };

  // Only perform substring or token fuzzy matching if facultyName is longer than 3 characters (an actual name, not a short code)
  if (raw.length > 3) {
    const contains = faculties.filter((fac) => {
      const name = normalizePersonName(fac.fullName);
      return name.includes(normalized) || normalized.includes(name);
    });
    if (contains.length === 1) return { match: contains[0], status: 'MATCHED' };
    if (contains.length > 1) return { match: null, status: 'AMBIGUOUS', candidates: contains };

    const tokens = normalized.split(' ').filter(Boolean);
    const last = tokens[tokens.length - 1];
    const GENERIC_NAME_TOKENS = new Set(['faculty', 'staff', 'teacher', 'admin', 'member', 'guest', 'visiting', 'hod']);
    if (last && last.length >= 3 && !GENERIC_NAME_TOKENS.has(last)) {
      const lastMatches = faculties.filter((fac) => {
        const facTokens = normalizePersonName(fac.fullName).split(' ').filter(Boolean);
        const facLast = facTokens[facTokens.length - 1];
        if (facLast !== last) return false;
        // If both names have multiple words, require first initial match or shared token
        if (tokens.length >= 2 && facTokens.length >= 2) {
          const firstInitialInput = tokens[0][0];
          const firstInitialFac = facTokens[0][0];
          return firstInitialInput === firstInitialFac || facTokens.some((t) => tokens.includes(t));
        }
        return true;
      });
      if (lastMatches.length === 1) return { match: lastMatches[0], status: 'MATCHED' };
      if (lastMatches.length > 1) return { match: null, status: 'AMBIGUOUS', candidates: lastMatches };
    }
  }

  // Preserve official short codes (e.g. AY, LI, MY, X3, MATHS/STAT, RA, SA, SH) as PENDING_MAPPING
  const isShortCode = raw.length <= 5 || (/^[A-Z0-9_\-\/]+$/i.test(facultyName?.trim() || '') && (facultyName?.trim() || '').length <= 12);
  if (isShortCode) {
    return { match: null, status: 'PENDING_MAPPING', candidates: [] };
  }

  return { match: null, status: 'UNMATCHED', candidates: [] };
};

const candidateSummary = (docs, fields) =>
  (docs || []).slice(0, 8).map((doc) => serializeDoc(doc, fields));

const matchParsedRows = (rows, catalogs, overridesByKey = {}) => {
  const matchedRows = rows.map((row, index) => {
    const key = row.rowKey || `${row.sheetName || 'sheet'}:${row.excelRowNumber}:${index}`;
    const override = overridesByKey[key] || row.overrides || {};
    const errors = [];
    const warnings = [...(row.warnings || [])];

    let semester = null;
    let semesterStatus = 'UNMATCHED';
    if (override.semesterId) {
      semester = catalogs.semesters.find((sem) => sem._id.toString() === String(override.semesterId));
      semesterStatus = semester ? 'MATCHED' : 'UNMATCHED';
      if (!semester) errors.push('Overridden semester could not be found.');
    } else {
      const result = matchSemester(row.semesterLabel, catalogs.semesters, row.academicSession);
      semester = result.match;
      semesterStatus = result.status;
      if (result.status === 'AMBIGUOUS') {
        errors.push(`Semester '${row.semesterLabel}' matches more than one record.`);
      } else if (!semester) {
        errors.push(`Semester '${row.semesterLabel}' was not found in Campus Synq.`);
      }
    }

    let section = null;
    let sectionStatus = 'UNMATCHED';
    if (override.sectionId) {
      section = catalogs.sections.find((sec) => sec._id.toString() === String(override.sectionId));
      sectionStatus = section ? 'MATCHED' : 'UNMATCHED';
      if (!section) errors.push('Overridden class section could not be found.');
    } else {
      const result = matchSection(row.className, semester?._id, catalogs.sections);
      section = result.match;
      sectionStatus = result.status;
      if (result.status === 'AMBIGUOUS') {
        errors.push(`Class '${row.className}' matches more than one class section.`);
      } else if (!section) {
        errors.push(`Class '${row.className}' was not found. Duplicate sections are not created automatically.`);
      } else if (
        semester &&
        (section.semester?._id || section.semester)?.toString() !== semester._id.toString()
      ) {
        sectionStatus = 'SEMESTER_MISMATCH';
        errors.push(
          `Class '${section.name}' belongs to a different semester than '${semester.name}'.`
        );
      }
    }

    let subject = null;
    let subjectStatus = 'UNMATCHED';
    if (override.subjectId) {
      subject = catalogs.subjects.find((sub) => sub._id.toString() === String(override.subjectId));
      subjectStatus = subject ? 'MATCHED' : 'UNMATCHED';
      if (!subject) errors.push('Overridden subject could not be found.');
    } else {
      const result = matchSubject(row.subjectName, semester?._id, catalogs.subjects);
      subject = result.match;
      subjectStatus = result.status;
      if (result.status === 'AMBIGUOUS') {
        errors.push(`Subject '${row.subjectName}' is ambiguous.`);
      } else if (result.status === 'SEMESTER_MISMATCH') {
        errors.push(
          `Subject '${subject?.name}' exists but is not assigned to semester '${row.semesterLabel}'.`
        );
      } else if (!subject) {
        errors.push(`Subject '${row.subjectName}' was not found in the database.`);
      }
    }

    let faculty = null;
    let facultyStatus = 'UNMATCHED';
    let facultyCode = row.facultyCode || row.facultyName || '';
    if (override.facultyId) {
      faculty = catalogs.faculties.find((fac) => fac._id.toString() === String(override.facultyId));
      facultyStatus = faculty ? 'MATCHED' : 'UNMATCHED';
      if (!faculty) errors.push('Overridden faculty could not be found.');
    } else {
      const result = matchFaculty(row.facultyName, catalogs.faculties);
      faculty = result.match;
      facultyStatus = result.status;
      if (result.status === 'AMBIGUOUS') {
        errors.push(`Faculty '${row.facultyName}' is ambiguous. Choose the intended record.`);
      } else if (result.status === 'PENDING_MAPPING') {
        facultyStatus = 'PENDING_MAPPING';
        facultyCode = row.facultyCode || row.facultyName;
        warnings.push(`Faculty short code '${row.facultyName}' preserved (pending faculty profile mapping).`);
      } else if (!faculty) {
        facultyStatus = 'UNMATCHED';
        errors.push(`Faculty '${row.facultyName}' was not found in the database.`);
      }
    }

    const isValid = Boolean(errors.length === 0 && semester && section && subject);
    return {
      rowKey: key,
      excelRowNumber: row.excelRowNumber,
      sheetName: row.sheetName,
      className: row.className,
      semesterLabel: row.semesterLabel,
      subjectName: row.subjectName,
      facultyName: faculty?.fullName || facultyCode || row.facultyName,
      facultyCode,
      particulars: row.particulars || 'Theory',
      theoryHours: row.theoryHours || 0,
      practicalHours: row.practicalHours || 0,
      totalHours: row.totalHours || 0,
      academicSession: row.academicSession || '',
      raw: row.raw || {},
      warnings,
      errors,
      isValid,
      semesterStatus,
      sectionStatus,
      subjectStatus,
      facultyStatus,
      overrides: override,
      semester: serializeDoc(semester, ['name', 'academicYear', 'status']),
      section: serializeDoc(section, ['name', 'status']),
      subject: serializeDoc(subject, [
        'name',
        'code',
        'credits',
        'subjectType',
        'requiredVenueType',
        'weeklySessions',
        'sessionDurationMinutes',
        'periodsPerSession'
      ]),
      faculty: serializeDoc(faculty, ['fullName', 'facultyId', 'designation', 'department'])
    };
  });

  return matchedRows;
};

const summarizeMapping = (matchedRows) => {
  const valid = matchedRows.filter((row) => row.isValid);
  return {
    totalRows: matchedRows.length,
    validRows: valid.length,
    invalidRows: matchedRows.length - valid.length,
    unmatchedClasses: matchedRows.filter((row) => row.sectionStatus !== 'MATCHED').length,
    unmatchedSemesters: matchedRows.filter((row) => row.semesterStatus !== 'MATCHED').length,
    unmatchedSubjects: matchedRows.filter((row) => row.subjectStatus !== 'MATCHED').length,
    pendingFacultyMapping: matchedRows.filter((row) => row.facultyStatus === 'PENDING_MAPPING').length,
    matchedFaculty: matchedRows.filter((row) => row.facultyStatus === 'MATCHED').length,
    unmatchedFaculty: matchedRows.filter((row) => row.facultyStatus === 'UNMATCHED').length,
    uniqueMatchedSections: new Set(valid.map((row) => row.section._id.toString())).size,
    uniqueMatchedSemesters: new Set(valid.map((row) => row.semester._id.toString())).size
  };
};

const applyAssignmentsFromRows = async (validRows) => {
  const applied = [];
  const skipped = [];
  const sectionKeys = new Set(validRows.map((row) => `${row.semester._id}|${row.section._id}`));

  for (const scopeKey of sectionKeys) {
    const [semesterId, sectionId] = scopeKey.split('|');
    const scopeRows = validRows.filter(
      (row) => row.semester._id.toString() === semesterId && row.section._id.toString() === sectionId
    );
    const incomingSubjectFaculty = new Set(
      scopeRows.map((row) => `${row.subject._id}|${row.faculty?._id || row.facultyCode || 'UNMAPPED'}`)
    );

    const existing = await FacultyAssignment.find({
      semester: semesterId,
      section: sectionId,
      status: 'ACTIVE'
    });

    for (const assignment of existing) {
      const key = `${assignment.subject}|${assignment.faculty || assignment.facultyCode || 'UNMAPPED'}`;
      if (!incomingSubjectFaculty.has(key)) {
        assignment.status = 'INACTIVE';
        await assignment.save();
      }
    }

    for (const row of scopeRows) {
      const subjectDoc = await Subject.findById(row.subject._id).lean();
      const reqs = calculateSessionRequirements({
        credits: subjectDoc?.credits || row.subject.credits || (row.theoryHours + row.practicalHours) || 3,
        subjectType: subjectDoc?.subjectType || row.subject.subjectType || (row.particulars === 'Practical' ? 'Practical' : 'Theory'),
        customVenueType: subjectDoc?.requiredVenueType || row.subject.requiredVenueType
      });

      const relatedCombined = await FacultyAssignment.findOne({
        subject: row.subject._id,
        $or: [{ faculty: row.faculty?._id }, { facultyCode: row.facultyCode }],
        semester: row.semester._id,
        status: 'ACTIVE',
        isCombinedClass: true,
        $or: [{ section: row.section._id }, { combinedSections: row.section._id }]
      }).lean();

      let isCombinedClass = false;
      let combinedSections = [];
      if (relatedCombined) {
        isCombinedClass = true;
        const partnerIds = new Set(
          (relatedCombined.combinedSections || []).map((id) => id.toString())
        );
        partnerIds.add(relatedCombined.section.toString());
        partnerIds.delete(row.section._id.toString());
        combinedSections = [...partnerIds];
      }

      const isPractical = row.particulars === 'Practical' || reqs.subjectType === 'Practical';
      const payload = {
        faculty: row.faculty?._id || undefined,
        facultyCode: row.facultyCode || row.facultyName || '',
        subject: row.subject._id,
        semester: row.semester._id,
        section: row.section._id,
        credits: reqs.credits || (row.theoryHours + row.practicalHours) || 3,
        subjectType: isPractical ? 'Practical' : (subjectDoc?.subjectType || 'Theory'),
        requiredVenueType: isPractical ? 'Lab' : (subjectDoc?.requiredVenueType || reqs.requiredVenueType || 'Classroom'),
        weeklySessions: isPractical ? (row.practicalHours >= 4 ? 2 : 1) : (row.theoryHours || reqs.weeklySessions || 3),
        sessionDurationMinutes: isPractical ? 100 : 50,
        periodsPerSession: isPractical ? 2 : 1,
        isCombinedClass,
        combinedSections,
        status: 'ACTIVE'
      };

      const matchQuery = {
        subject: payload.subject,
        semester: payload.semester,
        section: payload.section
      };
      if (payload.faculty) {
        matchQuery.faculty = payload.faculty;
      } else {
        matchQuery.facultyCode = payload.facultyCode;
      }

      const updated = await FacultyAssignment.findOneAndUpdate(
        matchQuery,
        payload,
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      applied.push({
        assignmentId: updated._id,
        sectionId: row.section._id,
        subjectId: row.subject._id,
        facultyId: row.faculty?._id || null,
        facultyCode: payload.facultyCode,
        isCombinedClass
      });
    }
  }

  return { applied, skipped };
};

const countStatsFromEntries = (entries = []) => {
  let theoryCount = 0;
  let labSlotCount = 0;
  const subjects = new Set();
  const faculty = new Set();
  for (const entry of entries) {
    if (entry.subject) subjects.add((entry.subject._id || entry.subject).toString());
    const fId = (entry.faculty?._id || entry.faculty)?.toString() || entry.facultyCode;
    if (fId) faculty.add(fId);
    if (entry.isContinuousLab) labSlotCount += 1;
    else theoryCount += 1;
  }
  return {
    totalEntries: entries.length,
    theorySessions: theoryCount,
    labSessions: labSlotCount / 2,
    labPeriods: labSlotCount,
    subjectCount: subjects.size,
    facultyCount: faculty.size
  };
};

const generateFromMatchedRows = async ({ matchedRows, academicYear = '2026-2027', userId = null }) => {
  const validRows = matchedRows.filter((row) => row.isValid);
  if (validRows.length === 0) {
    return {
      success: false,
      code: 'NO_VALID_ASSIGNMENTS',
      message: 'No fully matched Excel rows are available for generation.'
    };
  }

  await applyAssignmentsFromRows(validRows);

  const catalogs = await loadCatalogs();
  const groups = new Map();
  for (const row of validRows) {
    const semesterId = row.semester._id.toString();
    if (!groups.has(semesterId)) {
      groups.set(semesterId, {
        semester: row.semester,
        sectionMap: new Map()
      });
    }
    groups.get(semesterId).sectionMap.set(row.section._id.toString(), row.section);
  }

  const accumulatedSaved = [];
  const classCards = [];
  const sessionIds = [];
  const unallocated = [];
  const generationFailures = [];
  let totalRequiredSessions = 0;
  let totalAllocatedSessions = 0;

  for (const [semesterId, group] of groups.entries()) {
    // Sort sections by most constrained first (highest required workload periods first)
    const sectionWorkloadMap = new Map();
    for (const row of validRows) {
      if (row.semester._id.toString() !== semesterId) continue;
      const sId = row.section._id.toString();
      const periods = (row.practicalHours && row.practicalHours > 0)
        ? row.practicalHours
        : (row.theoryHours || row.totalHours || 3);
      sectionWorkloadMap.set(sId, (sectionWorkloadMap.get(sId) || 0) + periods);
    }

    const orderedSectionIds = [...group.sectionMap.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((s) => s._id.toString());

    let coordinatedPlans = null;
    const globalResult = await generateGlobalPlanForScope({
      semesterId,
      orderedSectionIds,
      academicYear,
      existingSavedTimetables: accumulatedSaved
    });

    if (globalResult.success) {
      coordinatedPlans = globalResult.coordinatedPlans;
    }

    const sectionsQueue = [];
    const savedTimetables = [];
    const draftTimetable = [];

    for (let idx = 0; idx < orderedSectionIds.length; idx += 1) {
      const sectionId = orderedSectionIds[idx];
      const section = group.sectionMap.get(sectionId);
      let plan = coordinatedPlans?.[sectionId];
      let draftEntries = plan?.draftEntries || [];
      let stats = plan?.stats || countStatsFromEntries(draftEntries);
      let failure = null;

      if (!draftEntries.length) {
        const remaining = orderedSectionIds.slice(idx + 1);
        const isolated = await generateTimetableForSection({
          semesterId,
          sectionId,
          savedTimetables: accumulatedSaved,
          remainingSectionIds: remaining
        });
        if (isolated.success) {
          draftEntries = isolated.draftEntries || [];
          stats = isolated.stats || countStatsFromEntries(draftEntries);
        } else {
          failure = isolated;
        }
      }

      const sectionAssignments = validRows.filter(
        (row) => row.section._id.toString() === sectionId && row.semester._id.toString() === semesterId
      );
      const requiredEstimate = sectionAssignments.reduce((sum, row) => {
        const reqs = calculateSessionRequirements({
          credits: row.subject.credits,
          subjectType: row.subject.subjectType,
          customVenueType: row.subject.requiredVenueType
        });
        return sum + reqs.weeklySessions * reqs.periodsPerSession;
      }, 0);
      totalRequiredSessions += requiredEstimate;

      if (failure || draftEntries.length === 0) {
        generationFailures.push({
          sectionId,
          sectionName: section.name,
          semesterId,
          semesterName: group.semester.name,
          reason: failure?.reason || 'No timetable sessions could be allocated.',
          code: failure?.code || 'UNSCHEDULED_SECTION'
        });
        unallocated.push({
          class: section.name,
          semester: group.semester.name,
          reason: failure?.reason || 'Unscheduled weekly subject requirements.'
        });
        classCards.push({
          sectionId,
          semesterId,
          sessionId: null,
          className: section.name,
          sectionName: section.name,
          semesterName: group.semester.name,
          academicYear,
          status: 'FAILED',
          weeklySessions: 0,
          subjectCount: sectionAssignments.length,
          facultyCount: new Set(sectionAssignments.map((row) => (row.faculty?._id || row.facultyCode || 'UNMAPPED').toString())).size,
          hasPendingFacultyMapping: sectionAssignments.some((r) => r.facultyStatus === 'PENDING_MAPPING'),
          conflictCount: 1,
          reason: failure?.reason || 'Generation failed for this class section.'
        });
        continue;
      }

      const entryStats = countStatsFromEntries(draftEntries);
      totalAllocatedSessions += draftEntries.length;
      accumulatedSaved.push({ section: sectionId, entries: draftEntries });
      savedTimetables.push({
        section: sectionId,
        entries: draftEntries,
        savedAt: new Date(),
        allocationStats: {
          totalSessions: entryStats.theorySessions + entryStats.labSessions,
          theorySessions: entryStats.theorySessions,
          labSessions: entryStats.labSessions,
          labPeriods: entryStats.labPeriods
        }
      });
      sectionsQueue.push({
        section: sectionId,
        order: sectionsQueue.length + 1,
        status: 'SAVED',
        savedAt: new Date(),
        draftEntries,
        stats: entryStats,
        validationSummary: {
          isComplete: true,
          totalRequired: draftEntries.length,
          totalAllocated: draftEntries.length,
          conflictCount: 0,
          issues: []
        }
      });
      if (draftTimetable.length === 0) {
        draftTimetable.push(...draftEntries);
      }
    }

    if (sectionsQueue.length === 0) {
      continue;
    }

    const session = await TimetableGenerationSession.create({
      academicYear: academicYear || group.semester.academicYear || '2026-2027',
      semester: semesterId,
      name: `${group.semester.name} Excel timetable generation`,
      sectionsQueue,
      currentSectionIndex: 0,
      draftTimetable,
      savedTimetables,
      status: 'READY_FOR_FINAL_REVIEW',
      createdByUser: userId || undefined,
      lastSavedAt: new Date()
    });
    sessionIds.push(session._id);

    for (const item of sectionsQueue) {
      const validation = await validateDraftSchedule({
        draftEntries: item.draftEntries,
        semesterId,
        sectionId: item.section,
        savedTimetables: savedTimetables.filter(
          (saved) => saved.section.toString() !== item.section.toString()
        )
      });
      const stats = countStatsFromEntries(item.draftEntries);
      const sectionAssignments = validRows.filter(
        (row) => row.section._id.toString() === item.section.toString() && row.semester._id.toString() === semesterId
      );
      const hasPendingFacultyMapping = sectionAssignments.some((r) => r.facultyStatus === 'PENDING_MAPPING');

      classCards.push({
        sectionId: item.section,
        semesterId,
        sessionId: session._id,
        className: group.sectionMap.get(item.section.toString())?.name,
        sectionName: group.sectionMap.get(item.section.toString())?.name,
        semesterName: group.semester.name,
        academicYear: session.academicYear,
        status: validation.hasConflicts ? 'CONFLICT_DETECTED' : 'GENERATED',
        weeklySessions: item.draftEntries.length,
        subjectCount: stats.subjectCount,
        facultyCount: stats.facultyCount,
        hasPendingFacultyMapping,
        conflictCount: validation.conflicts?.length || 0,
        conflicts: validation.conflicts || []
      });
    }
  }

  const sessionReports = [];
  for (const sessionId of sessionIds) {
    const sessionDoc = await TimetableGenerationSession.findById(sessionId);
    const audit = await validateEntireSessionScope({ sessionDoc });
    sessionReports.push({
      sessionId,
      semester: sessionDoc.semester,
      canPublish: audit.canPublish,
      conflicts: audit.conflicts || [],
      summary: audit.summary
    });
  }

  const allConflicts = [
    ...generationFailures.map((failure) => ({
      type: 'GENERATION_FAILURE',
      class: failure.sectionName,
      semester: failure.semesterName,
      reason: failure.reason
    })),
    ...sessionReports.flatMap((report) => report.conflicts || [])
  ];

  const conflictReport = {
    totalSessionsRequired: totalRequiredSessions,
    totalSessionsAllocated: totalAllocatedSessions,
    totalSessionsNotAllocated: Math.max(0, totalRequiredSessions - totalAllocatedSessions),
    facultyConflicts: allConflicts.filter((item) => String(item.type || '').includes('FACULTY')).length,
    roomConflicts: allConflicts.filter((item) => String(item.type || '').includes('ROOM')).length,
    sectionConflicts: allConflicts.filter((item) => String(item.type || '').includes('SECTION') || String(item.type || '').includes('CROSS_SECTION')).length,
    practicalFailures: generationFailures.filter((item) => /lab|practical/i.test(item.reason || '')).length,
    unresolvedExcelMappings: matchedRows.filter((row) => !row.isValid).length,
    generationFailures,
    unallocated,
    sessionReports,
    conflicts: allConflicts,
    canPublish: sessionIds.length > 0 && sessionReports.every((report) => report.canPublish) && generationFailures.length === 0
  };

  return {
    success: true,
    sessionIds,
    classCards,
    conflictReport,
    catalogs: {
      periods: catalogs.periods,
      classrooms: catalogs.classrooms,
      labs: catalogs.labs,
      auditoriums: catalogs.auditoriums,
      faculties: catalogs.faculties
    }
  };
};

const updateSessionDraftEntries = async ({ sessionId, sectionId, draftEntries }) => {
  const session = await TimetableGenerationSession.findById(sessionId);
  if (!session) {
    return { success: false, code: 'SESSION_NOT_FOUND', message: 'Generation session not found.' };
  }

  const otherSaved = session.savedTimetables.filter(
    (saved) => (saved.section?._id || saved.section).toString() !== sectionId.toString()
  );
  const validation = await validateDraftSchedule({
    draftEntries,
    semesterId: session.semester,
    sectionId,
    savedTimetables: otherSaved
  });

  if (validation.hasConflicts) {
    const practicalLimitConflict = validation.conflicts.find((c) => c.type === 'CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED');
    return {
      success: false,
      code: practicalLimitConflict ? 'CONSECUTIVE_PRACTICAL_LIMIT_EXCEEDED' : 'UNRESOLVED_TIMETABLE_CONFLICTS',
      message: practicalLimitConflict
        ? 'Maximum two consecutive practical periods are allowed. Please select another period or day.'
        : 'This edit would create scheduling conflicts.',
      validation
    };
  }

  const normalizedDraftEntries = draftEntries.map((e) => ({
    ...e,
    section: e.section?._id || e.section || sectionId,
    semester: e.semester?._id || e.semester || session.semester,
    faculty: e.faculty?._id || e.faculty || undefined,
    facultyCode: e.facultyCode || '',
    roomType: e.roomType || 'Classroom',
    roomId: e.roomId?._id || e.roomId,
    roomDetails: {
      roomNumber: e.roomDetails?.roomNumber || e.roomNumber || 'R101',
      name: e.roomDetails?.name || e.roomName || 'Classroom',
      capacity: e.roomDetails?.capacity || 60
    }
  }));

  const queueItem = session.sectionsQueue.find(
    (item) => (item.section?._id || item.section).toString() === sectionId.toString()
  );
  if (queueItem) {
    queueItem.draftEntries = normalizedDraftEntries;
    queueItem.status = 'SAVED';
    queueItem.savedAt = new Date();
  }
  session.draftTimetable = normalizedDraftEntries;
  const stats = countStatsFromEntries(normalizedDraftEntries);
  const savedRecord = {
    section: sectionId,
    entries: normalizedDraftEntries,
    savedAt: new Date(),
    allocationStats: {
      totalSessions: stats.theorySessions + stats.labSessions,
      theorySessions: stats.theorySessions,
      labSessions: stats.labSessions,
      labPeriods: stats.labPeriods
    }
  };
  const existingSavedIndex = session.savedTimetables.findIndex(
    (saved) => (saved.section?._id || saved.section).toString() === sectionId.toString()
  );
  if (existingSavedIndex >= 0) session.savedTimetables[existingSavedIndex] = savedRecord;
  else session.savedTimetables.push(savedRecord);
  session.lastSavedAt = new Date();
  await session.save();

  return { success: true, session, validation };
};

const publishSessionsSafely = async ({ sessionIds, user }) => {
  const published = [];
  const blocked = [];

  for (const sessionId of sessionIds) {
    const session = await TimetableGenerationSession.findById(sessionId);
    if (!session) {
      blocked.push({ sessionId, reason: 'Generation session not found.' });
      continue;
    }
    if (session.status === 'PUBLISHED') {
      published.push({
        sessionId,
        alreadyPublished: true,
        publishedAt: session.publishedAt
      });
      continue;
    }

    const auditReport = await validateEntireSessionScope({ sessionDoc: session });
    if (!auditReport.canPublish) {
      blocked.push({
        sessionId,
        reason: auditReport.summary || 'Unresolved conflicts prevent publishing.',
        conflicts: auditReport.conflicts
      });
      continue;
    }

    const targetSectionIds = session.savedTimetables.map((saved) => saved.section.toString());
    const newEntriesToInsert = [];
    for (const saved of session.savedTimetables) {
      for (const entry of saved.entries) {
        const roomNum =
          entry.roomDetails?.roomNumber ||
          entry.roomNumber ||
          (entry.roomDetails?.name) ||
          'R101';
        const roomName =
          entry.roomDetails?.name ||
          entry.roomName ||
          entry.roomDetails?.roomNumber ||
          'Classroom';
        const roomCap =
          entry.roomDetails?.capacity ||
          60;

        newEntriesToInsert.push({
          day: entry.day,
          period: entry.period?._id || entry.period,
          semester: session.semester,
          section: saved.section,
          subject: entry.subject?._id || entry.subject,
          faculty: entry.faculty?._id || entry.faculty || undefined,
          facultyCode: entry.facultyCode || '',
          roomType: entry.roomType || 'Classroom',
          roomId: entry.roomId?._id || entry.roomId,
          roomDetails: {
            roomNumber: roomNum,
            name: roomName,
            capacity: roomCap
          },
          academicYear: session.academicYear || entry.academicYear || '2025-2026',
          status: 'ACTIVE',
          isCombinedClass: Boolean(entry.isCombinedClass),
          combinedSections: Array.isArray(entry.combinedSections)
            ? entry.combinedSections.map((sec) => sec._id || sec)
            : []
        });
      }
    }

    if (newEntriesToInsert.length === 0) {
      blocked.push({ sessionId, reason: 'Cannot publish empty timetables.' });
      continue;
    }

    await TimetableEntry.deleteMany({
      semester: session.semester,
      section: { $in: targetSectionIds }
    });
    const inserted = await TimetableEntry.insertMany(newEntriesToInsert);

    session.status = 'PUBLISHED';
    session.publishedAt = new Date();
    session.publishedByUser = user?._id;
    session.publicationAudit = {
      totalSectionsPublished: targetSectionIds.length,
      totalEntriesPublished: inserted.length,
      publishedByRole: user?.role || 'ADMIN'
    };
    session.lastSavedAt = new Date();
    await session.save();

    academicEvents.emit(ACADEMIC_EVENTS.TIMETABLE_PUBLISHED, {
      sessionId: session._id,
      semester: session.semester,
      totalSections: targetSectionIds.length,
      totalEntries: inserted.length,
      publishedAt: session.publishedAt
    });
    academicEvents.emit(ACADEMIC_EVENTS.TIMETABLE_CREATED, {
      sessionId: session._id,
      semester: session.semester,
      totalPublished: inserted.length
    });

    published.push({
      sessionId: session._id,
      semester: session.semester,
      totalSectionsPublished: targetSectionIds.length,
      totalEntriesPublished: inserted.length,
      publishedAt: session.publishedAt
    });
  }

  return { published, blocked };
};

module.exports = {
  loadCatalogs,
  matchParsedRows,
  summarizeMapping,
  applyAssignmentsFromRows,
  generateFromMatchedRows,
  updateSessionDraftEntries,
  publishSessionsSafely,
  normalizePersonName,
  normalizeText,
  matchSemester,
  matchSection,
  matchSubject,
  matchFaculty,
  candidateSummary
};
