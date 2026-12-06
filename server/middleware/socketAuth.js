import { authenticateStaffToken } from './auth.js';
import { hasActivityHistoryAccess } from '../observability/activityAccess.js';

export const activityHistoryRoom = 'activity-history';

export const authenticateSocket = async (socket, next) => {
  try {
    socket.data.user = await authenticateStaffToken(socket.handshake.auth?.token);
    next();
  } catch (error) {
    next(new Error('Not authorized'));
  }
};

export const registerStaffSocket = (socket) => {
  const user = socket.data.user;
  if (user.role === 'driver') socket.join(`driver:${user._id}`);
  if (hasActivityHistoryAccess(user)) socket.join(activityHistoryRoom);

  socket.on('driver:join', (driverId) => {
    if (user.role === 'driver' && String(driverId) === String(user._id)) {
      socket.join(`driver:${user._id}`);
    }
  });
};
