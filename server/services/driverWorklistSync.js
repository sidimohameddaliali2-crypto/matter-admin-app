import { authenticateStaffToken } from '../middleware/auth.js';
import { effectivePermissions } from '../models/User.js';

export const DRIVER_SYNC_NAMESPACE = '/driver-sync';

export function registerDriverWorklist(io, authenticate = authenticateStaffToken) {
  const namespace = io.of(DRIVER_SYNC_NAMESPACE);
  namespace.use(async (socket, next) => {
    try {
      const user = await authenticate(socket.handshake.auth?.token);
      if (!user?.isActive || user.role !== 'driver' || !effectivePermissions(user).deliveries) {
        return next(new Error('Not authorized'));
      }
      socket.data.driverId = String(user._id);
      next();
    } catch {
      next(new Error('Not authorized'));
    }
  });
  namespace.on('connection', socket => socket.join('driver:' + socket.data.driverId));
}

export function invalidateDriverWorklist(io, record, type, previousDriver) {
  if (!io?.of || !record?._id) return;
  const drivers = [record.driver, previousDriver].filter(Boolean).map(driver => String(driver._id || driver));
  for (const driverId of new Set(drivers)) {
    io.of(DRIVER_SYNC_NAMESPACE).to('driver:' + driverId).emit('worklist:invalidate', {
      requestId: String(record._id), type, updatedAt: record.updatedAt || null,
    });
  }
}
