require('../../server/testing/loopback-only.cjs');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { createRequire } = require('node:module');
const { once } = require('node:events');
const test = require('node:test');

const dependencyRoot = path.resolve(process.env.MATTER_WEBSOCKET_DEPENDENCY_ROOT || path.join(__dirname, '..'));
const fromClient = createRequire(path.join(dependencyRoot, 'package.json'));
const fromSockjs = createRequire(fromClient.resolve('sockjs/package.json'));
const fromFaye = createRequire(fromSockjs.resolve('faye-websocket/package.json'));
const driver = fromFaye('websocket-driver');
const Faye = fromSockjs('faye-websocket');
const sockjs = fromClient('sockjs');
const fromWireClient = process.env.MATTER_WEBSOCKET_DEPENDENCY_ROOT
  ? fromClient : createRequire(fromClient.resolve('webpack-dev-server/package.json'));
const WebSocket = fromWireClient('ws');

for (const [caller, resolver] of [['sockjs', fromSockjs], ['faye-websocket', fromFaye]]) {
  assert.equal(resolver('websocket-driver/package.json').version, '0.8.3', `${caller} must resolve the reviewed fixed driver`);
}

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

function wsClient(t, url, protocols) {
  assert.ok(url.startsWith('ws://127.0.0.1:'), 'Only loopback fixture sockets are allowed');
  const client = new WebSocket(url, protocols);
  t.after(() => client.terminate());
  return client;
}

function frame(value, { opcode = 1, fin = true, mask = true } = {}) {
  const data = Buffer.from(value);
  assert.ok(data.length < 126, 'Malformed-frame fixtures must stay small');
  return Buffer.concat([Buffer.from([(fin ? 0x80 : 0) | opcode, (mask ? 0x80 : 0) | data.length]),
    ...(mask ? [Buffer.alloc(4)] : []), data]);
}

function request(port, route = '/', modern = true) {
  return Buffer.from(`GET ${route} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n`
    + (modern ? 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n' : '') + '\r\n');
}

async function rawClient(t, port) {
  const socket = net.createConnection({ host: '127.0.0.1', port });
  t.after(() => socket.destroy());
  let received = Buffer.alloc(0);
  const observations = new Set();
  const update = () => { for (const notify of observations) notify(); };
  socket.on('data', chunk => {
    received = Buffer.concat([received, chunk]);
    if (received.length > 16384) socket.destroy(new Error('Fixture response exceeded its bounded limit'));
    update();
  });
  let failure;
  socket.on('error', error => { failure = error; update(); });
  socket.on('close', update);
  await once(socket, 'connect');
  return {
    socket,
    waitFor(predicate) {
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => finish(new Error('Bounded loopback response was not observed')), 3000);
        const finish = (error) => {
          clearTimeout(timeout);
          observations.delete(check);
          if (error) reject(error); else resolve(received);
        };
        const check = () => {
          if (predicate(received)) finish();
          else if (failure) finish(failure);
          else if (socket.destroyed) finish(new Error('Socket closed before the expected fixture response'));
        };
        observations.add(check);
        check();
      });
    },
  };
}

function sockjsServer(onConnection) {
  const server = http.createServer();
  const implementation = sockjs.createServer({ log() {}, faye_server_options: { maxLength: 64 } });
  implementation.on('connection', onConnection);
  implementation.installHandlers(server, { prefix: '/fixture' });
  return server;
}

test('the actual SockJS and Faye parents retain their public CommonJS contract', () => {
  assert.equal(fromClient('sockjs/package.json').version, '0.3.24');
  assert.equal(fromSockjs('faye-websocket/package.json').version, '0.11.4');
  for (const name of ['client', 'server', 'http', 'isSecureRequest', 'isWebSocket', 'validateOptions']) {
    assert.equal(typeof driver[name], 'function', name);
  }
  const Headers = fromFaye('websocket-driver/lib/websocket/driver/headers');
  const headers = new Headers();
  headers.set('X-Fixture', 'value');
  assert.match(headers.toString(), /X-Fixture: value\r\n/i);
  assert.doesNotThrow(() => driver.validateOptions({ maxLength: 64 }, ['maxLength']));
  assert.throws(() => driver.validateOptions({ unexpected: true }, ['maxLength']));
});

test('Faye server negotiates RFC6455, text, binary, ping/pong and close', { timeout: 5000 }, async t => {
  const server = http.createServer();
  let peer;
  const observed = [];
  server.on('upgrade', (req, socket, head) => {
    peer = new Faye(req, socket, head, ['fixture.v1'], { maxLength: 64, headers: { 'X-Fixture': 'safe' } });
    peer.on('message', event => { observed.push(event.data); peer.send(event.data); });
  });
  const port = await listen(t, server);
  const client = wsClient(t, `ws://127.0.0.1:${port}/`, ['fixture.v1']);
  const upgrade = once(client, 'upgrade');
  await once(client, 'open');
  assert.equal((await upgrade)[0].headers['x-fixture'], 'safe');
  assert.equal(client.protocol, 'fixture.v1');
  let message = once(client, 'message');
  client.send('driver-مرحبا');
  assert.equal((await message)[0].toString(), 'driver-مرحبا');
  message = once(client, 'message');
  const binary = Buffer.from([0, 1, 127, 255]);
  client.send(binary);
  const [received, isBinary] = await message;
  assert.deepEqual(received, binary);
  assert.equal(isBinary, true);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Faye ping callback did not observe pong')), 2000);
    assert.equal(peer.ping('heartbeat', () => { clearTimeout(timer); resolve(); }), true);
  });
  const closed = once(client, 'close');
  peer.close(3001, 'fixture-finished');
  const [code, reason] = await closed;
  assert.equal(code, 3001);
  assert.equal(reason.toString(), 'fixture-finished');
  assert.equal(observed.length, 2);
});

test('Faye Client keeps URL, protocol and stream-message compatibility', { timeout: 5000 }, async t => {
  const server = http.createServer();
  const wsServer = new WebSocket.Server({ server });
  t.after(() => wsServer.close());
  let pathSeen;
  wsServer.on('connection', (socket, req) => {
    pathSeen = req.url;
    socket.on('message', data => socket.send(data.toString()));
  });
  const port = await listen(t, server);
  const client = new Faye.Client(`ws://127.0.0.1:${port}/fixture?source=compat`, ['fixture.v1']);
  t.after(() => client.close());
  await once(client, 'open');
  assert.equal(pathSeen, '/fixture?source=compat');
  assert.equal(client.protocol, 'fixture.v1');
  const message = once(client, 'message');
  assert.equal(client.send('faye-client'), true);
  assert.equal((await message)[0].data, 'faye-client');
  const closed = once(client, 'close');
  client.close(1000, 'done');
  assert.equal((await closed)[0].code, 1000);
});

test('SockJS session framing delivers two messages once and preserves its close frame', { timeout: 5000 }, async t => {
  const seen = [];
  const server = sockjsServer(connection => connection.on('data', data => {
    seen.push(data);
    if (data === 'finish') connection.close(3000, 'fixture-complete');
    else connection.write(`echo:${data}`);
  }));
  const port = await listen(t, server);
  const client = wsClient(t, `ws://127.0.0.1:${port}/fixture/000/session-1/websocket`);
  const frames = [];
  client.on('message', data => frames.push(data.toString()));
  const opening = once(client, 'message');
  await once(client, 'open');
  assert.equal((await opening)[0].toString(), 'o');
  const messages = new Promise(resolve => client.on('message', () => {
    if (frames.filter(value => value.startsWith('a')).length === 2) resolve();
  }));
  client.send(JSON.stringify(['first', 'second']));
  await messages;
  const closed = once(client, 'close');
  client.send(JSON.stringify(['finish']));
  await closed;
  assert.deepEqual(seen, ['first', 'second', 'finish']);
  assert.deepEqual(frames.filter(value => value.startsWith('a')).map(value => JSON.parse(value.slice(1))),
    [['echo:first'], ['echo:second']]);
  assert.ok(frames.includes('c[3000,"fixture-complete"]'));
});

test('SockJS raw transport accepts a frame accompanying the HTTP upgrade exactly once', { timeout: 5000 }, async t => {
  const seen = [];
  const server = sockjsServer(connection => connection.on('data', data => {
    seen.push(data); connection.write(`echo:${data}`);
  }));
  const port = await listen(t, server);
  const client = await rawClient(t, port);
  client.socket.write(Buffer.concat([request(port, '/fixture/websocket'), frame('early')]));
  const response = await client.waitFor(bytes => bytes.includes(Buffer.from('echo:early')));
  assert.match(response.toString(), /^HTTP\/1\.1 101 /);
  assert.deepEqual(seen, ['early']);
});

test('SockJS rejects legacy draft handshakes instead of enabling the critical parser path', { timeout: 5000 }, async t => {
  const seen = [];
  const server = sockjsServer(connection => connection.on('data', data => seen.push(data)));
  const port = await listen(t, server);
  const client = await rawClient(t, port);
  client.socket.write(Buffer.concat([request(port, '/fixture/000/legacy/websocket', false), Buffer.from([0x80, 0x01, 0xff])]));
  const response = await client.waitFor(bytes => bytes.includes(Buffer.from('400 Bad Request')));
  assert.match(response.toString(), /^HTTP\/1\.1 400 /);
  assert.deepEqual(seen, []);
});

test('Faye rejects an unmasked RFC6455 frame without dispatching it', { timeout: 5000 }, async t => {
  const seen = [];
  const server = http.createServer();
  server.on('upgrade', (req, socket, head) => {
    const peer = new Faye(req, socket, head, [], { maxLength: 64 });
    peer.on('message', event => seen.push(event.data));
  });
  const port = await listen(t, server);
  const client = await rawClient(t, port);
  client.socket.write(request(port));
  await client.waitFor(bytes => bytes.includes(Buffer.from('\r\n\r\n')));
  client.socket.write(frame('invalid', { mask: false }));
  const response = await client.waitFor(bytes => {
    const position = bytes.indexOf('\r\n\r\n') + 4;
    return bytes.length >= position + 4 && bytes[position] === 0x88;
  });
  const body = response.subarray(response.indexOf('\r\n\r\n') + 4);
  assert.equal(body.readUInt16BE(2), 1003);
  assert.match(body.subarray(4).toString(), /unmasked/i);
  assert.deepEqual(seen, []);
});

test('the patched driver bounds early input before start and data after close', () => {
  const req = { method: 'GET', url: '/', headers: { host: '127.0.0.1', upgrade: 'websocket',
    connection: 'Upgrade', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' } };
  const early = driver.http(req, { maxLength: 32 });
  const seen = [];
  early.on('error', () => {});
  early.on('message', event => seen.push(event.data));
  early.io.write(frame('before-start'));
  assert.deepEqual(seen, []);
  early.start();
  assert.deepEqual(seen, ['before-start']);
  early.close();
  let error;
  early.on('error', value => { error = value; });
  early.io.write(frame('x'.repeat(33)));
  assert.match(error?.message || '', /too large/i);
  assert.deepEqual(seen, ['before-start']);
  const overflow = driver.http(req, { maxLength: 16 });
  let preStartError;
  overflow.on('error', value => { preStartError = value; });
  overflow.io.write(frame('x'.repeat(17)));
  assert.match(preStartError?.message || '', /too large/i);
});
