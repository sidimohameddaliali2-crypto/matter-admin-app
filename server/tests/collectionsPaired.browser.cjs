const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = 'http://127.0.0.1:4011';
const results = process.env.NATIVE_RESULTS_DIR;
assert.ok(results, 'Provide the native evidence directory.');
let phase = 'fixture_read';

async function readFixture(endpoint) {
  const response = await fetch(origin + '/__fixture__/' + endpoint);
  assert.equal(response.status, 200);
  return response.json();
}

async function writeMarker(name, content) {
  const target = path.join(results, name);
  await fs.writeFile(target + '.tmp', JSON.stringify(content, null, 2));
  await fs.rename(target + '.tmp', target);
}

async function waitForPhone(marker, timeout = 5 * 60_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try { await fs.access(path.join(results, marker)); return; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Timed out waiting for ' + marker);
}

async function selectServiceDay(page, day) {
  await page.getByRole('button', { name: /^Choose date range,/ }).click();
  const dates = page.getByRole('dialog', { name: 'Collection dates' });
  await dates.getByRole('button', { name: 'Select custom date range' }).click();
  const cell = dates.locator('[data-day="' + day + '"] button');
  if (!await cell.count()) {
    const first = await dates.locator('[data-day]').first().getAttribute('data-day');
    await dates.getByRole('button', { name: day < first ? /previous month/i : /next month/i }).click();
  }
  await cell.click();
  await cell.click();
  await dates.getByRole('button', { name: 'Apply range' }).click();
}

function statusButton(page, label) {
  return page.getByRole('navigation', { name: 'Pickup status' })
    .getByRole('button', { name: new RegExp('^' + label + ' \\d+$') });
}

async function assignPickup(page, row, pickupId, currentLabel, targetDriver, targetLabel) {
  await row.getByRole('button', { name: /^Details for / }).click();
  const details = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Close details' }) });
  await details.getByRole('button', { name: currentLabel, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Assign collection driver' });
  await dialog.getByLabel('Driver', { exact: true }).selectOption({ value: targetDriver.id });
  const responsePromise = page.waitForResponse(response => {
    if (response.url() !== origin + '/api/deliveries/assign-driver' || response.request().method() !== 'PATCH') return false;
    const data = response.request().postDataJSON();
    return data.deliveryIds?.length === 1 && data.deliveryIds[0] === pickupId &&
      data.driverId === targetDriver.id && Boolean(data.expectedUpdatedAt) && Boolean(data.operationId);
  });
  await dialog.getByRole('button', { name: 'Save driver', exact: true }).click();
  const response = await responsePromise;
  const acknowledgedAt = Date.now();
  assert.equal(response.status(), 200, 'Version-checked fixture assignment must succeed.');
  await dialog.waitFor({ state: 'hidden' });
  await details.getByRole('button', { name: 'Close details' }).click();
  await row.getByText(targetLabel, { exact: true }).waitFor();
  return { driverId: targetDriver.id, acknowledgedAt };
}

async function checkAssignmentJourney(context, previousPage, info, crashes) {
  const pickup = info.assignmentPickup;
  assert.equal(pickup?.customerName, 'Paired Assignment');
  const page = await context.newPage();
  try {
    page.on('pageerror', error => crashes.push(error.name));
    page.setDefaultTimeout(20_000);
    await page.goto(origin + '/collections');
    const serviceDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(pickup.scheduledTime));
    await selectServiceDay(page, serviceDate);
    await statusButton(page, 'All').click();
    const row = page.getByRole('row').filter({ hasText: pickup.customerName });
    await row.getByText('Need a driver', { exact: true }).waitFor();
    phase = 'wait_for_phone_roster';
    await waitForPhone('phone-ready.json');
    phase = 'assign_phone_driver';
    const assigned = await assignPickup(page, row, pickup.id, 'Assign driver', info.driverA, 'Fixture driverA Test');
    await writeMarker('web-assigned.json', { requestId: pickup.id, ...assigned });
    await waitForPhone('phone-assigned.json');
    phase = 'reassign_other_driver';
    const removed = await assignPickup(page, row, pickup.id, 'Change driver', info.driverB, 'Fixture driverB Test');
    await writeMarker('web-removed.json', { requestId: pickup.id, ...removed });
    await waitForPhone('phone-removed.json');
    phase = 'reassign_while_phone_backgrounded';
    await waitForPhone('phone-background.json');
    const background = await assignPickup(page, row, pickup.id, 'Change driver', info.driverA, 'Fixture driverA Test');
    await writeMarker('web-missed-assigned.json', { requestId: pickup.id, ...background });
    await waitForPhone('phone-recovered.json');
    phase = 'finish_assignment_journey';
    const final = await assignPickup(page, row, pickup.id, 'Change driver', info.driverB, 'Fixture driverB Test');
    const state = await readFixture('state');
    assert.equal(String(state.deliveries.find(record => record._id === pickup.id)?.driver), info.driverB.id);
    await previousPage.bringToFront();
    await writeMarker('web-assignment-finished.json', { requestId: pickup.id, serviceDate, assigned, removed, background, final });
  } finally {
    await page.close();
  }
}

async function checkMultiBagPickup(page, info, crashes) {
  const pickup = info.successPickup;
  assert.equal(pickup?.customerName, 'Paired Multi Bag');
  assert.equal(new Set(pickup.bagIds).size, 2);
  const serviceDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(info.assignmentPickup.scheduledTime));
  phase = 'wait_for_native_multibag';
  await waitForPhone('phone-multibag-ready.json', 12 * 60_000);
  phase = 'assign_native_multibag';
  await page.setViewportSize({ width: 1440, height: 900 });
  await selectServiceDay(page, serviceDate);
  await statusButton(page, 'All').click();
  const row = page.getByRole('row').filter({ hasText: pickup.customerName });
  await row.getByText('Fixture driverB Test', { exact: true }).waitFor();
  await assignPickup(page, row, pickup.id, 'Change driver', info.driverA, 'Fixture driverA Test');
  await page.getByRole('region', { name: 'Pickup progress' }).getByText('0 / 2', { exact: true }).waitFor();
  await row.getByRole('button', { name: 'Details for ' + pickup.customerName }).click();
  const drawer = page.getByRole('dialog', { name: pickup.customerName });
  await drawer.getByText('In progress', { exact: true }).waitFor();
  await page.waitForFunction(() => !document.querySelector('.collection-drawer [role=status]'));
  phase = 'observe_native_multibag';
  await page.evaluate(customerName => {
    const observer = new MutationObserver(() => {
      const target = [...document.querySelectorAll('.pickup-register tbody tr')]
        .find(item => item.querySelector('button.name')?.textContent === customerName);
      const fields = Object.fromEntries([...document.querySelectorAll('.collection-evidence dt')]
        .map(item => [item.textContent, item.nextElementSibling?.textContent]));
      const completed = document.querySelector('.metrics .completion b')?.textContent;
      if (target?.cells[4]?.textContent !== 'Pickup recorded' ||
          fields.Outcome !== 'Pickup recorded' || fields['Driver-reported bags'] !== '2' ||
          fields['Validated labels'] !== '2' || fields['Evidence method'] !== 'Driver submission' ||
          fields.Reconciliation !== 'Not verified' || completed !== '1 / 2') return;
      window.pairedMultiBagRenderedAt = Date.now();
      observer.disconnect();
    });
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
  }, pickup.customerName);
  await writeMarker('web-multibag-assigned.json', { requestId: pickup.id, serviceDate });
  await page.waitForFunction(() => Number.isFinite(window.pairedMultiBagRenderedAt), undefined, { timeout: 4 * 60_000 });
  const renderedAt = await page.evaluate(() => window.pairedMultiBagRenderedAt);
  phase = 'verify_native_multibag_receipt';
  const state = await readFixture('state');
  const persisted = state.deliveries.find(record => record._id === pickup.id);
  assert.equal(persisted?.status, 'collected');
  const receipt = persisted.collectionDetails.completionReceipt;
  assert.equal(String(receipt?.actor), info.driverA.id);
  assert.equal(persisted.collectionDetails.reportedQuantity, 2);
  assert.equal(persisted.collectionDetails.validatedLabelCount, 2);
  assert.deepEqual([...new Set(persisted.proof?.returnedBags)].sort(), [...new Set(pickup.bagIds)].sort());
  assert.ok(persisted.collectionDetails.collectedPhotoUrl, 'The actual collection requires its linked photo.');
  assert.notEqual(persisted.collectionRefund?.status, 'refunded');
  const notice = state.successCommitNotice;
  assert.equal(notice?.requestId, pickup.id);
  assert.equal(notice.eventId, receipt.eventId);
  const committedAt = Number(notice.at);
  const latencyMs = renderedAt - committedAt;
  assert.ok(Number.isFinite(latencyMs) && latencyMs >= 0 && latencyMs < 5000,
    'Foreground multi-bag row, drawer and summary took ' + latencyMs + ' ms after the post-commit notice.');
  await drawer.getByRole('link', { name: 'View collection photo' }).waitFor();
  await page.screenshot({ path: path.join(results, 'collections-multibag-detail.png'), fullPage: true });
  await drawer.getByRole('button', { name: 'Close details' }).click();
  await statusButton(page, 'Completed').click();
  await row.getByText('2 validated labels', { exact: true }).waitFor();
  await row.getByRole('cell', { name: '2', exact: true }).last().waitFor();
  const collectedClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' })
    .format(new Date(receipt.occurredAt));
  await row.getByRole('cell', { name: collectedClock, exact: true }).waitFor();
  const exported = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = await exported;
  const csv = await fs.readFile(await download.path(), 'utf8');
  const lines = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const fields = line => line.slice(1, -1).split('","');
  const headers = fields(lines[0]);
  const matches = lines.slice(1).map(fields).filter(values => values[0] === pickup.customerName);
  assert.equal(matches.length, 1);
  const exportedRow = Object.fromEntries(headers.map((name, i) => [name, matches[0][i]]));
  assert.equal(exportedRow['Customer ID'], persisted.customerId);
  assert.equal(exportedRow['Driver-reported bags'], '2');
  assert.equal(exportedRow['Validated distinct labels'], '2');
  assert.equal(exportedRow['Evidence method'], 'Driver submission');
  await page.screenshot({ path: path.join(results, 'collections-completed.png'), fullPage: true });
  assert.deepEqual(crashes, [], 'Compiled web app raised a runtime exception.');
  await writeMarker('web-multibag.json', {
    requestId: pickup.id, serviceDate, eventId: receipt.eventId, serverReceipt: receipt.receivedAt,
    postCommitNoticeAt: new Date(committedAt).toISOString(), rowDetailAndSummaryAt: new Date(renderedAt).toISOString(),
    commitNoticeToRenderMs: latencyMs, receiptToRenderMs: renderedAt - Date.parse(receipt.receivedAt),
    reportedQuantity: 2, validatedLabelCount: 2, completed: 1, assigned: 2, reconciliation: 'not_verified',
  });
}

function traceBrowser(context) {
  const recent = [];
  const add = event => {
    recent.push({ phase, ...event });
    if (recent.length > 70) recent.shift();
  };
  const route = url => {
    const target = new URL(url);
    if (target.origin !== origin) return 'external';
    if (target.pathname.startsWith('/static/')) {
      return target.pathname.replace(/[^/]+$/, name => /^[A-Za-z0-9._-]+$/.test(name) ? name : 'asset');
    }
    const known = ['/manifest.json', '/collections', '/login', '/dashboard', '/api/auth/login', '/api/auth/me',
      '/api/collections', '/api/collections/people', '/api/collections/summary', '/api/deliveries/assign-driver', '/socket.io/'];
    if (known.includes(target.pathname)) return target.pathname;
    return target.pathname.startsWith('/api/collections/') ? '/api/collections/:record' : 'other';
  };
  context.on('response', response => {
    const name = route(response.url());
    if (name !== 'external' && name !== 'other') add({ path: name, status: response.status() });
  });
  context.on('requestfailed', request => {
    const name = route(request.url());
    if (name !== 'external') add({ path: name, failed: true });
  });
  const runtimeError = (source, text) => {
    const message = String(text);
    const reason = message.match(/(?:[\w$]{1,48} is (?:not defined|not a function)|Cannot (?:read|set) properties of (?:null|undefined) \((?:reading|setting) '[\w$]{1,48}'\)|Minified React error #\d+|Loading (?:CSS )?chunk [\w-]+ failed|Cannot access '[\w$]{1,48}' before initialization)/);
    const frames = [...message.matchAll(/\/static\/js\/([A-Za-z0-9._-]+\.js):([0-9]+):([0-9]+)/g)]
      .slice(0, 3).map(match => match[1] + ':' + match[2] + ':' + match[3]);
    if (reason || frames.length) add({ source, reason: reason?.[0] || 'JavaScript exception', frames });
  };
  context.on('page', page => {
    page.on('pageerror', error => runtimeError('uncaught', error.stack || error.message));
    page.on('console', async message => {
      if (message.type() !== 'error') return;
      runtimeError('console', message.text());
      for (const arg of message.args()) {
        const stack = await arg.evaluate(value => value instanceof Error ? value.stack : null).catch(() => null);
        if (stack) runtimeError('caught', stack);
      }
    });
  });
  return async page => {
    const currentPath = route(page.url());
    const allowedLabels = ['Email address', 'Password', 'Sign in', 'Try again', 'Collections', 'Add collection',
      'Refresh', 'Details', 'Save driver', 'Go back', 'Need a driver', 'Completed'];
    const controls = await page.locator('label,button,h1,h2,input').evaluateAll((elements, allowed) =>
      [...new Set(elements.flatMap(el => {
        if (el.tagName === 'INPUT') return ['input:' + el.type];
        const label = (el.getAttribute('aria-label') || el.textContent || '').trim();
        return allowed.includes(label) ? [label] : [];
      }))], allowedLabels).catch(() => []);
    await writeMarker('web-bootstrap-diagnostics.json', { phase, pathname: currentPath, controls, recent });
    if (['/login', '/collections', '/dashboard'].includes(currentPath)) {
      await page.screenshot({ path: path.join(results, 'web-failure-view.png'), timeout: 5000,
        mask: [page.locator('input,textarea'), page.getByText(/@example\.invalid|eyJ[a-zA-Z0-9_-]{12}/)] }).catch(() => {});
    }
  };
}

async function staffSession(page, admin) {
  phase = 'staff_session_fixture_origin';
  const landing = await page.goto(origin + '/manifest.json', { waitUntil: 'domcontentloaded' });
  assert.equal(landing?.status(), 200, 'The fixture must serve the compiled client manifest.');
  phase = 'staff_session_http_authentication';
  const verified = await page.evaluate(async ({ id, email, password }) => {
    const response = await fetch('/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
    });
    if (!response.ok) return { loginStatus: response.status };
    const { data } = await response.json();
    if (typeof data?.token !== 'string' || !data.token || data.user?._id !== id || data.user.role !== 'admin' ||
        data.user.permissions?.deliveries !== true) return { loginStatus: response.status, verified: false };
    const me = await fetch('/api/auth/me', { headers: { Authorization: 'Bearer ' + data.token } });
    if (!me.ok) return { loginStatus: response.status, meStatus: me.status };
    const current = (await me.json()).data?.user;
    if (current?._id !== id || current.role !== 'admin' || current.permissions?.deliveries !== true) {
      return { loginStatus: response.status, meStatus: me.status, verified: false };
    }
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(current));
    return { loginStatus: response.status, meStatus: me.status, verified: true };
  }, { id: admin.id, email: admin.email, password: admin.password });
  assert.deepEqual(verified, { loginStatus: 200, meStatus: 200, verified: true },
    'A real disposable staff session with the Collections permission is required.');
}

async function run() {
  const info = await readFixture('info');
  assert.equal(info.admin.email, 'admin@example.invalid');
  const serviceDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(info.collection.scheduledTime));
  await fs.mkdir(results, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  let recordFailure;
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Dubai', serviceWorkers: 'block',
    });
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === 'https://photos.example.invalid' && route.request().resourceType() === 'image') {
        const match = /^\/photos\/(delivery-[a-f0-9]{64}\.(?:jpg|png|webp|heic))$/.exec(url.pathname);
        if (!match || url.search) return route.abort();
        const stored = await context.request.get(origin + '/__fixture__/photo/' + match[1], { maxRedirects: 0 });
        return route.fulfill({ response: stored });
      }
      if (url.origin === 'https://fonts.googleapis.com' && route.request().resourceType() === 'stylesheet') {
        return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      }
      return url.origin === origin || url.protocol === 'data:' ? route.continue() : route.abort();
    });
    const diagnostics = traceBrowser(context);
    const page = await context.newPage();
    recordFailure = () => diagnostics(page);
    page.setDefaultTimeout(20_000);
    const crashes = [];
    page.on('pageerror', error => crashes.push(error.name));
    await staffSession(page, info.admin);
    phase = 'compiled_collections_navigation';
    const documentResponse = await page.goto(origin + '/collections', { waitUntil: 'domcontentloaded' });
    assert.equal(documentResponse?.status(), 200, 'The fixture must serve the Collections SPA.');
    phase = 'compiled_collections_heading';
    await page.getByRole('heading', { name: 'Bag collections', exact: true }).waitFor();
    phase = 'open_assigned_collection';
    await selectServiceDay(page, serviceDate);
    await statusButton(page, 'All').click();
    const assignment = page.getByRole('row').filter({ hasText: 'Synthetic Customer' });
    await assignment.getByText('In progress', { exact: true }).waitFor();
    await page.locator('.schedule small').filter({ hasText: /^Updated/ }).waitFor();
    await page.screenshot({ path: path.join(results, 'collections-assigned.png'), fullPage: true });
    await assignment.getByRole('button', { name: 'Details for Synthetic Customer' }).click();
    const drawer = page.getByRole('dialog', { name: 'Synthetic Customer' });
    await drawer.getByRole('button', { name: 'Edit expected bags' }).waitFor();
    await page.waitForFunction(() => !document.querySelector('.collection-drawer [role=status]'));
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        const row = [...document.querySelectorAll('.pickup-register tbody tr')]
          .find(item => item.textContent.includes('Synthetic Customer'));
        const drawerOutcome = [...document.querySelectorAll('.collection-evidence dt')]
          .find(item => item.textContent === 'Outcome')?.nextElementSibling;
        if (row?.cells[4]?.textContent !== 'No bags available' ||
            drawerOutcome?.textContent !== 'No bags available') return;
        window.pairedCollectionRenderedAt = Date.now();
        observer.disconnect();
      });
      observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    });
    phase = 'observe_phone_commit';
    await writeMarker('web-ready.json', { serviceDate, requestId: info.collection.id });
    await checkAssignmentJourney(context, page, info, crashes);
    phase = 'observe_phone_commit';
    await page.waitForFunction(() => Number.isFinite(window.pairedCollectionRenderedAt), undefined, { timeout: 12 * 60_000 });
    const renderedAt = await page.evaluate(() => window.pairedCollectionRenderedAt);
    phase = 'verify_receipt_and_latency';
    const state = await readFixture('state');
    const persisted = state.deliveries.find(row => row._id === info.collection.id);
    const receipt = persisted?.collectionDetails?.completionReceipt;
    assert.equal(receipt?.noBagsAvailable, true, 'No-bag attempt requires the real phone receipt.');
    assert.equal(String(receipt.actor), info.driverA.id);
    const receivedAt = Date.parse(receipt.receivedAt);
    const notice = state.collectionCommitNotice;
    assert.equal(notice?.requestId, info.collection.id, 'Post-commit fixture notice missing.');
    assert.equal(notice.eventId, receipt.eventId);
    const committedAt = Number(notice.at);
    const latencyMs = renderedAt - committedAt;
    assert.ok(Number.isFinite(latencyMs) && latencyMs >= 0 && latencyMs < 5000,
      'Foreground row and detail took ' + latencyMs + ' ms after the post-commit notice.');
    const caption = new Intl.DateTimeFormat('en-GB', { day:'numeric', month:'short', year:'numeric', timeZone:'Asia/Dubai' })
      .format(new Date(info.collection.scheduledTime));
    assert.equal(await page.locator('.date-filter .date').getAttribute('aria-label'), 'Choose date range, ' + caption);
    await drawer.getByText('Not verified', { exact: true }).waitFor();
    await drawer.getByRole('button', { name:'View door photo for Synthetic Customer' }).click();
    const door = page.getByRole('dialog', { name:'Door photo for Synthetic Customer' });
    const dimensions = await door.getByRole('img', { name: 'door photo for Synthetic Customer' }).evaluate(async image => {
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    });
    assert.ok(dimensions.every(px => px > 0), 'The original camera photo must decode in the visit viewer.');
    await door.getByText('Driver device camera', {exact:true}).waitFor();
    await door.getByText('Received', {exact:true}).waitFor();
    await door.getByRole('button', { name:'Enlarge', exact:true }).click();
    const lightbox = page.getByRole('dialog', { name:'Enlarged door photo for Synthetic Customer' });
    assert.equal(await lightbox.getByRole('link', { name:'Open original photo' }).getAttribute('href'),
      persisted.collectionDetails.collectedPhotoUrl);
    await lightbox.getByRole('button', { name:'Close photo' }).click();
    await door.getByRole('button', { name:'Close visit details' }).click();
    phase = 'verify_follow_up_and_viewport';
    await page.screenshot({ path: path.join(results, 'collections-no-bags-detail.png'), fullPage: true });
    await drawer.getByRole('button', { name: 'Close details' }).click();
    await statusButton(page, 'Needs follow-up').click();
    await assignment.getByText('No bags available', { exact: true }).waitFor();
    await page.screenshot({ path: path.join(results, 'collections-follow-up.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(results, 'collections-follow-up-narrow.png'), fullPage: true });
    assert.ok(await page.evaluate(() => {
      const table = document.querySelector('[aria-label="Matching collection requests"]');
      return table && table.scrollWidth > table.clientWidth &&
        table.getBoundingClientRect().right <= document.documentElement.clientWidth + 1;
    }), 'The narrow table must scroll within the page.');
    await statusButton(page, 'Completed').click();
    await page.waitForFunction(() => {
      const main = document.querySelector('[aria-label="Collections register"]');
      return main && !main.querySelector('[role=status]') && !main.querySelector('[role=alert]') &&
        (main.querySelector('tbody') || main.textContent.includes('No matching collections.')) &&
        ![...main.querySelectorAll('tbody tr')].some(row => row.textContent.includes('Synthetic Customer'));
    });
    assert.deepEqual(crashes, [], 'Compiled web app raised a runtime exception.');
    await writeMarker('web-foreground.json', {
      requestId: info.collection.id, serviceDate, recordedOutcome: 'no_bags',
      eventId: receipt.eventId, serverReceipt: receipt.receivedAt,
      postCommitNoticeAt: new Date(committedAt).toISOString(), rowAndDetailAt: new Date(renderedAt).toISOString(),
      commitNoticeToRenderMs: latencyMs, receiptToRenderMs: renderedAt - receivedAt,
      classifiedAsFollowUp: true, excludedFromSuccessfulPickups: true,
    });
    await checkMultiBagPickup(page, info, crashes);
  } catch (error) {
    if (recordFailure) await recordFailure().catch(() => {});
    throw error;
  } finally {
    await browser.close();
  }
}
run().catch(async error => {
  await writeMarker('web-failure.json', { phase, error: error.name, message: error.name === 'AssertionError' ? String(error.message).split('\n')[0].slice(0, 200) : 'Browser or fixture step failed.' });
  console.error('Paired web acceptance failed. See web-failure.json.');
  process.exitCode = 1;
});
