import { createDriverSyncFixture, fixtureMongoUri } from '../testing/driverSyncFixture.js';

if (process.env.NODE_ENV !== 'test' || process.env.REPORTING_TEST_MONGO_URI !== fixtureMongoUri) {
  throw new Error('Only the disposable loopback test replica is allowed.');
}
const fixture = await createDriverSyncFixture({ compiledCollections: process.env.PAIRED_COLLECTIONS_BROWSER === '1', uri: process.env.REPORTING_TEST_MONGO_URI, port: Number(process.env.DRIVER_FIXTURE_PORT || 4011) });
console.log(`Driver fixture listening at ${fixture.base}; synthetic records only.`);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { await fixture.close(); process.exit(0); });
