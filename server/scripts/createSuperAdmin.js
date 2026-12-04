import mongoose from 'mongoose';
import User from '../models/User.js';

const createSuperAdmin = async () => {
  try {
    const password = process.env.MATTER_SUPER_ADMIN_PASSWORD;
    if (!password?.trim()) {
      console.error('MATTER_SUPER_ADMIN_PASSWORD must be supplied before provisioning.');
      process.exitCode = 1;
      return;
    }

    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/matter-delivery');
    
    const superAdmin = new User({
      email: 'superadmin@matter.com',
      password,
      role: 'super_admin',
      profile: {
        firstName: 'Super',
        lastName: 'Admin',
        phone: '+1234567890'
      },
      isActive: true
    });

    await superAdmin.save();
    console.log('Super admin created successfully:', superAdmin.email);
    process.exit(0);
  } catch {
    console.error('Super admin provisioning failed.');
    process.exit(1);
  }
};

createSuperAdmin();