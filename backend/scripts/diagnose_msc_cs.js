const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

require('../src/models/Faculty');
require('../src/models/Subject');
require('../src/models/ClassSection');
require('../src/models/Semester');
require('../src/models/Classroom');
require('../src/models/Lab');
const Period = require('../src/models/Period');
const FacultyAssignment = require('../src/models/FacultyAssignment');
const Classroom = require('../src/models/Classroom');
const Lab = require('../src/models/Lab');
const { calculateSessionRequirements } = require('../src/services/academicRulesService');

async function diagnose() {
  await mongoose.connect(process.env.MONGODB_URI);
  const mscCsId = '6ac48cf224aa6d7e246b3ef5';
  const query = {
    $or: [{ section: mscCsId }, { combinedSections: mscCsId }],
    status: 'ACTIVE'
  };
  const assigns = await FacultyAssignment.find(query).populate('subject').populate('faculty');
  
  console.log('MSc CS has', assigns.length, 'active assignments:');
  let totalPeriodsNeeded = 0;
  let totalLabPeriodsNeeded = 0;
  let totalTheoryPeriodsNeeded = 0;
  let labSessionsCount = 0;

  assigns.forEach((a, i) => {
    const rules = calculateSessionRequirements({
      credits: a.credits || a.subject?.credits,
      subjectType: a.subjectType || a.subject?.subjectType,
      customVenueType: a.requiredVenueType
    });
    console.log(
      `${i+1}. [${a._id}] Created: ${a.createdAt} | ${a.subject?.code} - ${a.subject?.name} | Credits: ${rules.credits} | Type: ${rules.subjectType} | IsLab: ${rules.isLab} | WeeklySessions: ${rules.weeklySessions} | PeriodsPerSession: ${rules.periodsPerSession} | TotalWeeklyPeriods: ${rules.totalWeeklyPeriods} | Venue: ${rules.requiredVenueType} | Faculty: ${a.faculty?.fullName}`
    );
    totalPeriodsNeeded += rules.totalWeeklyPeriods;
    if (rules.isLab) {
      totalLabPeriodsNeeded += rules.totalWeeklyPeriods;
      labSessionsCount += rules.weeklySessions;
    } else {
      totalTheoryPeriodsNeeded += rules.totalWeeklyPeriods;
    }
  });
  
  console.log('\nTOTAL PERIODS NEEDED:', totalPeriodsNeeded);
  console.log('  Theory Periods:', totalTheoryPeriodsNeeded);
  console.log('  Lab Periods:', totalLabPeriodsNeeded, `(${labSessionsCount} lab sessions of 2 periods each)`);
  
  const periods = await Period.find({}).sort({ periodNumber: 1 });
  console.log('\nPeriods available per day:', periods.length);
  periods.forEach(p => console.log(`  ${p.periodNumber}: ${p.startTime} - ${p.endTime} (order ${p.order})`));
  
  // Also check MCA C
  const mcaCId = '6ac48d4824aa6d7e246b3f27';
  const mcaAssigns = await FacultyAssignment.find({
    $or: [{ section: mcaCId }, { combinedSections: mcaCId }],
    status: 'ACTIVE'
  }).populate('subject').populate('faculty');
  console.log('\n--- MCA C has', mcaAssigns.length, 'active assignments:');
  let mcaTotal = 0;
  mcaAssigns.forEach((a, i) => {
    const rules = calculateSessionRequirements({
      credits: a.credits || a.subject?.credits,
      subjectType: a.subjectType || a.subject?.subjectType,
      customVenueType: a.requiredVenueType
    });
    console.log(`  ${i+1}. ${a.subject?.code} - ${a.subject?.name} | Credits: ${rules.credits} | Type: ${rules.subjectType} | Periods: ${rules.totalWeeklyPeriods} | Faculty: ${a.faculty?.fullName}`);
    mcaTotal += rules.totalWeeklyPeriods;
  });
  console.log('  TOTAL PERIODS FOR MCA C:', mcaTotal);

  const { generateTimetableForSection } = require('../src/services/timetableGeneratorService');
  console.log('\nTesting generateTimetableForSection on MCA C...');
  const mcaRes = await generateTimetableForSection({
    semesterId: '6ac48c5a24aa6d7e246b3eb8',
    sectionId: mcaCId,
    savedTimetables: []
  });
  console.log('MCA C generation result: success =', mcaRes.success, 'total entries =', mcaRes.draftEntries?.length);
  if (!mcaRes.success) {
    console.log('Reason:', mcaRes.reason, 'Code:', mcaRes.code);
  }

  await mongoose.disconnect();
}

diagnose().catch(console.error);
