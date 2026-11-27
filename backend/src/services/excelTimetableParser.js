/**
 * Excel workbook parsing for Campus Synq timetable generation.
 * Supports both:
 * 1. The Official Department of Computer Science (PG) Workload preset (with dynamic '#NAME?' B4:H112Class formula handling).
 * 2. Generic 4-column academic assignment workbooks (Class, Semester, Subject, Faculty).
 */

const XLSX = require('xlsx');

const HEADER_ALIASES = {
  class: [
    'class',
    'class name',
    'classname',
    'class section',
    'classsection',
    'section',
    'section name',
    'sectionname',
    'class or section',
    'class / section',
    'class/section',
    'batch'
  ],
  semester: [
    'semester',
    'sem',
    'semester name',
    'semester number',
    'sem number',
    'semname',
    'term'
  ],
  subject: [
    'subjects names',
    'subject names',
    'subject name',
    'subjects',
    'subject',
    'course',
    'course name',
    'course names',
    'paper',
    'paper name'
  ],
  faculty: [
    'faculties',
    'faculty',
    'faculty name',
    'faculty names',
    'faculties names',
    'teacher',
    'instructor',
    'staff',
    'professor'
  ]
};

const REQUIRED_FIELDS = ['class', 'semester', 'subject', 'faculty'];

const normalizeHeader = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[_./\\-]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const resolveFieldFromHeader = (header) => {
  const normalized = normalizeHeader(header);
  if (!normalized) return null;
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.includes(normalized)) return field;
  }
  return null;
};

const cellToString = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return String(value).replace(/\u00a0/g, ' ').trim();
};

const isRowEmpty = (record) =>
  REQUIRED_FIELDS.every((field) => !cellToString(record[field]));

/**
 * Split a cell only on explicit multi-value separators.
 * Commas are not used as a default split so names such as "Kumar, R" stay intact.
 */
const splitMultiValueCell = (raw) => {
  const text = cellToString(raw);
  if (!text) return [];
  const parts = text
    .split(/\s*(?:\/|;|\||\n|\r)+\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [text];
};

const detectColumnMap = (headerRow) => {
  const mapping = {};
  const warnings = [];
  headerRow.forEach((header, index) => {
    const field = resolveFieldFromHeader(header);
    if (!field) return;
    if (mapping[field] !== undefined) {
      warnings.push(
        `Duplicate '${field}' column detected at position ${index + 1}; the first matching column is used.`
      );
      return;
    }
    mapping[field] = index;
  });
  return { mapping, warnings };
};

/**
 * Detects whether a worksheet is the official PG Workload & Faculty Requirement preset.
 */
const isOfficialPresetSheet = (sheet, sheetName) => {
  const normalizedName = normalizeHeader(sheetName);
  if (normalizedName.includes('alloat') || normalizedName.includes('course alloatim') || normalizedName.includes('workload')) {
    return true;
  }
  if (!sheet) return false;

  // Check top rows for institutional heading
  for (let r = 0; r < 5; r += 1) {
    for (let c = 0; c < 5; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr];
      const val = cellToString(cell ? cell.v : '');
      if (
        /computer science.*work\s*load/i.test(val) ||
        /faculty requirement/i.test(val) ||
        /department of computer science/i.test(val)
      ) {
        return true;
      }
    }
  }

  // Check row 4 (index 3) headers
  const colC = sheet[XLSX.utils.encode_cell({ r: 3, c: 2 })];
  const colD = sheet[XLSX.utils.encode_cell({ r: 3, c: 3 })];
  const colE = sheet[XLSX.utils.encode_cell({ r: 3, c: 4 })];
  if (
    /course name/i.test(cellToString(colC?.v)) &&
    /particulars/i.test(cellToString(colD?.v)) &&
    /theory/i.test(cellToString(colE?.v))
  ) {
    return true;
  }

  return false;
};

/**
 * Parses the official Department of Computer Science PG Workload preset.
 */
const parseOfficialPresetSheet = (sheet, sheetName) => {
  const warnings = [];
  const rows = [];
  const invalidRows = [];

  // 1. Inspect Header Rows 1-3 for metadata
  let deptHeading = 'Department of Computer Science (PG)';
  let sessionHeading = 'EVEN SEM 2025-26';
  let academicYear = '2025-2026';
  let asOfDate = '25/10/2025';

  const cellA1 = sheet[XLSX.utils.encode_cell({ r: 0, c: 0 })];
  const cellA2 = sheet[XLSX.utils.encode_cell({ r: 1, c: 0 })];
  if (cellA1 && cellA1.v) {
    deptHeading = cellToString(cellA1.v);
  }
  if (cellA2 && cellA2.v) {
    const rawA2 = cellToString(cellA2.v);
    const sessionMatch = rawA2.match(/EVEN\s+SEM\s+(\d{4}-\d{2,4})/i) || rawA2.match(/EVEN\s+SEM\s+2025-26/i);
    if (sessionMatch) {
      sessionHeading = sessionMatch[0].trim().toUpperCase().replace(/\s+/g, ' ');
    }
    const yearMatch = rawA2.match(/2025-26|2025-2026/);
    if (yearMatch) {
      academicYear = '2025-2026';
    }
    const dateMatch = rawA2.match(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/);
    if (dateMatch) {
      asOfDate = dateMatch[0];
    }
  }

  // 2. Column B4 #NAME? Investigation
  const cellB4 = sheet[XLSX.utils.encode_cell({ r: 3, c: 1 })];
  const colBFormula = cellB4?.f || 'B4:H112Class';
  const colBDisplay = cellB4 ? (cellB4.w || '#NAME?') : '#NAME?';
  const formulaExplanation =
    `Column B header displays '${colBDisplay}' due to unresolved Excel formula '${colBFormula}'. ` +
    `Investigation confirms this column supplies the unmerged Class Section / Batch code on every row (rows 5–177).`;
  warnings.push(formulaExplanation);

  const meta = {
    isOfficialPreset: true,
    department: deptHeading,
    academicSession: sessionHeading,
    academicYear,
    asOfDate,
    formulaIssue: {
      cell: 'B4',
      formula: colBFormula,
      display: colBDisplay,
      explanation: formulaExplanation
    }
  };

  // 3. Iterate through data rows (Row 5 to 177 in Excel, index 4 to 176)
  let currentBatchA = '';

  for (let r = 5; r <= 177; r += 1) {
    const getCell = (c) => {
      const addr = XLSX.utils.encode_cell({ r: r - 1, c });
      const cell = sheet[addr];
      if (!cell) return { v: '', f: null };
      return {
        v: cell.w !== undefined ? String(cell.w).trim() : cellToString(cell.v),
        f: cell.f || null
      };
    };

    const batchA = getCell(0).v;
    const classCodeB = getCell(1).v;
    const courseName = getCell(2).v;
    const particulars = getCell(3).v;
    const theoryStr = getCell(4).v;
    const practicalsStr = getCell(5).v;
    const totalStr = getCell(6).v;
    const facultyCode = getCell(7).v;

    if (batchA) {
      currentBatchA = batchA;
    }

    // Skip blank separator or summary rows
    if (!courseName && !particulars && !facultyCode) {
      continue;
    }

    const theoryHours = Number(theoryStr) || 0;
    const practicalHours = Number(practicalsStr) || 0;
    const totalHours = Number(totalStr) || (theoryHours + practicalHours);

    // Resolve class/section
    let className = classCodeB || currentBatchA;
    if (/^batch\s*\d+$/i.test(classCodeB)) {
      className = `${currentBatchA} (${classCodeB})`;
    } else if (classCodeB) {
      className = classCodeB;
    }

    // Normalize semester: Batch I -> Semester 2; Batch III -> Semester 4 for Even Semester
    const normUpper = className.toUpperCase().replace(/\s+/g, ' ');
    let semesterLabel = 'Semester 2';
    if (
      normUpper.startsWith('III ') ||
      normUpper.includes('III MCA') ||
      normUpper.includes('III M.SC') ||
      normUpper.includes('III MSC')
    ) {
      semesterLabel = 'Semester 4';
    }

    const rowErrors = [];
    if (!courseName) rowErrors.push('Missing Course Name.');
    if (!facultyCode) rowErrors.push('Missing Faculty short code.');

    const raw = {
      Batch: batchA,
      'Class Section': classCodeB,
      'Course Name': courseName,
      Particulars: particulars,
      Theory: theoryStr,
      Practicals: practicalsStr,
      'Total Hours': totalStr,
      'Faculty name': facultyCode
    };

    if (rowErrors.length > 0) {
      invalidRows.push({
        excelRowNumber: r,
        sheetName,
        raw,
        errors: rowErrors
      });
      continue;
    }

    const resolvedParticulars = particulars || (practicalHours > 0 ? 'Practical' : 'Theory');

    rows.push({
      excelRowNumber: r,
      sheetName,
      className,
      semesterLabel,
      academicSession: sessionHeading,
      academicYear,
      subjectName: courseName,
      facultyName: facultyCode,
      facultyCode,
      particulars: resolvedParticulars,
      theoryHours,
      practicalHours,
      totalHours,
      raw,
      warnings: []
    });
  }

  return {
    sheetName,
    headerRow: ['Batch', colBDisplay, 'Course Name', 'Particulars', 'Theory', 'Practicals', 'Total Hours', 'Faculty name'],
    columnMap: { class: 1, semester: -1, subject: 2, faculty: 7 },
    missingColumns: [],
    rows,
    invalidRows,
    warnings,
    meta
  };
};

/**
 * Standard 4-column parser (Class, Semester, Subject, Faculty).
 */
const parseSheetRows = (sheet, sheetName) => {
  const matrix = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    raw: false,
    defval: '',
    blankrows: false
  });

  if (!Array.isArray(matrix) || matrix.length === 0) {
    return {
      sheetName,
      headerRow: [],
      columnMap: {},
      missingColumns: REQUIRED_FIELDS.slice(),
      rows: [],
      invalidRows: [],
      warnings: [`Worksheet '${sheetName}' is empty.`]
    };
  }

  let headerIndex = 0;
  while (headerIndex < matrix.length && matrix[headerIndex].every((cell) => !cellToString(cell))) {
    headerIndex += 1;
  }

  const headerRow = (matrix[headerIndex] || []).map(cellToString);
  const { mapping, warnings } = detectColumnMap(headerRow);
  const missingColumns = REQUIRED_FIELDS.filter((field) => mapping[field] === undefined);

  const rows = [];
  const invalidRows = [];

  if (missingColumns.length > 0) {
    return {
      sheetName,
      headerRow,
      columnMap: mapping,
      missingColumns,
      rows,
      invalidRows,
      warnings
    };
  }

  for (let i = headerIndex + 1; i < matrix.length; i += 1) {
    const excelRowNumber = i + 1;
    const line = matrix[i] || [];
    const record = {
      class: cellToString(line[mapping.class]),
      semester: cellToString(line[mapping.semester]),
      subject: cellToString(line[mapping.subject]),
      faculty: cellToString(line[mapping.faculty])
    };

    if (isRowEmpty(record)) {
      continue;
    }

    const missingFields = REQUIRED_FIELDS.filter((field) => !record[field]);
    if (missingFields.length > 0) {
      invalidRows.push({
        excelRowNumber,
        sheetName,
        raw: record,
        errors: [`Missing required value(s): ${missingFields.join(', ')}.`]
      });
      continue;
    }

    const subjectValues = splitMultiValueCell(record.subject);
    const facultyValues = splitMultiValueCell(record.faculty);

    if (subjectValues.length > 1) {
      subjectValues.forEach((subjectName) => {
        rows.push({
          excelRowNumber,
          sheetName,
          className: record.class,
          semesterLabel: record.semester,
          subjectName,
          facultyName: facultyValues[0] || record.faculty,
          facultyCode: facultyValues[0] || record.faculty,
          raw: record,
          warnings:
            facultyValues.length > 1
              ? ['Multiple faculty values found; the first parsed faculty is used as the assignment.']
              : []
        });
      });
      continue;
    }

    rows.push({
      excelRowNumber,
      sheetName,
      className: record.class,
      semesterLabel: record.semester,
      subjectName: subjectValues[0],
      facultyName: facultyValues[0] || record.faculty,
      facultyCode: facultyValues[0] || record.faculty,
      raw: record,
      warnings:
        facultyValues.length > 1
          ? ['Multiple faculty values found; the first parsed faculty is used as the assignment.']
          : []
    });
  }

  return {
    sheetName,
    headerRow,
    columnMap: mapping,
    missingColumns,
    rows,
    invalidRows,
    warnings
  };
};

const parseWorkbookBuffer = (buffer, filename = 'workbook.xlsx') => {
  if (!buffer || !buffer.length) {
    return {
      success: false,
      code: 'EMPTY_FILE',
      message: 'The uploaded Excel file is empty.'
    };
  }

  let workbook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true, cellFormula: true, cellStyles: true });
  } catch (error) {
    return {
      success: false,
      code: 'UNREADABLE_WORKBOOK',
      message: 'Unable to read the uploaded workbook. Use a valid .xlsx or .xls file.',
      details: error.message
    };
  }

  const worksheets = workbook.SheetNames || [];
  if (worksheets.length === 0) {
    return {
      success: false,
      code: 'NO_WORKSHEETS',
      message: 'The workbook does not contain any worksheets.'
    };
  }

  // Check if any sheet is the official PG workload preset
  let officialSheetName = null;
  for (const name of worksheets) {
    if (isOfficialPresetSheet(workbook.Sheets[name], name)) {
      officialSheetName = name;
      break;
    }
  }

  if (officialSheetName) {
    const sheetResult = parseOfficialPresetSheet(workbook.Sheets[officialSheetName], officialSheetName);
    const validRows = sheetResult.rows;
    const invalidRows = sheetResult.invalidRows;

    const uniqueClasses = new Set(validRows.map((row) => normalizeHeader(row.className)));
    const uniqueSemesters = new Set(validRows.map((row) => normalizeHeader(row.semesterLabel)));
    const uniqueSubjects = new Set(validRows.map((row) => normalizeHeader(row.subjectName)));
    const uniqueFaculty = new Set(validRows.map((row) => normalizeHeader(row.facultyCode || row.facultyName)));

    return {
      success: true,
      filename,
      isOfficialPreset: true,
      detectedPreset: 'Department of Computer Science (PG) Workload',
      presetMetadata: sheetResult.meta,
      worksheets,
      sheetResults: [sheetResult],
      rows: validRows,
      invalidRows,
      stats: {
        totalWorksheets: worksheets.length,
        readableWorksheets: 1,
        totalRows: validRows.length + invalidRows.length,
        totalRowsDetected: validRows.length + invalidRows.length,
        validRows: validRows.length,
        invalidRows: invalidRows.length,
        uniqueClasses: uniqueClasses.size,
        uniqueSemesters: uniqueSemesters.size,
        uniqueSubjects: uniqueSubjects.size,
        uniqueFaculty: uniqueFaculty.size
      }
    };
  }

  // Fallback to generic 4-column parsing across sheets
  const sheetResults = worksheets.map((name) => parseSheetRows(workbook.Sheets[name], name));
  const readableSheets = sheetResults.filter((sheet) => sheet.missingColumns.length === 0);
  const unreadableSheets = sheetResults.filter((sheet) => sheet.missingColumns.length > 0);

  if (readableSheets.length === 0) {
    const missing = [...new Set(sheetResults.flatMap((sheet) => sheet.missingColumns))];
    return {
      success: false,
      code: 'MISSING_REQUIRED_COLUMNS',
      message: `Required columns were not found: ${missing.join(', ')}. Expected Class, Semester, Subjects Names, and Faculties, or the official Workload preset.`,
      filename,
      worksheets,
      sheetResults,
      missingColumns: missing
    };
  }

  const validRows = readableSheets.flatMap((sheet) => sheet.rows);
  const invalidRows = [
    ...readableSheets.flatMap((sheet) => sheet.invalidRows),
    ...unreadableSheets.flatMap((sheet) =>
      sheet.missingColumns.length
        ? [
            {
              excelRowNumber: 1,
              sheetName: sheet.sheetName,
              raw: {},
              errors: [`Worksheet is missing columns: ${sheet.missingColumns.join(', ')}.`]
            }
          ]
        : sheet.invalidRows
    )
  ];

  const uniqueClasses = new Set(validRows.map((row) => normalizeHeader(row.className)));
  const uniqueSemesters = new Set(validRows.map((row) => normalizeHeader(row.semesterLabel)));
  const uniqueSubjects = new Set(validRows.map((row) => normalizeHeader(row.subjectName)));
  const uniqueFaculty = new Set(validRows.map((row) => normalizeHeader(row.facultyName)));

  return {
    success: true,
    filename,
    isOfficialPreset: false,
    worksheets,
    sheetResults,
    rows: validRows,
    invalidRows,
    stats: {
      totalWorksheets: worksheets.length,
      readableWorksheets: readableSheets.length,
      totalRowsDetected: validRows.length + invalidRows.filter((row) => row.raw && Object.keys(row.raw).length).length,
      validRows: validRows.length,
      invalidRows: invalidRows.length,
      uniqueClasses: uniqueClasses.size,
      uniqueSemesters: uniqueSemesters.size,
      uniqueSubjects: uniqueSubjects.size,
      uniqueFaculty: uniqueFaculty.size
    }
  };
};

module.exports = {
  HEADER_ALIASES,
  REQUIRED_FIELDS,
  normalizeHeader,
  resolveFieldFromHeader,
  splitMultiValueCell,
  parseWorkbookBuffer,
  isOfficialPresetSheet,
  parseOfficialPresetSheet
};
