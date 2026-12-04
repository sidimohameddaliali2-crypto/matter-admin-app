import athleatService from './services/athleatService.js';

const TEST_EMAIL = 'abigail.e.swetz@gmail.com';

async function testLeadQueryByEmail() {
  try {
    console.log('Testing Leads: Web Data query by email...\n');
    
    const result = await athleatService.getLeadByEmail(TEST_EMAIL);

    console.log('\n=== QUERY RESULT ===');
    console.log(`Result:`, result);

  } catch (error) {
    console.error('Error:', error.message);
  }
}

testLeadQueryByEmail();
