
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import MenuSelectionRecord from '../models/MenuSelectionRecord.js';
import WeeklyMenu from '../models/WeeklyMenu.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const RECORD_IDS_TO_DELETE = [
  '6aaa73b217328210bb03e6bf',
  '6aad2c8e4b64d93a48c3dd2a',
  '6a75cc1f037ee5cc5bd2a795'
];

const run = async () => {
  try {
    console.log('Connecting to MongoDB...');
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✓ Connected to MongoDB\n');

    for (const id of RECORD_IDS_TO_DELETE) {
      const record = await MenuSelectionRecord.findById(id).lean();
      if (!record) {
        console.log(`⚠ Record ${id} not found (already deleted?) — skipping.`);
        continue;
      }

      console.log(`Deleting record ${id} (email: ${record.email}, ${record.selectedMeals?.length || 0} meal(s), weeklyMenuId: ${record.weeklyMenuId})...`);
      await MenuSelectionRecord.deleteOne({ _id: id });

      const selectionTotal = await MenuSelectionRecord.countDocuments({ weeklyMenuId: record.weeklyMenuId });
      await WeeklyMenu.findByIdAndUpdate(record.weeklyMenuId, { $set: { selectionCount: selectionTotal } });
      console.log(`  ✓ Deleted. Menu ${record.weeklyMenuId} selectionCount updated to ${selectionTotal}.`);
    }

    console.log('\n✓ Cleanup complete.');
    process.exit(0);
  } catch (error) {
    console.error('✗ Cleanup failed:', error);
    process.exit(1);
  }
};

run();
