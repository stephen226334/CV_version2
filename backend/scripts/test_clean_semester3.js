const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const { generateGlobalPlanForScope } = require('../src/services/timetableGeneratorService');
const FacultyAssignment = require('../src/models/FacultyAssignment');

async function testClean() {
  await mongoose.connect(process.env.MONGODB_URI);
  const semesterId = '6ac48c5a24aa6d7e246b3eb8';
  
  // Set the 3 extra rows to INACTIVE
  await FacultyAssignment.updateMany(
    { _id: { $in: ['6ad8e6f0216221e2f4202105', '6ad8e6fe216221e2f4202114', '6ad8e77c216221e2f4202159'] } },
    { status: 'INACTIVE' }
  );

  console.log('Testing generateGlobalPlanForScope on semester III...');
  const res = await generateGlobalPlanForScope({
    semesterId,
    orderedSectionIds: ['6ac48cf224aa6d7e246b3ef5', '6ac48d0224aa6d7e246b3eff', '6ac48d4824aa6d7e246b3f27'],
    academicYear: '2025-2027'
  });
  console.log('Global plan success:', res.success);
  if (res.success) {
    for (const secId in res.coordinatedPlans) {
      const plan = res.coordinatedPlans[secId];
      console.log('  Section:', plan.section?.name, '| Status:', plan.status, '| Entries:', plan.draftEntries?.length, '| Unconfigured:', plan.unconfigured);
    }
  } else {
    console.log('Reason:', res.reason, 'Code:', res.code);
  }
  await mongoose.disconnect();
}
testClean().catch(console.error);
