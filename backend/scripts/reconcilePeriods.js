const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const connectDB = require('../src/config/db');
const Period = require('../src/models/Period');

const reconcilePeriods = async () => {
  try {
    await connectDB();
    console.log('Connected to MongoDB. Target DB:', mongoose.connection.name);

    const requiredPeriods = [
      { periodNumber: 'P1', startTime: '9:00 AM', endTime: '9:50 AM', order: 1, status: 'ACTIVE' },
      { periodNumber: 'P2', startTime: '10:00 AM', endTime: '10:50 AM', order: 2, status: 'ACTIVE' },
      { periodNumber: 'P3', startTime: '11:00 AM', endTime: '11:50 AM', order: 3, status: 'ACTIVE' },
      { periodNumber: 'P4', startTime: '12:00 PM', endTime: '12:50 PM', order: 4, status: 'ACTIVE' },
      { periodNumber: 'P5', startTime: '1:40 PM', endTime: '2:30 PM', order: 5, status: 'ACTIVE' },
      { periodNumber: 'P6', startTime: '2:40 PM', endTime: '3:30 PM', order: 6, status: 'ACTIVE' },
      { periodNumber: 'P7', startTime: '3:40 PM', endTime: '4:30 PM', order: 7, status: 'ACTIVE' }
    ];

    console.log('Reconciling institutional period records in database...');
    for (const p of requiredPeriods) {
      const doc = await Period.findOneAndUpdate(
        { periodNumber: p.periodNumber },
        { $set: { startTime: p.startTime, endTime: p.endTime, order: p.order, status: p.status } },
        { upsert: true, new: true }
      );
      console.log(`[OK] Period ${doc.periodNumber}: ${doc.startTime} - ${doc.endTime} (order ${doc.order}, status ${doc.status})`);
    }

    // Deactivate periods outside P1-P7
    const deactivated = await Period.updateMany(
      { periodNumber: { $nin: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'] } },
      { $set: { status: 'INACTIVE' } }
    );
    if (deactivated.modifiedCount > 0) {
      console.log(`Deactivated ${deactivated.modifiedCount} periods outside P1-P7.`);
    }

    const allPeriods = await Period.find({ status: 'ACTIVE' }).sort({ order: 1 }).lean();
    console.log('\nFinal Active Periods in', mongoose.connection.name, ':');
    allPeriods.forEach((p) => {
      console.log(`  ${p.periodNumber}: ${p.startTime} - ${p.endTime} (order ${p.order}) [ID: ${p._id}]`);
    });

    await mongoose.connection.close();
    console.log('Reconciliation complete.');
    process.exit(0);
  } catch (err) {
    console.error('Period reconciliation error:', err);
    process.exit(1);
  }
};

reconcilePeriods();
