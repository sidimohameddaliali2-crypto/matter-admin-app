import mongoose from 'mongoose';
import User from './models/User.js';
import dotenv from 'dotenv';

dotenv.config();

const createAdminUser = async () => {
  try {
    const password = process.env.MATTER_ADMIN_PASSWORD;
    if (!password?.trim()) {
      console.error('MATTER_ADMIN_PASSWORD must be supplied before provisioning.');
      process.exitCode = 1;
      return;
    }

    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/matter-delivery');
    console.log('Connected to MongoDB');

    const existingAdmin = await User.findOne({ email: 'admin@matter.com' });
    if (existingAdmin) {
      console.log('Admin user already exists');
      process.exit(0);
    }

    const admin = await User.create({
      email: 'admin@matter.com',
      password,
      role: 'admin',
      profile: {
        firstName: 'Admin',
        lastName: 'User',
        phone: '+1234567890',
        status: 'available'
      }
    });

    console.log('✅ Admin user created successfully:');

    process.exit(0);
  } catch {
    console.error('Admin provisioning failed.');
    process.exit(1);
  }
};

createAdminUser();