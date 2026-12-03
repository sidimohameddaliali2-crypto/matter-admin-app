// Real compiled client, staff authentication and canonical PostgreSQL commands.
// All accounts, provider media and operational records come from the disposable
// fixture. No production environment, collector or external mutation is loaded.
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHostedNutritionRoster } from '../services/customerServiceHostedRoster.js';
import { readNutritionCustomerDirectory } from '../services/customerServiceNutritionDirectory.js';
import { startSupportWorkspaceLocalPreview } from '../scripts/supportWorkspaceLocalPreview.js';

assert.equal(process.env.CUSTOMER_SERVICE_TEST_ISOLATED, 'true');
assert.ok(process.env.PLAYWRIGHT_MODULE, 'Set PLAYWRIGHT_MODULE to the installed Playwright module.');
const imported = await import(pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href);
const { chromium } = imported.default || imported;
const screenshots = process.env.SUPPORT_SCREENSHOT_DIR;
if (screenshots) await mkdir(screenshots, { recursive: true });
const dense = process.env.SUPPORT_PREVIEW_SCENARIO === 'dense';
const customerName = dense ? 'Amina Karim' : 'Fictional customer';
let rosterTime = Date.now();
const registrations = [];
function registerFixture(id, fullName) {
  registrations.push({id, fullName, accountStatus: 'active', deletedAt: null,
    hasActiveSubscription: false, email: id + '@example.invalid'});
  rosterTime += 60001;
}
registerFixture('0007', customerName);
const nutritionRoster = createHostedNutritionRoster(() => readNutritionCustomerDirectory({
  env: {CUSTOMER_SERVICE_NUTRITION_COOKIE: 'session=fictional', CUSTOMER_SERVICE_NUTRITION_ACTION: '0'.repeat(40)},
  pageSize: 100, rosterEligibility: true, clock: () => new Date(rosterTime),
  fetchImpl: async () => {
    const payload = {data: registrations, currentPage: 1, lastPage: 1, perPage: 100, total: registrations.length};
    return new Response('0:{"a":"$@1"}\n1:' + JSON.stringify(payload) + '\n', {headers: {'content-type': 'text/x-component'}});
  }
}), {clock: () => rosterTime});
const preview = await startSupportWorkspaceLocalPreview({ port: 0, nutritionRoster });
const root = preview.url + '/customer-service/workspace';
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote']
  });
  const session = await fetch(preview.url + '/__preview/session').then(r => r.json());
  const sessionFor = role => fetch(preview.url + '/__preview/session?role=' + role).then(r => r.json());
  async function staffContext(staff, viewport = { width: 1440, height: 1000 }) {
    const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
    // The workspace's Inter font is bundled and loaded unchanged. Unrelated
    // app-wide Google-font CSS uses system fallback in this offline rehearsal.
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === preview.url) return route.continue();
      if (url.hostname === 'fonts.googleapis.com') return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      return route.abort();
    });
    await context.addInitScript(({ token, user }) => {
      if (location.protocol === 'http:') {
        localStorage.setItem('token', token);
        localStorage.setItem('user', JSON.stringify(user));
      }
    }, staff);
    return context;
  }
  const context = await staffContext(session);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.clock.install();
  const pageErrors = [];
  const mutations = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('request', request => {
    if (request.method() !== 'GET' && new URL(request.url()).pathname.startsWith('/api/')) mutations.push(new URL(request.url()).pathname);
  });
  const api = async (path, staff = session) => {
    const response = await fetch(preview.url + '/api/customer-service' + path, { headers: { Authorization: 'Bearer ' + staff.token } });
    return { status: response.status, body: await response.json() };
  };
  async function shot(name) {
    if (screenshots) await page.screenshot({ path: resolve(screenshots, name + '.png'), fullPage: true });
  }
  async function saveAndRead(button, ticketId) {
    const result = page.waitForResponse(response => response.request().method() === 'POST' && response.url().includes('/requests/' + ticketId + '/commands'));
    await page.getByRole('button', { name: button, exact: true }).click();
    const response = await result;
    assert.equal(response.status(), 200, await response.text());
    return (await api('/requests/' + ticketId)).body.data;
  }

  await page.goto(root + '/overview');
  await page.getByRole('heading', { name: 'Today’s work' }).waitFor();
  await shot('overview-desktop');
  const desktopMenu = page.locator('#desktop-navigation');
  const openMenu = page.getByRole('button', {name:'Open menu', exact:true});
  for (const section of ['Tickets', 'Users', 'Operations', 'Knowledge base', 'Settings']) {
    // Reloading a customer profile restores the shell's collapsed default.
    if (await openMenu.isVisible()) await openMenu.click();
    await desktopMenu.getByRole('link', { name: section, exact: true }).and(desktopMenu.locator('a[href^="/customer-service/workspace/"]')).click();
    await page.getByRole('heading', { name: section, exact: true }).first().waitFor();
    if (section === 'Users') {
      await page.getByLabel('Search users').fill('2577');
      await page.getByText('0 accounts', {exact: true}).waitFor();
      registerFixture('2577', 'Fictional roster-only account');
      // The open search revalidates itself. Only the test clocks advance.
      await page.clock.fastForward(60000);
      await page.getByRole('link', {name:'Fictional roster-only account'}).click();
      await page.getByRole('button', {name:'Subscriptions',exact:true}).click();
      await page.getByText('No subscriptions were returned by the customer source.').waitFor();
      await page.reload();
      await page.getByText('No subscriptions were returned by the customer source.').waitFor();
      await page.getByRole('button', {name:'Tickets',exact:true}).click();
      await page.getByText(/No tickets with a verified stored user_id/).waitFor();
      await page.getByRole('link', {name:/All users/}).click();
      await page.getByLabel('Search users').fill('0007');
      await page.getByRole('combobox', {name:'Subscription status', exact:true}).selectOption('active');
      await page.getByRole('table').getByText('0007', {exact:true}).waitFor();
      await shot('users-desktop');
    }
    if (section === 'Knowledge base') {
      await page.getByLabel('Search help articles').fill('account reference');
      await page.getByRole('button', { name: /Read the account reference/ }).click();
      await page.getByRole('heading', { name: 'Read the account reference' }).waitFor();
      await shot('knowledge-desktop');
    }
    if (section === 'Tickets') {
      await page.getByRole('table').getByText('User ID 0007', { exact:true }).first().waitFor();
      await shot('tickets-desktop');
    }
  }
  await shot('settings-desktop');
  const typeName = 'Fictional delivery investigation';
  await page.getByRole('button', { name: 'Add type', exact: true }).click();
  let typeForm = page.getByRole('dialog', { name: 'Add ticket type' });
  await typeForm.getByLabel('Name', { exact: true }).fill(typeName);
  await typeForm.getByLabel('Topic / group').selectOption('tag_delivery');
  const templates = typeForm.getByLabel('Reviewed workflow template');
  const templateValue = await templates.locator('option').nth(1).getAttribute('value');
  await templates.selectOption(templateValue);
  await typeForm.getByRole('button', { name: 'Save type' }).click();
  const typeRow = page.getByRole('row').filter({ has: page.getByRole('cell', { name: typeName, exact: true }) });
  await typeRow.getByRole('cell', { name: 'Active', exact: true }).waitFor();
  await typeRow.getByRole('button', { name: 'Edit ' + typeName }).click();
  typeForm = page.getByRole('dialog', { name: 'Edit ticket type' });
  await typeForm.getByLabel('Active', { exact: true }).uncheck();
  await typeForm.getByRole('button', { name: 'Save type' }).click();
  await typeRow.getByRole('cell', { name: 'Archived', exact: true }).waitFor();
  await page.reload();
  await page.getByLabel('Find a ticket type').fill(typeName);
  await typeRow.getByRole('cell', { name: 'Archived', exact: true }).waitFor();
  if (await desktopMenu.getAttribute('inert') !== null) await page.getByRole('button', {name:'Open menu',exact:true}).click();
  await desktopMenu.getByRole('link', { name: 'Operations', exact: true }).click();
  const ticketSelect = page.getByLabel('Support ticket');
  await ticketSelect.selectOption(session.ticketId);
  const deliveries = page.getByRole('row').filter({hasText:session.deliveryId});
  await deliveries.getByText('delivered', {exact:true}).waitFor();
  if (dense) await deliveries.getByText('Linked', {exact:true}).waitFor();
  await shot('operations-desktop');
  for (const kind of ['Collections', 'Bags']) {
    await page.getByRole('button', {name:kind, exact:true}).click();
    await page.getByText('No matching records for this verified account.', {exact:true}).waitFor();
  }
  const firstPage = await api('/customers/matter%3A0007/context');
  assert.equal(firstPage.status, 200);
  assert.equal(firstPage.body.data.conversationOffset, 0);
  assert.equal((await api('/customers/matter%3A0007/context?conversationOffset=invalid')).status, 400);

  await desktopMenu.getByRole('link', { name: 'Inbox', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search conversations' }).waitFor();
  await desktopMenu.getByRole('button', { name: 'Collapse menu' }).click();

  // The older grouped anchor has no raw customerId. It must still use the
  // verified exact native contact, retain 0007 and show both subscriptions.
  await page.goto(root + '/inbox?conversation=' + session.olderConversationId);
  await page.getByLabel('Account and linked tickets').getByRole('link', {name:customerName, exact:true}).waitFor();
  assert.match(await page.locator('.chat-header').innerText(), /user_id 0007/);
  assert.equal(await page.locator('.desk-plans li').count(), 2);
  if (dense) {
    await page.getByRole('button', { name: 'View all 6 subscriptions' }).click();
    assert.equal(await page.locator('.desk-plans li').count(), 6);
    await page.getByRole('button', { name: 'Show fewer subscriptions' }).click();
    assert.equal(await page.locator('.desk-plans li').count(), 2);
  }
  await page.getByAltText('Captured message attachment').waitFor();
  assert.ok(await page.getByAltText('Captured message attachment').evaluate(image => image.complete && image.naturalWidth > 0));
  await shot('inbox-desktop');

  // The source-only legacy creation fixture obtains its user_id on the server.
  let ticket = (await api('/requests/' + session.ticketId)).body.data;
  assert.equal(ticket.user_id, '0007');
  await page.goto(root + '/tickets/' + session.ticketId);
  await page.getByRole('button', { name: 'Add progress note', exact: true }).click();
  await page.getByLabel('Progress next action', { exact: true }).fill('Verify the exact delivery address with the recorded delivery');
  await page.getByLabel('Progress note', { exact: true }).fill('Fictional rehearsal: checked source message and exact account 0007.');
  ticket = await saveAndRead('Save progress', session.ticketId);
  assert.equal(ticket.nextAction.action, 'Verify the exact delivery address with the recorded delivery');
  await page.reload();
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await page.getByText('Fictional rehearsal: checked source message and exact account 0007.', { exact: true }).waitFor();

  // Start a cancellation case from its exact message, then use the existing
  // guided action commands through the new ticket page and reload persistence.
  await page.goto(root + '/inbox?conversation=' + session.conversationId + '&message=' + session.cancellationMessageId);
  const message = page.locator('[data-message-id="' + session.cancellationMessageId + '"]');
  await message.getByRole('button', { name: 'Create ticket', exact: true }).click();
  const intake = page.locator('form.support-form');
  await intake.getByLabel('Subject', { exact: true }).fill('Fictional cancellation request');
  await intake.getByLabel(/^Kind/).selectOption('inquiry');
  await intake.getByLabel(/^Topic/).selectOption('tag_plan');
  await intake.getByLabel(/^Issue detail/).selectOption('cancellation');
  await intake.getByLabel(/^Assigned to/).selectOption(session.user._id);
  await intake.getByLabel('Next action', { exact: true }).fill('Check the requested cancellation and remaining entitlements');
  const nextDay = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  await intake.getByLabel('Due in Dubai', { exact: true }).fill(nextDay + 'T10:00');
  const created = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/customer-service/requests');
  await intake.getByRole('button', { name: 'Create ticket', exact: true }).click();
  const creation = await created;
  assert.equal(creation.status(), 200, await creation.text());
  const cancellation = (await creation.json()).data;
  assert.equal(cancellation.user_id, '0007');
  assert.equal(cancellation.originMessageId, session.cancellationMessageId);
  await page.getByRole('button', { name: 'Work on ticket', exact: true }).click();
  await page.getByRole('button', { name: 'Update', exact: true }).click();
  await page.getByLabel('Cancellation effective date', { exact: true }).fill(nextDay);
  await page.getByLabel('What happens next?', { exact: true }).fill('Check remaining dated deliveries before confirming cancellation');
  ticket = await saveAndRead('Save update', cancellation._id);
  assert.equal(ticket.topicDetails.effectiveDate, nextDay);
  await page.reload();
  await page.getByRole('button', { name: 'Work on ticket', exact: true }).click();
  await page.getByRole('button', { name: 'Resolve', exact: true }).click();
  const outcomes = await page.getByLabel('What happened?', { exact: true }).locator('option').evaluateAll(options => options.map(option => option.value));
  assert.ok(outcomes.includes('cancellation:cancelled'));
  assert.ok(!outcomes.includes('refund:refund_processed'));
  await page.getByLabel('What happened?', { exact: true }).selectOption('cancellation:cancelled');
  await page.getByLabel('Cancellation effective date', { exact: true }).fill(nextDay);
  await page.getByLabel('Customer informed', { exact: true }).check();
  await page.getByLabel('Completion record / reference', { exact: true }).fill('FICTIONAL-ADMIN-CONFIRMATION-0007');
  await page.getByText(/Saving this form does not cancel a plan or issue a refund/).waitFor();
  await shot('cancellation-action-desktop');
  ticket = await saveAndRead('Save outcome', cancellation._id);
  assert.equal(ticket.status, 'resolved');
  assert.equal(ticket.resolution.evidenceReference, 'FICTIONAL-ADMIN-CONFIRMATION-0007');
  assert.equal((await api('/customers/matter%3A0007/context')).body.data.subscriptions.find(s => s.subscriptionId === 'fictional-sub-current').status, 'active', 'Recorded case outcome is distinct from a subscription mutation.');
  await page.reload();
  await page.getByRole('button', { name: 'Reopen ticket', exact: true }).waitFor();
  assert.equal((await api('/requests/' + session.ticketId)).body.data.status, 'open', 'Sibling ticket remains open.');

  await page.goto(root + '/users/0007?tab=Tickets');
  await page.getByRole('link', { name: 'Fictional cancellation request', exact: true }).waitFor();
  assert.match(await page.locator('.account-table').innerText(), /resolved/i);
  await page.getByRole('button', { name: 'Subscriptions', exact: true }).click();
  await page.locator('.account-table').getByText('fictional-sub-current', { exact: true }).waitFor();
  assert.equal(await page.locator('.account-table tbody tr').count(), dense ? 6 : 2);
  await page.getByRole('button', { name: 'Conversations', exact: true }).click();
  await page.locator('.account-table').getByText('Recorded contact; rechecked on opening', { exact: true }).waitFor();
  assert.match(await page.locator('.account-table').innerText(), /Recorded contact; rechecked on opening/);
  await shot('customer-profile-desktop');

  // A second authenticated staff session sees its own assignment after a real
  // reassignment. The first session cannot grant the denied account any access.
  const reviewer = await sessionFor('reviewer');
  await page.goto(root + '/tickets/' + session.ticketId);
  await page.getByRole('button', { name: 'Change owner', exact: true }).click();
  await page.getByLabel('New ticket owner', { exact: true }).selectOption(reviewer.user._id);
  await page.getByLabel('Ownership change reason', { exact: true }).fill('Fictional staff handoff for persistence verification');
  await saveAndRead('Save owner', session.ticketId);
  const reviewerContext = await staffContext(reviewer);
  const reviewerPage = await reviewerContext.newPage();
  await reviewerPage.goto(root + '/tickets/' + session.ticketId);
  await reviewerPage.getByRole('button', { name: 'Work on ticket', exact: true }).waitFor();
  await reviewerPage.getByLabel('Ticket information').getByRole('link', { name: customerName, exact: true }).waitFor();
  assert.ok([403, 404].includes((await api('/requests/' + cancellation._id, reviewer)).status), 'Unassigned ticket remains inaccessible.');
  const denied = await sessionFor('denied');
  assert.equal((await api('/workspace/tickets', denied)).status, 403);
  assert.equal((await api('/customers/matter%3A0007/context', denied)).status, 403);

  // Reopen requires the chosen customer message and persists the next step.
  await page.goto(root + '/tickets/' + cancellation._id);
  await page.getByRole('button', { name: 'Reopen ticket', exact: true }).click();
  await page.getByLabel('Why reopen this issue?', { exact: true }).fill('Fictional customer requests an effective-date review');
  await page.getByLabel('Related customer message', { exact: true }).selectOption(session.cancellationMessageId);
  await page.getByRole('button', { name: 'Update', exact: true }).click();
  await page.getByLabel('Cancellation effective date', { exact: true }).fill(nextDay);
  await page.getByLabel('What happens next?', { exact: true }).fill('Recheck the recorded date without cancelling again');
  await page.getByLabel('Check again · Dubai', { exact: true }).fill(nextDay + 'T10:00');
  ticket = await saveAndRead('Save update', cancellation._id);
  assert.equal(ticket.status, 'open');
  await page.reload();
  await page.getByRole('button', { name: 'Work on ticket', exact: true }).waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Work on ticket', exact: true }).click();
  await page.getByRole('button', { name: 'Update', exact: true }).click();
  await page.getByLabel('Cancellation effective date', { exact: true }).waitFor();
  await page.getByLabel('Cancellation effective date', { exact: true }).scrollIntoViewIfNeeded();
  const mobileDate = await page.getByLabel('Cancellation effective date', { exact: true }).boundingBox();
  assert.ok(mobileDate.x >= 0 && mobileDate.x + mobileDate.width <= 390, 'Mobile action input fits the visible panel.');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'No mobile page overflow.');
  await shot('cancellation-action-mobile');
  await page.goto(root + '/inbox?conversation=' + session.conversationId);
  await page.locator('.chat-header').getByText(/user_id 0007/).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'No mobile Inbox overflow.');
  await shot('inbox-mobile');
  await page.getByRole('button',{name:'Open menu',exact:true}).click();
  const mobileMenu = page.getByRole('dialog');
  await mobileMenu.getByRole('link',{name:'Tickets',exact:true}).click();
  await page.getByRole('heading',{name:'Tickets',exact:true}).waitFor();
  assert.equal(await mobileMenu.count(),0,'Mobile navigation closes after changing views.');
  await page.getByLabel('Search tickets').fill('Delivery at the old address');
  await page.getByRole('link',{name:'Delivery at the old address',exact:true}).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),'Mobile filtered ticket list fits.');
  console.log('PASS: ticket type creation and archival after reload, verified delivery and empty collection/bag records, account history first page and invalid offset, native mobile menu and ticket search.');
  await page.setViewportSize({width:1440,height:1000});
  const reportResponse = page.waitForResponse(res => new URL(res.url()).pathname === '/api/customer-service/request-report', {timeout:15000});
  await page.goto(preview.url + '/customer-service/reporting?period=all');
  let openRequests;
  try {
    const response = await reportResponse;
    assert.equal(response.status(),200,'Report response: '+response.status());
    openRequests = (await response.json()).data.outcomeCounts.pending;
    assert.ok(Number(openRequests) > 0);
    await page.getByRole('navigation',{name:'Outcome drilldowns'}).waitFor();
  } catch (error) {
    const headings = await page.getByRole('heading').allTextContents();
    const alerts = await page.getByRole('alert').allTextContents();
    throw Error('Reporting failed on '+new URL(page.url()).pathname+'; headings '+JSON.stringify(headings)+'; alerts '+JSON.stringify(alerts)+'; browser errors '+JSON.stringify(pageErrors),{cause:error});
  }
  const drilldowns = page.getByRole('navigation',{name:'Outcome drilldowns'});
  const filteredReport = page.waitForResponse(res => new URL(res.url()).searchParams.get('outcomeGroup') === 'pending' && new URL(res.url()).pathname === '/api/customer-service/request-report');
  await drilldowns.getByRole('button',{name:'Still open ' + openRequests,exact:true}).click();
  assert.equal((await filteredReport).status(),200);
  const reportRow = page.getByRole('row').filter({hasText:'Fictional cancellation request'});
  const sourceLink = reportRow.getByRole('link',{name:'Open request',exact:true});
  await sourceLink.waitFor();
  const evidence = new URL(await sourceLink.getAttribute('href'), preview.url);
  assert.equal(evidence.searchParams.get('request'),cancellation._id);
  assert.equal(evidence.searchParams.get('conversation'),session.conversationId);
  await shot('reporting-desktop');
  await sourceLink.click();
  await page.getByLabel('Search customer service').waitFor();
  await page.getByText('I would like to cancel my subscription. Please check the effective date.',{exact:true}).first().waitFor();
  await shot('legacy-inbox-desktop');
  console.log('PASS: an open saved request appears in the Reporting outcome drilldown and opens its original captured Inbox conversation.');
  // A fresh verified contact has no tickets or review assignments. The
  // delegated assigner can create its first ticket without a profile read.
  const delegate = await sessionFor('delegate');
  const freshCustomer = 'Fictional first-ticket customer';
  const subject = 'First delegated delivery inquiry';
  const scope = { source: 'gallabox', scope: 'fixture:channel' };
  const customerId = 'matter:0042';
  const externalContactId = 'first-delegated-contact';
  const observed = new Date();
  registerFixture('0042', freshCustomer);
  await preview.seed('servicesourcecontacts', { ...scope, customerId, externalContactId, matchState: 'matched' });
  const freshConversation = new mongoose.Types.ObjectId();
  await preview.seed('serviceconversations', { _id: freshConversation, ...scope, customerId, customerName: freshCustomer,
    externalConversationId: 'first-delegated-thread', lastMessageAt: observed,
    sourceMetadata: { externalContactId, identityMatch: { kind: 'current_contact', method: 'exact_email' }, providerInbox: { status: 'open' } } });
  const freshMessage = await preview.seed('servicemessages', { ...scope, conversationId: freshConversation,
    externalMessageId: 'first-delegated-message', authorType: 'customer', authorName: freshCustomer,
    sentAt: observed, type: 'text', text: 'Please check my first scheduled delivery.' });
  const profilePath = '/customers/' + encodeURIComponent(customerId) + '/context';
  const originalHistory = await api('/workspace/tickets?user_id=0042&view=all');
  assert.equal(originalHistory.status, 200);
  assert.equal(originalHistory.body.data.tickets.length, 0);
  assert.equal((await api(profilePath, delegate)).status, 403);
  const delegatedContext = await staffContext(delegate);
  const delegatedPage = await delegatedContext.newPage();
  delegatedPage.on('pageerror', error => pageErrors.push(error.message));
  await delegatedPage.goto(root + '/inbox?conversation=' + freshConversation + '&message=' + freshMessage);
  await delegatedPage.locator('[data-message-id="' + freshMessage + '"]').getByRole('button', { name: 'Create ticket', exact: true }).click();
  const firstIntake = delegatedPage.locator('form.support-form');
  await firstIntake.getByLabel('Subject', { exact: true }).fill(subject);
  await firstIntake.getByLabel(/^Kind/).selectOption('inquiry');
  await firstIntake.getByLabel(/^Topic/).selectOption('tag_delivery');
  await firstIntake.getByLabel(/^Issue detail/).selectOption('late_delivery');
  await firstIntake.getByLabel(/^Assigned to/).selectOption(delegate.user._id);
  await firstIntake.getByLabel('Next action', { exact: true }).fill('Check the scheduled delivery date');
  await firstIntake.getByLabel('Due in Dubai', { exact: true }).fill(nextDay + 'T10:00');
  const firstSaved = delegatedPage.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/customer-service/requests');
  await firstIntake.getByRole('button', { name: 'Create ticket', exact: true }).click();
  const firstResponse = await firstSaved;
  assert.equal(firstResponse.status(), 200, await firstResponse.text());
  assert.equal(Object.hasOwn(firstResponse.request().postDataJSON(), 'user_id'), false);
  const firstTicket = (await firstResponse.json()).data;
  assert.equal(firstTicket.originMessageId, freshMessage);
  assert.equal(firstTicket.ownerId, delegate.user._id);
  assert.equal(firstTicket.user_id, '0042');
  await delegatedPage.waitForURL(root + '/tickets/' + firstTicket._id);
  await delegatedPage.reload();
  const inspector = delegatedPage.getByLabel('Ticket information');
  await inspector.getByText('0042', { exact: true }).waitFor();
  await inspector.getByRole('link', { name: freshCustomer, exact: true }).click();
  await delegatedPage.getByRole('navigation', { name: 'Account sections' }).getByRole('button', { name: 'Tickets', exact: true }).click();
  const historyLink = delegatedPage.locator('.account-table').getByRole('link', { name: subject, exact: true });
  await historyLink.waitFor();
  await delegatedPage.reload();
  await historyLink.waitFor();
  assert.equal(await historyLink.getAttribute('href'), '/customer-service/workspace/tickets/' + firstTicket._id);
  assert.equal(await delegatedPage.locator('.account-table tbody tr').count(), 1);
  assert.equal((await api(profilePath, reviewer)).status, 403);
  assert.equal((await api('/customers/matter%3A0007/context', delegate)).status, 403);
  await delegatedContext.close();
  console.log('PASS: first delegated Inbox ticket, omitted browser User ID, persisted 0042, customer ticket history after reload, and unrelated profile access denied.');
  assert.deepEqual(pageErrors, []);
  // The existing app-wide form observer also tries its local capture endpoint.
  // This fixture leaves that unrelated endpoint unmounted; it is not audit
  // persistence evidence and cannot reach an external system.
  const businessMutations = mutations.filter(path => path !== '/api/traceability/capture');
  assert.ok(businessMutations.every(path => path === '/api/customer-service/requests/definitions/ticket-types' || /^\/api\/customer-service\/requests(?:\/[^/]+\/commands)?$/.test(path)), 'Only support business commands were sent: ' + JSON.stringify([...new Set(businessMutations)]));
  console.log('PASS: compiled desktop/mobile workspace, exact 0007 identity, old grouped anchor, media decode, subscription history, source-linked intake, persisted progress and guided cancellation records, reload, resolved history, sibling preservation, reassignment and independent staff session, denied access, reopen, and no provider/operational mutations.');
  console.log('LIMITS: synthetic account and operational data; Google font CSS uses system fallback, service worker blocked. No live identity, cancellation execution, provider delivery, deployment, physical-device or staff acceptance is established.');
} finally {
  await browser?.close();
  await preview.stop();
}
