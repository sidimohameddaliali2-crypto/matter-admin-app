import assert from 'node:assert/strict';
import { after, afterEach, before, mock, test } from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
import mongoose from 'mongoose';
import { parse } from '@babel/parser';
import { mongoConnectionOptions } from './mongoConnection.js';

let networkAttempts = 0;
before(() => {
  const denied = () => {
    networkAttempts++;
    throw new Error('Database TLS option tests must not open sockets or resolve hosts.');
  };
  mock.method(net.Socket.prototype, 'connect', denied);
  mock.method(tls, 'connect', denied);
  for (const method of ['resolveSrv', 'resolveTxt', 'lookup']) {
    mock.method(dns, method, denied);
    mock.method(dns.promises, method, denied);
  }
});
afterEach(() => assert.equal(networkAttempts, 0));
after(() => mock.restoreAll());

const clientFor = uri => new mongoose.mongo.MongoClient(uri, mongoConnectionOptions(uri));
const certificate = { subject: { CN: 'database.fixture.invalid' }, subjectaltname: 'DNS:database.fixture.invalid' };
function assertVerified(client) {
  assert.equal(client.options.tls, true);
  assert.equal(client.options.rejectUnauthorized, true);
  assert.equal(client.options.checkServerIdentity, tls.checkServerIdentity);
  assert.equal(client.options.checkServerIdentity('database.fixture.invalid', certificate), undefined);
  assert.equal(client.options.checkServerIdentity('other.fixture.invalid', certificate).code, 'ERR_TLS_CERT_ALTNAME_INVALID');
}

test('installed MongoClient enforces certificate and hostname verification with preserved production limits', () => {
  const client = clientFor('mongodb://database.fixture.invalid/matter_fixture');
  assertVerified(client);
  assert.equal(client.options.serverSelectionTimeoutMS, 5000);
  assert.equal(client.options.socketTimeoutMS, 45000);
  assert.equal(client.options.maxPoolSize, 20);
  assert.equal(client.options.minPoolSize, 5);
  assert.equal(client.options.retryWrites, true);
  assert.equal(client.options.useNewUrlParser, true);
  assert.equal(client.options.useUnifiedTopology, true);
});

test('Atlas-style SRV and ordinary verified URI settings remain valid without DNS or connection', () => {
  for (const uri of [
    'mongodb+srv://cluster.fixture.invalid/matter_fixture?retryWrites=true&w=majority',
    'mongodb://database.fixture.invalid/matter_fixture?tls=true',
    'mongodb://database.fixture.invalid/matter_fixture?ssl=true',
    'mongodb://database.fixture.invalid/matter_fixture?tlsInsecure=false',
    'mongodb://database.fixture.invalid/matter_fixture?tlsAllowInvalidCertificates=false&tlsAllowInvalidHostnames=false',
    'mongodb://database.fixture.invalid/matter_fixture?rejectUnauthorized=true',
    'mongodb://database.fixture.invalid/matter_fixture?TLS=TRUE&tls=true',
  ]) assertVerified(clientFor(uri));
});

test('private CA configuration reaches the installed driver without disabling verification', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'matter-mongo-ca-'));
  try {
    const pem = tls.rootCertificates[0];
    assert.ok(pem.startsWith('-----BEGIN CERTIFICATE-----'));
    const filename = path.join(directory, 'private ca bundle.pem');
    await writeFile(filename, pem);
    const uri = `mongodb://database.fixture.invalid/matter_fixture?tlsCAFile=${encodeURIComponent(filename)}`;
    const client = clientFor(uri);
    assertVerified(client);
    assert.equal(client.options.ca, pem);
    assert.doesNotThrow(() => tls.createSecureContext({ ca: client.options.ca }));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('URI database, authentication source and replica configuration are preserved', () => {
  const client = clientFor('mongodb://fixture-user:synthetic-only-password@database.fixture.invalid/matter_fixture?authSource=admin&replicaSet=fixture-rs&retryWrites=true');
  assertVerified(client);
  assert.equal(client.options.dbName, 'matter_fixture');
  assert.equal(client.options.credentials.username, 'fixture-user');
  assert.equal(client.options.credentials.password, 'synthetic-only-password');
  assert.equal(client.options.credentials.source, 'admin');
  assert.equal(client.options.replicaSet, 'fixture-rs');
});

test('insecure URI controls are rejected before constructing a MongoClient', () => {
  const queries = [
    'tls=false', 'ssl=false', 'tlsInsecure=true',
    'tlsAllowInvalidCertificates=true', 'tlsAllowInvalidHostnames=true',
    'sslValidate=false', 'rejectUnauthorized=false', 'checkServerIdentity=false',
    'TLSALLOWINVALIDCERTIFICATES=TRUE', 'tls%41llowInvalidHostnames=true',
    'tlsAllowInvalidCertificates=false&tlsAllowInvalidCertificates=true',
    'tlsAllowInvalidHostnames=false&TLSALLOWINVALIDHOSTNAMES=true',
    'tls=true&ssl=false', 'tls=true&tls=false',
    'tlsInsecure=yes', 'tlsAllowInvalidCertificates=1',
    'tlsAllowInvalidHostnames=y', 'sslValidate=no', 'rejectUnauthorized=0',
    'tls=', 'tlsAllowInvalidCertificates=unknown',
  ];
  for (const query of queries) {
    let constructed = false;
    assert.throws(() => {
      const options = mongoConnectionOptions(`mongodb://database.fixture.invalid/matter_fixture?${query}`);
      constructed = true;
      new mongoose.mongo.MongoClient('mongodb://database.fixture.invalid/matter_fixture', options);
    }, /MONGODB_URI/);
    assert.equal(constructed, false);
  }
});

test('TLS validation errors do not expose credentials, hostnames or URI parameters', () => {
  for (const query of ['tlsInsecure=true', 'checkServerIdentity=false', 'tlsAllowInvalidCertificates=secret-value']) {
    const uri = `mongodb://private-user:private-password@private-host.invalid/private-database?${query}`;
    assert.throws(() => mongoConnectionOptions(uri), error => {
      for (const value of ['private-user', 'private-password', 'private-host.invalid', 'private-database', 'secret-value', uri]) {
        assert.equal(error.message.includes(value), false);
      }
      return true;
    });
  }
});

test('secure legacy boolean spellings are accepted while unsafe equivalents remain rejected', () => {
  for (const truth of ['true', 't', '1', 'y', 'yes']) {
    assert.doesNotThrow(() => mongoConnectionOptions(`mongodb://database.fixture.invalid/matter_fixture?tls=${truth}&sslValidate=${truth}`));
    assert.throws(() => mongoConnectionOptions(`mongodb://database.fixture.invalid/matter_fixture?tlsInsecure=${truth}`));
  }
  for (const falsehood of ['false', 'f', '0', 'n', 'no', '-1']) {
    assert.doesNotThrow(() => mongoConnectionOptions(`mongodb://database.fixture.invalid/matter_fixture?tlsAllowInvalidCertificates=${falsehood}`));
    assert.throws(() => mongoConnectionOptions(`mongodb://database.fixture.invalid/matter_fixture?sslValidate=${falsehood}`));
  }
});

test('missing or non-Mongo connection strings fail without including their content', () => {
  for (const uri of [undefined, null, '', 'https://private-user:private-password@private-host.invalid']) {
    assert.throws(() => mongoConnectionOptions(uri), { message: 'MONGODB_URI must be a MongoDB connection string.' });
  }
});

test('API startup uses the reviewed options without importing or executing the entrypoint', async () => {
  const source = await readFile(new URL('../server.js', import.meta.url), 'utf8');
  const { program } = parse(source, { sourceType: 'module' });
  const imports = program.body.filter(node => node.type === 'ImportDeclaration' && node.source.value === './config/mongoConnection.js');
  assert.equal(imports.length, 1);
  assert.equal(imports[0].specifiers[0].imported.name, 'mongoConnectionOptions');
  assert.equal(imports[0].specifiers[0].local.name, 'mongoConnectionOptions');
  const calls = [];
  const visit = value => {
    if (!value || typeof value !== 'object') return;
    if (value.type === 'CallExpression' && value.callee.type === 'MemberExpression' &&
        value.callee.object.name === 'mongoose' && value.callee.property.name === 'connect') calls.push(value);
    for (const child of Object.values(value)) {
      if (Array.isArray(child)) child.forEach(visit); else if (child && typeof child === 'object') visit(child);
    }
  };
  visit(program);
  assert.equal(calls.length, 1);
  const [uri, options] = calls[0].arguments;
  const assertUri = node => {
    assert.equal(node.type, 'MemberExpression');
    assert.equal(node.property.name, 'MONGODB_URI');
    assert.equal(node.object.property.name, 'env');
    assert.equal(node.object.object.name, 'process');
  };
  assertUri(uri);
  assert.equal(options.type, 'CallExpression');
  assert.equal(options.callee.name, 'mongoConnectionOptions');
  assert.equal(options.arguments.length, 1);
  assertUri(options.arguments[0]);
});
