const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const connectDB = require('../src/config/db');
const Period = require('../src/models/Period');

async function reconcileTimingConfigs() {
  try {
    await connectDB();
    console.log('Connected to MongoDB. Target DB:', mongoose.connection.name);

    const [p1, p7] = await Promise.all([
      Period.findOne({ periodNumber: 'P1', status: 'ACTIVE' }),
      Period.findOne({ periodNumber: 'P7', status: 'ACTIVE' })
    ]);

    const collection = mongoose.connection.collection('classTimingConfigs');
    const existingConfigs = await collection.find({}).toArray();
    console.log(`Found ${existingConfigs.length} classTimingConfigs documents.`);

    for (const cfg of existingConfigs) {
      console.log(`Updating config ${cfg._id} for semester ${cfg.semester}, section ${cfg.section}...`);
      await collection.updateOne(
        { _id: cfg._id },
        {
          $set: {
            startTime: '9:00 AM',
            endTime: '4:30 PM',
            startPeriod: p1 ? p1._id : cfg.startPeriod,
            endPeriod: p7 ? p7._id : cfg.endPeriod,
            workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
            windowMinutes: 450,
            targetTeachingHours: 6,
            targetTeachingMinutes: 360,
            effectiveTeachingMinutes: 400,
            totalBreakMinutes: 50,
            breakIntervals: [
              {
                name: 'Lunch Break',
                startTime: '12:50 PM',
                endTime: '1:40 PM',
                durationMinutes: 50
              }
            ]
          }
        }
      );
      console.log(`[OK] Config ${cfg._id} updated to 9:00 AM - 4:30 PM (P1-P7, Mon-Sat).`);
    }

    const updated = await collection.find({}).toArray();
    console.log('\nUpdated configs:');
    updated.forEach((c) => {
      console.log(`ID: ${c._id} | Time: ${c.startTime} - ${c.endTime} | Days: ${c.workingDays.join(', ')}`);
    });

    await mongoose.connection.close();
    console.log('ClassTimingConfig reconciliation complete.');
    process.exit(0);
  } catch (err) {
    console.error('Reconciliation error:', err);
    process.exit(1);
  }
}

reconcileTimingConfigs();
