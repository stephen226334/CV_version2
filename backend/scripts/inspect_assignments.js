const mongoose = require('mongoose');
const path = require('path');

async function inspectAssignments() {
  await mongoose.connect('mongodb://127.0.0.1:27017/CSV2');
  require(path.join(__dirname, '../src/models/Faculty'));
  require(path.join(__dirname, '../src/models/Subject'));
  require(path.join(__dirname, '../src/models/ClassSection'));
  require(path.join(__dirname, '../src/models/Semester'));
  const FacultyAssignment = require(path.join(__dirname, '../src/models/FacultyAssignment'));

  const assignments = await FacultyAssignment.find({ status: 'ACTIVE' })
    .populate('faculty', 'fullName')
    .populate('subject', 'name code')
    .populate('section', 'name')
    .populate('semester', 'name academicYear')
    .populate('combinedSections', 'name');

  console.log('Total active assignments in CSV2:', assignments.length);
  assignments.forEach((a, i) => {
    console.log(
      `${i + 1}. Faculty: "${a.faculty?.fullName}" | Subject: "${a.subject?.code} - ${a.subject?.name}" | Section: "${a.section?.name}" | Sem: "${a.semester?.name}" (${a.semester?.academicYear}) | Combined: ${a.isCombinedClass} [${(a.combinedSections || []).map(s => s.name).join(', ')}]`
    );
  });

  await mongoose.disconnect();
}

inspectAssignments().catch(console.error);
