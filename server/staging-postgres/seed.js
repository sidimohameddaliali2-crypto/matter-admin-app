import {loadEnvironment,secret} from './cli.js';
import {stagingConfig} from './config.js';
import {createPool} from './database.js';
import {seedFixtures} from './fixtures.js';
loadEnvironment();let pool;
try {
  pool=createPool(stagingConfig());
  const driverPassword=await secret('New synthetic driver password (12–72 UTF-8 bytes, hidden): ');
  const adminPassword=await secret('New synthetic admin password (12–72 UTF-8 bytes, hidden): ');
  const result=await seedFixtures(pool,{driverPassword,adminPassword});
  console.log('Synthetic fixtures available:',JSON.stringify(result));
  console.log('Existing accounts, passwords, deliveries, bags and evidence were left unchanged.');
}catch(error){console.error('Staging seed failed:',error.code||error.message);process.exitCode=1;}
finally{await pool?.end();}
