import express from 'express';
import User, { getDefaultPermissions, effectivePermissions } from '../models/User.js';
import { protect, authorize, admin, superAdmin } from '../middleware/auth.js';
import Vehicle from '../models/Vehicle.js';
import { withFleetAssignmentWrite } from '../services/fleetAssignmentGuard.js';
import { fleetError, fleetRoster, legacyFleetConflict, trackerAlias } from '../services/fleetDispatch.js';

const withEffectivePermissions = (user) => {
  if (!user) return user;
  const obj = typeof user.toObject === 'function' ? user.toObject() : { ...user };
  obj.permissions = effectivePermissions(obj);
  return obj;
};

const router = express.Router();

router.use(protect);

router.get('/me/dashboard-layout', async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('dashboardLayout');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({
      dashboardLayout: user.dashboardLayout || null
    });
  } catch (error) {
    console.error('Get dashboard layout error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/me/dashboard-layout', async (req, res) => {
  try {
    const { dashboardLayout } = req.body;

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    user.dashboardLayout = dashboardLayout || null;
    await user.save();

    res.json({
      message: 'Dashboard layout saved',
      dashboardLayout: user.dashboardLayout
    });
  } catch (error) {
    console.error('Save dashboard layout error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/', authorize(['super_admin', 'admin']), async (req, res) => {
  try {
    const { role, search, page = 1, limit = 10 } = req.query;
    
    let query = {};
    
    if (role && role !== 'all') {
      query.role = role;
    }
    
    if (search) {
      query.$or = [
        { 'profile.firstName': { $regex: search, $options: 'i' } },
        { 'profile.lastName': { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } }
      ];
    }

    const users = await User.find(query)
      .select('-password')
      .populate('createdBy', 'profile firstName lastName')
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .lean();

    const total = await User.countDocuments(query);

    res.json({
      users: users.map(withEffectivePermissions),
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const user = await User.findById(req.params.id)
      .select('-password')
      .populate('createdBy', 'profile firstName lastName');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (req.user.role !== 'super_admin' && req.user.role !== 'admin' && req.user.id !== req.params.id) {
      return res.status(403).json({ message: 'Access denied' });
    }

    res.json(withEffectivePermissions(user));
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.post('/', authorize(['super_admin', 'admin']), async (req, res) => {
  try {
    const { 
      email, 
      password, 
      firstName, 
      lastName, 
      phone, 
      role, 
      department, 
      position,
      permissions,
      isActive = true 
    } = req.body;

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: 'User already exists with this email' });
    }

    if (role === 'super_admin' && req.user.role !== 'super_admin') {
      return res.status(403).json({ message: 'Only super admin can create super admin users' });
    }

    const user = new User({
      email,
      password,
      role: role || 'viewer',
      profile: {
        firstName,
        lastName,
        phone,
        department,
        position
      },
      permissions: permissions || getDefaultPermissions(role),
      permissionsConfigured: !!permissions,
      isActive,
      createdBy: req.user.id
    });

    await user.save();

    const userResponse = await User.findById(user._id)
      .select('-password')
      .populate('createdBy', 'profile firstName lastName');

    res.status(201).json(withEffectivePermissions(userResponse));
  } catch (error) {
    console.error('Create user error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const { 
      firstName, 
      lastName, 
      phone, 
      role, 
      department, 
      position,
      permissions,
      isActive 
    } = req.body;

    const canEditRole = ['super_admin', 'admin'].includes(req.user.role);
    const save = async session => {
      const user = await User.findById(req.params.id).session(session);
      if (!user) {
        throw fleetError(404, 'User not found');
      }

      if (req.user.role !== 'super_admin' && req.user.role !== 'admin' && req.user.id !== req.params.id) {
        throw fleetError(403, 'Access denied');
      }

      if (role && role !== user.role) {
        if (req.user.role !== 'super_admin' && role === 'super_admin') {
          throw fleetError(403, 'Only super admin can assign super admin role');
        }

        if (user.role === 'super_admin' && req.user.id !== user._id.toString()) {
          throw fleetError(403, 'Cannot change super admin role');
        }
      }

      if (firstName) user.profile.firstName = firstName;
      if (lastName) user.profile.lastName = lastName;
      if (phone) user.profile.phone = phone;
      if (department) user.profile.department = department;
      if (position) user.profile.position = position;

      if (canEditRole) {
        if (role && role !== user.role && fleetRoster()?.driverIds.has(String(user._id))) throw legacyFleetConflict();
        if (role && role !== user.role && role !== 'driver') {
          if (trackerAlias(user.profile?.truckoomVehicleNo)) {
            throw fleetError(409, 'Release this driver’s tracker before changing their role.');
          }
          if (await Vehicle.exists({ assignedDriver: user._id }).session(session)) {
            throw fleetError(409, 'Release this driver’s Fleet vehicles before changing their role.');
          }
        }
        if (role) user.role = role;
        if (permissions) {
          user.permissions = permissions;
          user.permissionsConfigured = true;
        }
        if (isActive !== undefined) user.isActive = isActive;
      }

      await user.save({ session });
      return user._id;
    };
    const userId = await (role && canEditRole ? withFleetAssignmentWrite(save) : save(null));

    const updatedUser = await User.findById(userId)
      .select('-password')
      .populate('createdBy', 'profile firstName lastName');

    res.json(withEffectivePermissions(updatedUser));
  } catch (error) {
    if ([400, 403, 404, 409, 503].includes(error.status)) return res.status(error.status).json({ message: error.message });
    console.error('Update user error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.delete('/:id', superAdmin, async (req, res) => {
  try {
    await withFleetAssignmentWrite(async session => {
      const user = await User.findById(req.params.id).session(session);

      if (!user) {
        throw fleetError(404, 'User not found');
      }

      if (req.user.id === req.params.id) {
        throw fleetError(400, 'Cannot delete your own account');
      }

      if (user.role === 'super_admin' && req.user.id !== user._id.toString()) {
        throw fleetError(403, 'Cannot delete other super admin accounts');
      }

      const roster = fleetRoster();
      if (roster && (roster.driverIds.has(String(user._id)) || roster.trackerAliases.has(trackerAlias(user.profile?.truckoomVehicleNo)))) {
        throw legacyFleetConflict();
      }
      if (await Vehicle.exists({ assignedDriver: user._id }).session(session)) {
        throw fleetError(409, 'Release this driver’s Fleet vehicles before deleting their account.');
      }
      await User.findByIdAndDelete(req.params.id).session(session);
    });

    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    if ([400, 403, 404, 409, 503].includes(error.status)) return res.status(error.status).json({ message: error.message });
    console.error('Delete user error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/stats/overview', authorize(['super_admin', 'admin']), async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();
    const activeUsers = await User.countDocuments({ isActive: true });
    const usersByRole = await User.aggregate([
      {
        $group: {
          _id: '$role',
          count: { $sum: 1 }
        }
      }
    ]);

    const recentUsers = await User.find()
      .select('-password')
      .sort({ createdAt: -1 })
      .limit(5)
      .populate('createdBy', 'profile firstName lastName');

    res.json({
      totalUsers,
      activeUsers,
      usersByRole,
      recentUsers
    });
  } catch (error) {
    console.error('Get user stats error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

export default router;
