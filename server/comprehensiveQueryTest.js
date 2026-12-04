import AthleatService from './services/athleatService.js';

console.log('=== COMPREHENSIVE TEST OF UPDATED QUERY METHODS ===\n');

const testEmail = 'braydenainzuain@gmail.com';

console.log(`Testing with email: ${testEmail}\n`);

console.log('--- Test 1: getOrderRawByEmail (email → uuid → order) ---');
const orderRawByEmail = await AthleatService.getOrderRawByEmail(testEmail);
console.log(`Result: ${orderRawByEmail.length} order records found\n`);

console.log('--- Test 2: getOrderMealData (email → uuid → order → parsed) ---');
const mealData = await AthleatService.getOrderMealData(testEmail);
console.log(`Result:`, mealData);
console.log();

console.log('--- Test 3: getOrderRawByUUID (direct uuid query) ---');
const uuid = 'CDACCF04-6F1A-B946-9CD4-F8AAA0F34003';
const orderRawByUUID = await AthleatService.getOrderRawByUUID(uuid);
console.log(`Result: ${orderRawByUUID.length} order records found for uuid ${uuid}\n`);

console.log('--- Test 4: Customer field queryability ---');
await AthleatService.testCustomerFieldQueryability();

console.log('\n=== ALL TESTS COMPLETE ===');
