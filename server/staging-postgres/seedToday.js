import {loadEnvironment} from './cli.js';
import {stagingConfig} from './config.js';
import {createPool} from './database.js';
import {prepareDailyFixtures,parseFixtureCampaign} from './dailyFixtures.js';
loadEnvironment();let pool;
try {
  const config=stagingConfig();config.pg.max=1;pool=createPool(config);
  console.log(JSON.stringify(await prepareDailyFixtures(pool,new Date(),parseFixtureCampaign(process.argv.slice(2))),null,2));
  console.log('Existing accounts, photos, pending actions, completed stops and bags were preserved.');
}catch(error){console.error('Staging daily fixtures failed:',error.code||error.message);process.exitCode=1;}
finally{await pool?.end();}
