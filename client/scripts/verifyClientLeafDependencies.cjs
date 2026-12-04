require('../../server/testing/loopback-only.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { once } = require('node:events');
const { Readable } = require('node:stream');
const test = require('node:test');

const fromClient = createRequire(path.resolve(__dirname, '../package.json'));
const fromServer = createRequire(path.resolve(__dirname, '../../server/package.json'));
const fromSocketIo = createRequire(fromClient.resolve('socket.io-client/package.json'));
const fromEngineIo = createRequire(fromSocketIo.resolve('engine.io-client/package.json'));
const fromDevServer = createRequire(fromClient.resolve('webpack-dev-server/package.json'));
const fromBfj = createRequire(fromClient.resolve('bfj/package.json'));
const fromJsonpath = createRequire(fromBfj.resolve('jsonpath/package.json'));
const bfj = fromClient('bfj');
const jsonpath = fromBfj('jsonpath');
const underscore = fromJsonpath('underscore');
const io = fromClient('socket.io-client').io;
const SocketServer = fromServer('socket.io').Server;
const DevWebSocket = fromDevServer('ws');
const DevWebsocketServer = fromDevServer('./lib/servers/WebsocketServer.js');

assert.equal(fromEngineIo('ws/package.json').version, '8.23.0');
assert.equal(fromDevServer('ws/package.json').version, '8.23.0');
assert.equal(fromJsonpath('underscore/package.json').version, '1.13.8');

async function listen(t, server) {
  const sockets = new Set();
  server.on('connection', socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  assert.equal(server.address().address, '127.0.0.1');
  return server.address().port;
}

test('fixed leaf versions preserve their actual parent versions and browser adapter', () => {
  assert.equal(fromSocketIo('engine.io-client/package.json').version, '6.6.8');
  assert.equal(fromClient('webpack-dev-server/package.json').version, '4.15.2');
  assert.equal(fromClient('bfj/package.json').version, '7.1.0');
  assert.equal(fromBfj('jsonpath/package.json').version, '1.3.0');
  assert.equal(fromSocketIo('engine.io-client/package.json').browser['./build/esm/transports/websocket.node.js'],
    './build/esm/transports/websocket.js');
  assert.equal(underscore.VERSION, '1.13.8');
});

test('actual Socket.IO and Engine.IO Node transport preserve opaque IDs and clocks over loopback', { timeout: 5000 }, async t => {
  const server = http.createServer();
  const endpoint = new SocketServer(server, { serveClient: false, transports: ['websocket'] });
  t.after(() => new Promise(resolve => endpoint.close(resolve)));
  endpoint.on('connection', socket => socket.on('synthetic-evidence', (value, acknowledge) => acknowledge(value)));
  const port = await listen(t, server);
  const client = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], reconnection: false, forceNew: true, timeout: 2000 });
  t.after(() => client.disconnect());
  await Promise.race([once(client, 'connect'), once(client, 'connect_error').then(([error]) => { throw error; })]);
  assert.equal(client.io.engine.transport.name, 'websocket');
  const evidence = { user_id: '0007_opaque_customer', eventId: 'synthetic:original-event', occurredAt: '2026-12-04T09:00:00.000Z' };
  assert.deepEqual(await client.timeout(2000).emitWithAck('synthetic-evidence', evidence), evidence);
  assert.deepEqual(await client.timeout(2000).emitWithAck('synthetic-evidence', Buffer.from([0, 1, 255])), Buffer.from([0, 1, 255]));
  const closed = once(client, 'disconnect');
  client.disconnect();
  assert.equal((await closed)[0], 'io client disconnect');
});

test('webpack dev server resolved ws retains message, heartbeat and close behavior', { timeout: 5000 }, async t => {
  const server = http.createServer();
  const errors = [];
  const wrapper = new DevWebsocketServer({ server, logger: { error: value => errors.push(value) },
    options: { webSocketServer: { options: { path: '/fixture', maxPayload: 64 } } } });
  const endpoint = wrapper.implementation;
  t.after(() => endpoint.close());
  endpoint.on('connection', socket => socket.on('message', data => socket.send(data)));
  const port = await listen(t, server);
  const client = new DevWebSocket(`ws://127.0.0.1:${port}/fixture`);
  t.after(() => client.terminate());
  await once(client, 'open');
  const message = once(client, 'message');
  client.send('synthetic-dev-reload');
  assert.equal((await message)[0].toString(), 'synthetic-dev-reload');
  const pong = once(client, 'pong');
  client.ping('bounded-heartbeat');
  assert.equal((await pong)[0].toString(), 'bounded-heartbeat');
  const closed = once(client, 'close');
  client.close(1000, 'done');
  assert.equal((await closed)[0], 1000);
  assert.deepEqual(errors, []);
});

test('bfj stats read/write and JSONPath queries preserve the actual underscore caller contract', { timeout: 5000 }, async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'matter-bfj-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const fixture = { orders: [{ user_id: '0007', value: 3 }, { user_id: '7', value: 5 }] };
  const file = path.join(directory, 'stats.json');
  await bfj.write(file, fixture);
  assert.deepEqual(await bfj.read(file), fixture);
  assert.deepEqual(jsonpath.query(fixture, '$.orders[*].user_id'), ['0007', '7']);
  assert.deepEqual(underscore.uniq(['0007', '0007', '7']), ['0007', '7']);
  const matched = [];
  for await (const value of bfj.match(Readable.from([JSON.stringify(fixture)]), 'user_id')) matched.push(value);
  assert.deepEqual(matched, ['0007', '7']);
});

test('the exact CommonJS underscore entry handles a bounded deeply nested fixture', { timeout: 5000 }, () => {
  let nested = ['value'];
  let left = { value: 'same' };
  let right = { value: 'same' };
  for (let depth = 0; depth < 6000; depth++) {
    nested = [nested];
    left = { child: left };
    right = { child: right };
  }
  assert.deepEqual(underscore.flatten(nested), ['value']);
  assert.equal(underscore.isEqual(left, right), true);
  assert.equal(underscore.isEqual(left, { child: right }), false);
});
