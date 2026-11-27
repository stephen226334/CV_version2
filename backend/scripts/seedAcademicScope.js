const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const Semester = require('../src/models/Semester');
const ClassSection = require('../src/models/ClassSection');
const Faculty = require('../src/models/Faculty');
const Subject = require('../src/models/Subject');
const Classroom = require('../src/models/Classroom');
const Lab = require('../src/models/Lab');
const Period = require('../src/models/Period');
const FacultyAssignment = require('../src/models/FacultyAssignment');

async function seedAcademicData() {
  await connectDB();
  console.log('Seeding reference academic scope for Semester 1 (2026-2027)...');

  // 1. Periods P1 to P7
  const periodsData = [
    { periodNumber: 'P1', startTime: '9:00 AM', endTime: '9:50 AM', order: 1, type: 'TEACHING' },
    { periodNumber: 'P2', startTime: '10:00 AM', endTime: '10:50 AM', order: 2, type: 'TEACHING' },
    { periodNumber: 'P3', startTime: '11:00 AM', endTime: '11:50 AM', order: 3, type: 'TEACHING' },
    { periodNumber: 'P4', startTime: '12:00 PM', endTime: '12:50 PM', order: 4, type: 'TEACHING' },
    { periodNumber: 'P5', startTime: '1:40 PM', endTime: '2:30 PM', order: 5, type: 'TEACHING' },
    { periodNumber: 'P6', startTime: '2:40 PM', endTime: '3:30 PM', order: 6, type: 'TEACHING' },
    { periodNumber: 'P7', startTime: '3:40 PM', endTime: '4:30 PM', order: 7, type: 'TEACHING' }
  ];

  for (const p of periodsData) {
    await Period.findOneAndUpdate(
      { periodNumber: p.periodNumber },
      { ...p, status: 'ACTIVE' },
      { upsert: true, new: true }
    );
  }
  console.log('Periods P1-P8 verified.');

  // 2. Classrooms & Labs
  await Classroom.findOneAndUpdate(
    { roomNumber: 'R101' },
    { roomNumber: 'R101', capacity: 60, status: 'AVAILABLE' },
    { upsert: true }
  );
  await Classroom.findOneAndUpdate(
    { roomNumber: 'R102' },
    { roomNumber: 'R102', capacity: 60, status: 'AVAILABLE' },
    { upsert: true }
  );
  await Lab.findOneAndUpdate(
    { labNumber: 'Lab 1' },
    { labNumber: 'Lab 1', labName: 'Operating Systems & Systems Lab', capacity: 60, status: 'AVAILABLE' },
    { upsert: true }
  );
  await Lab.findOneAndUpdate(
    { labNumber: 'Lab 2' },
    { labNumber: 'Lab 2', labName: 'Data Analytics & Computing Lab', capacity: 60, status: 'AVAILABLE' },
    { upsert: true }
  );
  console.log('Venues verified.');

  // 3. Semester 1 (2026-2027)
  const semester = await Semester.findOneAndUpdate(
    { name: 'Semester 1', academicYear: '2026-2027' },
    { name: 'Semester 1', academicYear: '2026-2027', status: 'ACTIVE' },
    { upsert: true, new: true }
  );

  // 4. Sections MCA A, MCA B, Computer Science (CS), Data Science (DS)
  const sectionMcaA = await ClassSection.findOneAndUpdate(
    { name: 'MCA A', semester: semester._id },
    { name: 'MCA A', semester: semester._id, capacity: 60, status: 'ACTIVE' },
    { upsert: true, new: true }
  );
  const sectionMcaB = await ClassSection.findOneAndUpdate(
    { name: 'MCA B', semester: semester._id },
    { name: 'MCA B', semester: semester._id, capacity: 60, status: 'ACTIVE' },
    { upsert: true, new: true }
  );
  const sectionCS = await ClassSection.findOneAndUpdate(
    { name: 'Computer Science (CS)', semester: semester._id },
    { name: 'Computer Science (CS)', semester: semester._id, capacity: 60, status: 'ACTIVE' },
    { upsert: true, new: true }
  );
  const sectionDS = await ClassSection.findOneAndUpdate(
    { name: 'Data Science (DS)', semester: semester._id },
    { name: 'Data Science (DS)', semester: semester._id, capacity: 60, status: 'ACTIVE' },
    { upsert: true, new: true }
  );
  console.log('Class sections created/verified:', [sectionMcaA.name, sectionMcaB.name, sectionCS.name, sectionDS.name]);

  // 5. Existing Faculty lookup & assignment
  const facKumar = await Faculty.findOneAndUpdate(
    { officialEmail: 'kumar@campussynq.com' },
    { fullName: 'Dr. A. Kumar', status: 'ACTIVE' },
    { new: true }
  );
  const facMehta = await Faculty.findOneAndUpdate(
    { officialEmail: 's@campussynq.com' },
    { fullName: 'Dr. R. Mehta', status: 'ACTIVE' },
    { new: true }
  );
  const facIyer = await Faculty.findOneAndUpdate(
    { officialEmail: 'n@campussynq.com' },
    { fullName: 'Dr. S. Iyer', status: 'ACTIVE' },
    { new: true }
  );
  const facSingh = await Faculty.findOneAndUpdate(
    { officialEmail: 'dr@campussynq.com' },
    { fullName: 'Ms. P. Singh', status: 'ACTIVE' },
    { new: true }
  );
  const facNair = await Faculty.findOneAndUpdate(
    { officialEmail: 'vinothina@campussynq.com' },
    { fullName: 'Ms. K. Nair', status: 'ACTIVE' },
    { new: true }
  );
  console.log('Faculty verified:', [facKumar.fullName, facMehta.fullName, facIyer.fullName, facSingh.fullName, facNair.fullName]);

  // 6. Subjects for Semester 1
  const subDBMS = await Subject.findOneAndUpdate(
    { code: 'MCA-101' },
    { name: 'DBMS', code: 'MCA-101', semester: semester._id, credits: 4, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 4, status: 'ACTIVE' },
    { upsert: true, new: true }
  );
  const subDAA = await Subject.findOneAndUpdate(
    { code: 'MCA-102' },
    { name: 'DAA', code: 'MCA-102', semester: semester._id, credits: 4, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 4, status: 'ACTIVE' },
    { upsert: true, new: true }
  );
  const subCN = await Subject.findOneAndUpdate(
    { code: 'MCA-103' },
    { name: 'Computer Networks', code: 'MCA-103', semester: semester._id, credits: 3, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 3, status: 'ACTIVE' },
    { upsert: true, new: true }
  );
  const subOSLab = await Subject.findOneAndUpdate(
    { code: 'MCA-104L' },
    { name: 'Operating Systems Lab', code: 'MCA-104L', semester: semester._id, credits: 4, subjectType: 'Practical', requiredVenueType: 'Lab', weeklySessions: 4, status: 'ACTIVE' },
    { upsert: true, new: true }
  );
  const subWeb = await Subject.findOneAndUpdate(
    { code: 'MCA-105' },
    { name: 'Web Technologies', code: 'MCA-105', semester: semester._id, credits: 3, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 3, status: 'ACTIVE' },
    { upsert: true, new: true }
  );
  console.log('Subjects verified.');

  // 7. Faculty Assignments for MCA A
  const mcaAAssignments = [
    { subject: subDBMS._id, faculty: facKumar._id, credits: 4, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 4, isCombinedClass: false },
    { subject: subDAA._id, faculty: facMehta._id, credits: 4, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 4, isCombinedClass: false },
    { subject: subCN._id, faculty: facIyer._id, credits: 3, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 3, isCombinedClass: false },
    { subject: subOSLab._id, faculty: facSingh._id, credits: 4, subjectType: 'Practical', requiredVenueType: 'Lab', weeklySessions: 4, isCombinedClass: true, combinedSections: [sectionMcaB._id] },
    { subject: subWeb._id, faculty: facNair._id, credits: 3, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 3, isCombinedClass: false }
  ];

  for (const a of mcaAAssignments) {
    await FacultyAssignment.findOneAndUpdate(
      { semester: semester._id, section: sectionMcaA._id, subject: a.subject },
      { ...a, semester: semester._id, section: sectionMcaA._id, status: 'ACTIVE' },
      { upsert: true }
    );
  }

  // 8. Faculty Assignments for MCA B
  const mcaBAssignments = [
    { subject: subDBMS._id, faculty: facKumar._id, credits: 4, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 4, isCombinedClass: false },
    { subject: subDAA._id, faculty: facMehta._id, credits: 4, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 4, isCombinedClass: false },
    { subject: subCN._id, faculty: facIyer._id, credits: 3, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 3, isCombinedClass: false },
    { subject: subOSLab._id, faculty: facSingh._id, credits: 4, subjectType: 'Practical', requiredVenueType: 'Lab', weeklySessions: 4, isCombinedClass: true, combinedSections: [sectionMcaA._id] },
    { subject: subWeb._id, faculty: facNair._id, credits: 3, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 3, isCombinedClass: false }
  ];

  for (const a of mcaBAssignments) {
    await FacultyAssignment.findOneAndUpdate(
      { semester: semester._id, section: sectionMcaB._id, subject: a.subject },
      { ...a, semester: semester._id, section: sectionMcaB._id, status: 'ACTIVE' },
      { upsert: true }
    );
  }

  // 9. Faculty Assignments for CS
  const csAssignments = [
    { subject: subDBMS._id, faculty: facKumar._id, credits: 4, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 4, isCombinedClass: false },
    { subject: subDAA._id, faculty: facMehta._id, credits: 4, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 4, isCombinedClass: false },
    { subject: subCN._id, faculty: facIyer._id, credits: 3, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 3, isCombinedClass: false },
    { subject: subOSLab._id, faculty: facSingh._id, credits: 4, subjectType: 'Practical', requiredVenueType: 'Lab', weeklySessions: 4, isCombinedClass: false },
    { subject: subWeb._id, faculty: facNair._id, credits: 3, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 3, isCombinedClass: false }
  ];

  for (const a of csAssignments) {
    await FacultyAssignment.findOneAndUpdate(
      { semester: semester._id, section: sectionCS._id, subject: a.subject },
      { ...a, semester: semester._id, section: sectionCS._id, status: 'ACTIVE' },
      { upsert: true }
    );
  }

  // 10. Faculty Assignments for DS
  const dsAssignments = [
    { subject: subDBMS._id, faculty: facKumar._id, credits: 4, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 4, isCombinedClass: false },
    { subject: subDAA._id, faculty: facMehta._id, credits: 4, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 4, isCombinedClass: false },
    { subject: subCN._id, faculty: facIyer._id, credits: 3, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 3, isCombinedClass: false },
    { subject: subOSLab._id, faculty: facSingh._id, credits: 4, subjectType: 'Practical', requiredVenueType: 'Lab', weeklySessions: 4, isCombinedClass: false },
    { subject: subWeb._id, faculty: facNair._id, credits: 3, subjectType: 'Theory', requiredVenueType: 'Classroom', weeklySessions: 3, isCombinedClass: false }
  ];

  for (const a of dsAssignments) {
    await FacultyAssignment.findOneAndUpdate(
      { semester: semester._id, section: sectionDS._id, subject: a.subject },
      { ...a, semester: semester._id, section: sectionDS._id, status: 'ACTIVE' },
      { upsert: true }
    );
  }

  console.log('Academic scope seeded successfully for Semester 1: MCA A, MCA B, CS, DS.');
  await mongoose.disconnect();
}

seedAcademicData().catch(err => {
  console.error('Seeding failed:', err);
  process.exit(1);
});
