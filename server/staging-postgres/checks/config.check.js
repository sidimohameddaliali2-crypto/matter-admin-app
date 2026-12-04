import test from 'node:test';
import assert from 'node:assert/strict';
import {stagingConfig,STAGING_HOST} from '../config.js';
const base={APP_ENV:'staging',STAGING_LOCAL_FIXTURE:'1',PGHOST:'127.0.0.1',PGDATABASE:'matter_staging',PGUSER:'matter_staging_app',PGPASSWORD:'fixture',JWT_SECRET:'f'.repeat(48),CLIENT_URL:'http://127.0.0.1'};
test('only explicit staging configuration starts',()=>assert.equal(stagingConfig(base).pg.database,'matter_staging'));
for(const [name,change] of Object.entries({production:{APP_ENV:'production'},wrongDb:{PGDATABASE:'defaultdb'},rehearsalDb:{PGDATABASE:'matter_migration_rehearsal'},admin:{PGUSER:'doadmin'},wrongHost:{PGHOST:'example.com'},mongodb:{MONGODB_URI:'not-allowed'},connectionUri:{DATABASE_URL:'not-allowed'},service:{PGSERVICE:'other'},hostaddr:{PGHOSTADDR:'127.0.0.2'},options:{PGOPTIONS:'anything'},integrations:{SMTP_PASSWORD:'anything'},weakJwt:{JWT_SECRET:'short'},badPort:{PGPORT:'0'},missingPassword:{PGPASSWORD:''}})) {
  test('reject '+name,()=>assert.throws(()=>stagingConfig({...base,...change})));
}
test('migration role cannot be used by the runtime',()=>assert.equal(stagingConfig({...base,PGUSER:'doadmin'},{migration:true}).pg.user,'doadmin'));
test('runtime and migration request durable commits in their own sessions',()=>{
  for(const migration of [false,true]) {
    const config=stagingConfig({...base,PGUSER:migration?'doadmin':'matter_staging_app'},{migration});
    assert.match(config.pg.options,/(?:^| )-c synchronous_commit=on(?: |$)/);
  }
});
test('base64 configuration preserves special password characters',()=>{
  const password='test#"\'\\$`😀password';
  const env={...base,PGPASSWORD:undefined,STAGING_PG_PASSWORD_BASE64:Buffer.from(password).toString('base64')};
  assert.equal(stagingConfig(env).pg.password,password);
  assert.throws(()=>stagingConfig({...env,PGPASSWORD:'ambiguous'}));
});
test('remote staging requires its CA and exact origin',()=>{
  const env={...base,STAGING_LOCAL_FIXTURE:undefined,PGHOST:STAGING_HOST};
  assert.throws(()=>stagingConfig(env),/origin/);
  assert.throws(()=>stagingConfig({...env,CLIENT_URL:'https://staging.matterapp.online'}));
});
