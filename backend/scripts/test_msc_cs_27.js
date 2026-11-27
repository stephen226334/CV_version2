const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const { generateTimetableForSection } = require('../src/services/timetableGeneratorService');
const FacultyAssignment = require('../src/models/FacultyAssignment');

async function testSubset() {
  await mongoose.connect(process.env.MONGODB_URI);
  const mscCsId = '6ac48cf224aa6d7e246b3ef5';
  
  // Deactivate 3 extra assignments temporarily to test 6 subjects (27 periods)
  await FacultyAssignment.updateMany(
    { _id: { $in: ['6ad8e6f0216221e2f4202105', '6ad8e6fe216221e2f4202114', '6ad8e77c216221e2f4202159'] } },
    { status: 'INACTIVE' }
  );
  
  console.log('Generating timetable for MSc CS with 6 subjects (27 periods)...');
  const res = await generateTimetableForSection({
    semesterId: '6ac48c5a24aa6d7e246b3eb8',
    sectionId: mscCsId,
    savedTimetables: []
  });
  
  console.log('Result: success =', res.success, 'total entries =', res.draftEntries?.length);
  if (!res.success) {
    console.log('Reason:', res.reason, 'Code:', res.code);
  } else {
    console.log('Sample entries:');
    res.draftEntries.slice(0, 8).forEach(e => {
      console.log(' ', e.day, e.period?.periodNumber || e.period, '|', e.subject?.name, '|', e.faculty?.fullName, '|', e.roomDetails?.roomNumber);
    });
  }
  
  // Reactivate them immediately
  await FacultyAssignment.updateMany(
    { _id: { $in: ['6ad8e6f0216221e2f4202105', '6ad8e6fe216221e2f4202114', '6ad8e77c216221e2f4202159'] } },
    { status: 'ACTIVE' }
  );
  
  await mongoose.disconnect();
}

testSubset().catch(console.error);
