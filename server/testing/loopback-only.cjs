const net = require('node:net');
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function onlyLoopback(...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const options = first && typeof first === 'object' ? first : { port: first, host: typeof args[1] === 'string' ? args[1] : 'localhost' };
  if (options.path || !['127.0.0.1', '::1', 'localhost'].includes(options.host || 'localhost')) {
    throw new Error('External network requests are disabled in driver fixtures.');
  }
  return connect.apply(this, args);
};
