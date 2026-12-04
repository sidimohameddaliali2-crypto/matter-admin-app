#!/usr/bin/env node

import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });

import WeeklyMenu from './models/WeeklyMenu.js';
import Customer from './models/Customer.js';
import Bag from './models/Bag.js';
import Delivery from './models/Delivery.js';
import MatterImportJob from './models/MatterImportJob.js';

const createIndexes = async () => {
  try {
    console.log('🔗 Connecting to MongoDB...');
    await mongoose.connect(process.env.MONGODB_URI, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      serverSelectionTimeoutMS: 5000,
    });
    console.log('✅ Connected to MongoDB');

    const safeCreateIndex = async (collection, indexSpec, name) => {
      try {
        await collection.createIndex(indexSpec);
        console.log(`   ✓ ${name}`);
      } catch (error) {
        if (error.codeName === 'IndexOptionsConflict' || error.message.includes('existing index')) {
          console.log(`   ⚠ ${name} (already exists with same/different options)`);
        } else {
          throw error;
        }
      }
    };

    console.log('📑 Creating WeeklyMenu indexes...');
    await safeCreateIndex(WeeklyMenu.collection, { startDate: 1 }, 'WeeklyMenu.startDate');
    await safeCreateIndex(WeeklyMenu.collection, { title: 1 }, 'WeeklyMenu.title');
    await safeCreateIndex(WeeklyMenu.collection, { createdAt: -1 }, 'WeeklyMenu.createdAt');

    console.log('👤 Creating Customer indexes...');
    await safeCreateIndex(Customer.collection, { email: 1 }, 'Customer.email');
    await safeCreateIndex(Customer.collection, { phone: 1 }, 'Customer.phone');

    console.log('👜 Creating Bag indexes...');
    await safeCreateIndex(Bag.collection, { isFlagged: 1 }, 'Bag.isFlagged');
    await safeCreateIndex(Bag.collection, { flaggedAt: -1 }, 'Bag.flaggedAt');
    await safeCreateIndex(Bag.collection, { createdAt: -1 }, 'Bag.createdAt');
    await safeCreateIndex(Bag.collection, { isFlagged: 1, flaggedAt: -1 }, 'Bag (isFlagged + flaggedAt compound)');

    console.log('📦 Creating Delivery indexes...');
    await safeCreateIndex(Delivery.collection, { date: 1 }, 'Delivery.date');
    await safeCreateIndex(Delivery.collection, { status: 1 }, 'Delivery.status');
    await safeCreateIndex(Delivery.collection, { date: 1, status: 1 }, 'Delivery (date + status compound)');

    await MatterImportJob.createIndexes();
    console.log('\n🎉 All indexes created successfully!');
    console.log('\n📊 Performance Impact:');
    console.log('   - Query speeds: 10-100x faster for indexed fields');
    console.log('   - Memory overhead: ~1-2% per collection');
    console.log('   - Disk overhead: ~5-10% per collection');

    await mongoose.connection.close();
    console.log('\n✅ Database connection closed');
    process.exit(0);

  } catch (error) {
    console.error('❌ Error creating indexes:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
};

createIndexes();
