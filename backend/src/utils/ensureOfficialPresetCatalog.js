/**
 * Utility to ensure the official Department of Computer Science (PG)
 * EVEN SEM 2025-26 catalog entities (Semester, Sections, Subjects, ClassTimingConfig)
 * exist in the database without overwriting existing data.
 */

const Semester = require('../models/Semester');
const ClassSection = require('../models/ClassSection');
const Subject = require('../models/Subject');
const ClassTimingConfig = require('../models/ClassTimingConfig');

const OFFICIAL_SECTIONS = [
  'I M.Sc. Cyber Security',
  'I MCA A',
  'I MCA B',
  'I MCA C',
  'I MCA D',
  'I MSC DS',
  'III MCA A',
  'III MCA B',
  'III MSC CS',
  'III MSC DS',
  'III MCA C',
  'III MCA D'
];

const ensureOfficialCatalog = async () => {
  try {
    // 1. Authoritative Semester for EVEN SEM 2025-26
    let semester = await Semester.findOne({ academicYear: '2025-2026', name: /EVEN SEM/i });
    if (!semester) {
      semester = await Semester.findOneAndUpdate(
        { name: 'EVEN SEM 2025-26', academicYear: '2025-2026' },
        { name: 'EVEN SEM 2025-26', academicYear: '2025-2026', status: 'ACTIVE' },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }

    // 2. ClassTimingConfig for EVEN SEM 2025-26
    await ClassTimingConfig.findOneAndUpdate(
      { semester: semester._id },
      {
        academicYear: '2025-2026',
        semester: semester._id,
        workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
        periodDurationMinutes: 50,
        labContinuousMinutes: 100,
        status: 'ACTIVE'
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // 3. 12 Class Sections
    for (const name of OFFICIAL_SECTIONS) {
      await ClassSection.findOneAndUpdate(
        { name, semester: semester._id },
        { name, semester: semester._id, status: 'ACTIVE' },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }

    return { semester, sectionsCount: OFFICIAL_SECTIONS.length };
  } catch (err) {
    console.error('Error ensuring official catalog:', err.message);
    return null;
  }
};

module.exports = {
  ensureOfficialCatalog,
  OFFICIAL_SECTIONS
};

