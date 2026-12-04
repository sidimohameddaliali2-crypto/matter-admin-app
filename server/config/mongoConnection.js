import { checkServerIdentity } from 'node:tls';

const trueValues = new Set(['true', 't', '1', 'y', 'yes']);
const falseValues = new Set(['false', 'f', '0', 'n', 'no', '-1']);
const verifiedUriSettings = new Map([
  ['tls', true], ['ssl', true], ['sslvalidate', true], ['rejectunauthorized', true],
  ['tlsinsecure', false], ['tlsallowinvalidcertificates', false], ['tlsallowinvalidhostnames', false],
]);

export function mongoConnectionOptions(uri) {
  if (typeof uri !== 'string' || !/^mongodb(?:\+srv)?:\/\//.test(uri)) {
    throw new Error('MONGODB_URI must be a MongoDB connection string.');
  }
  const queryStart = uri.indexOf('?');
  const query = queryStart === -1 ? '' : uri.slice(queryStart + 1).split('#', 1)[0];
  for (const [key, value] of new URLSearchParams(query)) {
    const option = key.toLowerCase();
    if (option === 'checkserveridentity') {
      throw new Error('MONGODB_URI cannot replace the standard TLS hostname verifier.');
    }
    if (!verifiedUriSettings.has(option)) continue;
    const allowed = verifiedUriSettings.get(option) ? trueValues : falseValues;
    if (!allowed.has(value.toLowerCase())) {
      throw new Error('MONGODB_URI must require TLS with valid certificates and verified hostnames.');
    }
  }
  return {
    useNewUrlParser: true,
    useUnifiedTopology: true,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
    maxPoolSize: 20,
    minPoolSize: 5,
    retryWrites: true,
    tls: true,
    rejectUnauthorized: true,
    checkServerIdentity,
  };
}
