import mongoose from 'mongoose';
import { installActivityDatabase } from './activityDatabase.js';
import { recordActivity } from './activityStore.js';

installActivityDatabase(mongoose, recordActivity);
