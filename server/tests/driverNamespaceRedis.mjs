// Hosted disposable Redis. Two independent worker processes use the production namespace and adapter.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { createClient } from 'redis';
import { createAdapter } from '@socket.io/redis-adapter';
import { invalidateDriverWorklist, registerDriverWorklist } from '../services/driverWorklistSync.js';

const deadline = (promise, stage) => new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error(stage + ' timed out')), 6000);
  promise.then(resolve, reject).finally(() => clearTimeout(timeout));
});
if (process.argv[2] === '--worker') {
  const pub = createClient({ url: 'redis://127.0.0.1:16379', socket: { reconnectStrategy: false } });
  const sub = pub.duplicate();
  const server = createServer();
  const io = new Server(server);
  registerDriverWorklist(io, async token => {
    if (!['alpha', 'beta', 'staff', 'inactive', 'denied'].includes(token)) throw Error('Invalid test identity');
    return { _id: token, role: token === 'staff' ? 'admin' : 'driver', isActive: token !== 'inactive',
      permissionsConfigured: true, permissions: { deliveries: token !== 'denied' } };
  });
  await Promise.all([pub.connect(), sub.connect()]);
  io.adapter(createAdapter(pub, sub));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  process.send(server.address().port);
  process.on('message', message => {
    if (message === 'emit') {
      for (const event of ['delivery:updated', 'driver:statusUpdate', 'tracker:updated', 'bag:updated', 'refund:updated']) {
        io.emit(event, { fixture: true });
      }
      invalidateDriverWorklist(io, { _id: 'pickup-alpha', driver: 'alpha', customerName: 'Private fixture' }, 'assigned');
      invalidateDriverWorklist(io, { _id: 'pickup-beta', driver: 'beta' }, 'assigned');
    }
  });
} else {
  const clientRequire = createRequire(new URL('../../client/package.json', import.meta.url));
  const { io: connect } = clientRequire('socket.io-client');
  const sockets = [], workers = [];
  try {
    async function start() {
      const worker = fork(fileURLToPath(import.meta.url), ['--worker'], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
      workers.push(worker);
      return [worker, (await deadline(once(worker, 'message'), 'Redis adapter readiness'))[0]];
    }
    const [receiver, sender] = await Promise.all([start(), start()]);
    function client(token) {
      const socket = connect('http://127.0.0.1:' + receiver[1] + '/driver-sync', {
        autoConnect: false, forceNew: true, auth: { token }, reconnection: false, transports: ['websocket'],
      });
      sockets.push(socket);
      return socket;
    }
    for (const token of ['staff', 'inactive', 'denied']) {
      const socket = client(token);
      const refusal = once(socket, 'connect_error');
      socket.connect();
      assert.equal((await deadline(refusal, 'Namespace permission check'))[0].message, 'Not authorized');
    }
    const clients = ['alpha', 'beta'].map(client);
    const seen = [[], []];
    await Promise.all(clients.map(async (socket, index) => {
      socket.onAny((event, hint) => seen[index].push([event, hint]));
      const connected = once(socket, 'connect');
      socket.connect();
      await deadline(connected, 'Driver connection');
    }));
    const hints = clients.map(socket => deadline(once(socket, 'worklist:invalidate'), 'Cross-process room hint'));
    sender[0].send('emit');
    await Promise.all(hints);
    await new Promise(resolve => setTimeout(resolve, 250));
    for (const [index, key] of ['alpha', 'beta'].entries()) {
      assert.deepEqual(seen[index], [['worklist:invalidate', { requestId: 'pickup-' + key, type: 'assigned', updatedAt: null }]]);
    }
    console.log('Passed two-process Redis fan-out, driver-room isolation, namespace permissions and default-broadcast separation.');
  } finally {
    sockets.forEach(socket => socket.disconnect());
    workers.forEach(worker => worker.kill());
  }
}
