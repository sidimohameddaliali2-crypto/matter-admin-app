const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '../../client/build');
let screenshots;
const ids = {
  main: '100000000000000000000001', empty: '100000000000000000000002',
  error: '100000000000000000000003',
  estimated: '100000000000000000000005', outside: '100000000000000000000006',
};
const driver = { _id: '200000000000000000000001', profile: { firstName: 'Example', lastName: 'Driver' } };
const proof = {
  photoUrl: '/fixture-proof/first.svg',
  images: [{ url: '/fixture-proof/first.svg' }, { url: '/fixture-proof/second.svg' }],
  photoCapturedAt: '2026-11-30T20:28:37.000Z',
  receivedAt: '2026-11-30T20:28:40.000Z',
  photoSource: 'camera',
  location: { lat: 25.100892, lng: 55.3, address: 'Fixture residence, Dubai' },
};
const base = {
  company: 'Matter', type: 'Delivery', address: 'Fixture Building, Unit 101, Dubai South, Dubai',
  addressDetails: { city: 'Dubai' }, zone: 'Abu Dhabi', status: 'delivered',
  driver, assignedDriver: driver, scheduledTime: '2026-12-01T02:00:00.000Z',
  completedAt: '2026-11-30T20:28:37.000Z', deliveredTime: '2026-11-30T20:28:37.000Z',
  updatedAt: proof.receivedAt, coordinates: { lat: 25.1, lng: 55.3 },
  trackerVisit: { status: 'no_tracker', checkedAt: '2026-11-30T20:30:08.000Z', radiusMetres: 100 },
};
const sample = {
  ...base, _id: ids.main, customerName: 'Sample Delivery', customerId: 'FIX-0124179', proof,
  trackerVisit: {
    ...base.trackerVisit, status: 'inside_window', evidenceSource: 'truckoom_alerts',
    arrivedAt: '2026-11-30T20:24:09.000Z', departedAt: '2026-11-30T20:32:11.000Z',
    checkedAt: '2026-11-30T20:33:08.000Z', vehicleNo: 'QA-VAN-01',
  },
};
const empty = { ...base, _id: ids.empty, customerName: 'Sample Empty', customerId: 'FIX-0124180', status: 'pending', completedAt: null, deliveredTime: null, proof: null };
const broken = { ...empty, _id: ids.error, customerName: 'Sample Unavailable', customerId: 'FIX-0124181' };
const estimated = {
  ...sample, _id: ids.estimated, customerName: 'Sample Estimated', customerId: 'FIX-0124183',
  proof: { ...proof, location: { ...proof.location, ...base.coordinates } },
  trackerVisit: {
    ...sample.trackerVisit, status: 'gps_visit_observed', evidenceSource: 'truckoom_gps_samples',
    arrivedAt: '2026-11-30T19:58:19.000Z', departedAt: '2026-11-30T20:31:44.000Z',
    gpsMethod: 'gps-observations-v2', gpsSampleCount: 14,
  },
};
const outside = {
  ...estimated, _id: ids.outside, customerName: 'Sample Outside', customerId: 'FIX-0124184',
  trackerVisit: { ...estimated.trackerVisit, status: 'gps_window_review', needsReview: true, arrivedAt: null, departedAt: null },
};
// Handset fixes arrive separately from photo coordinates, capture time and server receipt.
const reportedFixes = new Map([
  [ids.main, { observedAt: '2026-11-30T20:28:31.271Z', accuracyMetres: 8.5 }],
  [ids.estimated, { observedAt: '2026-11-30T20:28:34.500Z', accuracyMetres: 0.08 }],
]);
const rows = [sample, empty, broken, estimated, outside, ...Array.from({ length: 24 }, (_, index) => ({
  ...empty, _id: (10 + index).toString(16).padStart(24, '0'), customerName: 'Fixture Stop ' + String(index + 1).padStart(2, '0'),
  customerId: 'FIX-' + (1000 + index),
}))];
const byId = new Map(rows.map(row => [row._id, row]));
const makeEvent = (number, kind, timestamp, values = {}) => ({
  id: `timeline:fixture-${number}`, kind, source: { type: 'timeline', id: `fixture-${number}` },
  occurredAt: null, recordedAt: timestamp, timestampMeaning: 'recorded_status', actor: null,
  oldValues: {}, newValues: {}, ...values,
});
const events = [
  makeEvent(8, 'delivered', '2026-11-30T20:28:37.000Z', { notes: 'Status updated to delivered' }),
  makeEvent(7, 'driver_assigned', '2026-11-30T14:15:04.000Z', { newValues: { driver: { id: driver._id, name: 'Example Driver' } } }),
  makeEvent(6, 'driver_assigned', '2026-11-30T14:15:01.000Z', { newValues: { driver: { id: driver._id, name: 'Example Driver' } } }),
  makeEvent(5, 'edited', '2026-11-30T14:10:00.000Z', { notes: 'Leave at reception after hours' }),
  makeEvent(4, 'edited', '2026-11-30T10:00:00.000Z', { notes: 'Entry code verified by operations' }),
  makeEvent(3, 'driver_unassigned', '2026-11-30T08:00:00.000Z', { oldValues: { driver: { id: driver._id, name: 'Example Driver' } } }),
  makeEvent(2, 'edited', '2026-11-29T11:00:00.000Z', { notes: 'Use the side entrance' }),
  makeEvent(1, 'created', '2026-11-29T10:00:00.000Z', { notes: 'Record created for the evening route' }),
];
const staff = {
  _id: '300000000000000000000001', role: 'viewer', isActive: true, profile: { firstName: 'Fixture', lastName: 'Staff' },
  permissions: Object.fromEntries(['deliveries', 'dashboard', 'drivers', 'fleet', 'reports', 'customers', 'delivery_changes'].map(key => [key, true])),
};
const imageType = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const door = (number, primary) => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="620" viewBox="0 0 400 620">
<defs><linearGradient id="wall"><stop stop-color="#cec5b5"/><stop offset="1" stop-color="#e6daca"/></linearGradient>
<linearGradient id="glass" x2="1" y2="1"><stop stop-color="#595b56"/><stop offset=".6" stop-color="#777b74"/><stop offset="1" stop-color="#2f3837"/></linearGradient></defs>
<path fill="url(#wall)" d="M0 0h400v620H0z"/><path fill="#b7ab98" d="M0 515h400v105H0z"/>
<path fill="#262924" d="M54 30h292v530H54z"/><path fill="url(#glass)" d="M67 43h266v503H67z"/>
<path fill="#fff" opacity=".14" d="M67 90l266 136v45L67 137zM67 430l266 45v22l-266-32z"/>
<path fill="#393c36" d="M186 43h8v503h-8zM67 388h266v7H67z"/>
<rect x="268" y="345" width="46" height="7" rx="3.5" fill="#c1bbad"/><circle cx="290" cy="365" r="3" fill="#e4d9bb"/>
<text x="201" y="294" fill="${primary ? '#ed752b' : '#e9c482'}" font-family="sans-serif" font-size="85" font-weight="700" text-anchor="middle">${number}</text>
<text x="200" y="594" fill="#342f2a" font-family="sans-serif" font-size="16" text-anchor="middle">ANONYMOUS QA FIXTURE</text></svg>`;

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  if (pathname.startsWith('/fixture-proof/')) {
    res.writeHead(200, { 'content-type': 'image/svg+xml' });
    res.end(door(pathname.endsWith('second.svg') ? '4F' : '4E', pathname.endsWith('first.svg')));
    return;
  }
  try {
    const ext = path.extname(pathname);
    const file = ext ? path.join(root, pathname) : path.join(root, 'index.html');
    const bytes = await fs.readFile(file);
    res.writeHead(200, { 'content-type': imageType[ext] || ({ '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json' })[ext] || 'text/html' });
    res.end(bytes);
  } catch { res.writeHead(404); res.end('Fixture asset missing'); }
});
const json = (route, data, status = 200) => route.fulfill({ json: data, status });
const ok = (route, data) => json(route, { success: true, data });
const consoleErrors = [];
const unknownRequests = [];
const failedRequests = [];
const viewportFailures = [];
let historyCalls = 0;
let detailCalls = 0;

async function intercept(context, origin) {
  await context.addInitScript(({user, origin}) => {
    if (location.origin !== origin) return;
    localStorage.setItem('token', 'anonymous-qa-fixture');
    localStorage.setItem('user', JSON.stringify(user));
  }, {user: staff, origin});
  await context.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const { pathname } = url;
    if (url.origin === 'https://www.google.com' && pathname === '/maps') {
      return route.fulfill({ body: 'Anonymous map target', contentType: 'text/plain' });
    }
    // Render the built app offline, using its fallback fonts. Never contact a provider.
    if (url.origin !== origin) {
      if (url.hostname === 'fonts.googleapis.com') return route.fulfill({ body: '', contentType: 'text/css' });
      unknownRequests.push(req.method() + ' ' + url.origin + pathname);
      return route.fulfill({ status: 404, body: 'Unexpected external request' });
    }
    if (pathname.startsWith('/socket.io/')) {
      if (req.method() === 'POST') return route.fulfill({ body: 'ok' });
      const hello = '0' + JSON.stringify({ sid: 'fixture', upgrades: [], pingInterval: 25000, pingTimeout: 20000, maxPayload: 1000000 });
      return route.fulfill({ body: url.searchParams.has('sid') ? '40{"sid":"fixture-client"}' : hello });
    }
    if (!pathname.startsWith('/api/')) return route.continue();
    if (req.method() !== 'GET') {
      unknownRequests.push(req.method() + ' ' + pathname);
      return json(route, { success: false }, 405);
    }
    if (pathname === '/api/auth/me') return ok(route, { user: staff });
    if (pathname === '/api/deliveries') return ok(route, { deliveries: rows, total: rows.length });
    if (pathname === '/api/users/drivers') return ok(route, [driver]);
    if (pathname === '/api/auth/profile') return ok(route, staff);
    if (/^\/api\/(customers\/[^/]+\/location|matter\/import[^/]*|notifications(?:\/.*)?)$/.test(pathname)) return ok(route, []);
    const matched = pathname.match(/^\/api\/deliveries\/([a-f0-9]{24})(\/history)?$/);
    if (matched && req.headers().authorization !== 'Bearer anonymous-qa-fixture') {
      return json(route, { success: false, message: 'Staff fixture required' }, 401);
    }
    if (matched?.[2]) {
      historyCalls++;
      const [, id] = matched;
      if (id === ids.error) return json(route, { success: false, message: 'Fixture history unavailable' }, 503);
      const row = byId.get(id);
      const list = id === ids.main ? events : [];
      const start = url.searchParams.get('cursor') ? 3 : 0;
      if (id === ids.empty) await new Promise(resolve => setTimeout(resolve, 240));
      return ok(route, {
        deliveryId: id, revision: 'fixture-revision', events: list.slice(start, start === 0 ? 3 : undefined),
        currentEvidence: {
          delivery: row, proof: row.proof, trackerVisit: row.trackerVisit, updatedAt: row.updatedAt,
          phoneGpsFix: reportedFixes.get(id) || null,
        },
        coverage: { timeline: 'complete', deliveryChanges: 'complete' },
        pageInfo: { total: list.length, nextCursor: list.length > 3 && !start ? 'fixture-page-two' : null },
      });
    }
    if (matched) { detailCalls++; return ok(route, { delivery: byId.get(matched[1]), bags: [] }); }
    unknownRequests.push(req.method() + ' ' + pathname);
    return json(route, { success: false }, 404);
  });
}

const visible = locator => locator.filter({ visible: true }).first();
async function open(page, name) {
  const button = visible(page.getByRole('button', { name: new RegExp('^' + name + '(?:\\s|$)') }));
  await button.scrollIntoViewIfNeeded();
  await button.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: new RegExp(name, 'i') });
  await dialog.waitFor();
  return { button, dialog };
}
async function assertContained(page, dialog, label) {
  const bounds = await dialog.boundingBox();
  assert.ok(bounds, label + ' dialog has a bounding rectangle');
  const { width, height } = page.viewportSize();
  assert.ok(bounds.x >= -1 && bounds.y >= -1 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= height + 1, JSON.stringify({label,bounds,width,height}));
  const scroll = dialog.locator('.delivery-scroll');
  assert.equal(await scroll.evaluate(el => el.scrollWidth > el.clientWidth + 2), false, label + ' popup content fits horizontally');
  const facts = await dialog.locator('.delivery-main-facts').boundingBox();
  const photos = await dialog.getByRole('region', { name: 'Photo evidence' }).boundingBox();
  if (width <= 680) assert.ok(photos.y >= facts.y + facts.height - 1, 'mobile proof follows the address');
  else assert.ok(photos.x >= facts.x + facts.width - 1, 'desktop proof sits beside the address');
}

async function expectCompactGps(dialog, { arrival, departure, estimated = false, phoneDistance, accuracy }) {
  const summary = dialog.getByRole('region', { name: 'Vehicle GPS' });
  await summary.getByRole('heading', { name: 'Vehicle GPS' }).waitFor();
  const arrivalLabel = estimated ? 'Estimated arrival' : 'Arrival';
  const departureLabel = estimated ? 'Estimated departure' : 'Departure';
  assert.equal(await summary.getByText(arrivalLabel, { exact: true }).locator('+ dd').innerText(), arrival);
  assert.equal(await summary.getByText(departureLabel, { exact: true }).locator('+ dd').innerText(), departure);
  assert.doesNotMatch(await dialog.innerText(), /Truckoom|QA-VAN-01/i, 'provider and vehicle identifier appear only after opening Details');
  const phoneRow = dialog.getByText('Phone GPS', { exact: true }).locator('+ dd');
  await phoneRow.filter({ hasText: 'Reported accuracy ' + accuracy + ' m' }).waitFor();
  const phoneText = (await phoneRow.innerText()).replace(/\s+/g, ' ');
  assert.ok(phoneText.includes(phoneDistance + ' m from address pin'), 'phone distance next to reported accuracy: ' + phoneText);
  await phoneRow.getByRole('link', { name: 'View map' }).waitFor();
}

(async () => {
  await fs.access(path.join(root, 'index.html'));
  screenshots = process.env.EVIDENCE_SCREENSHOT_DIR || await fs.mkdtemp(path.join(os.tmpdir(), 'delivery-evidence-browser-'));
  await fs.mkdir(screenshots, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, headless: true, args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  try {
    for (const { width, height, zoom, enlargedText } of [
      { width: 1440, height: 900 }, { width: 1366, height: 768 }, { width: 390, height: 844 },
      { width: 720, height: 450, zoom: 2 }, { width: 1440, height: 900, enlargedText: true },
    ]) {
      const label = zoom ? '1440x900-200-percent-zoom' : width + 'x' + height + (enlargedText ? '-double-text' : '');
      const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: zoom || 1, timezoneId: 'America/Los_Angeles', serviceWorkers: 'block' });
      try {
        await intercept(context, origin);
        context.on('page', newPage => {
          newPage.on('pageerror', error => consoleErrors.push(label + ' uncaught ' + error.message));
          newPage.on('console', msg => {
            if (msg.type() === 'error' && !/status of 503|Service Worker registration failed|Failed to register a ServiceWorker/.test(msg.text())) {
              consoleErrors.push(label + ' ' + msg.text());
            }
          });
        });
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        page.on('requestfailed', req => failedRequests.push([req.url(), req.failure()]));
        await page.goto(origin + '/deliveries');
        if (enlargedText) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
        assert.ok(new URL(page.url()).pathname === '/deliveries' && (await page.title()).toLowerCase().includes('matter'));
        const search = page.getByPlaceholder(/Search customer, driver/);
        try { await search.waitFor({timeout: 12000}); }
        catch (error) {
          await fs.writeFile(path.join(screenshots, 'fixture-diagnostics.txt'), (await page.locator('body').innerText()).slice(0, 1200));
          throw error;
        }
        await page.locator('input[type=date]').fill('2026-12-01');
        const detailCountBeforeOpen = detailCalls;
        const { button, dialog } = await open(page, 'Sample Delivery');
        await dialog.getByText('03:00–06:00', { exact: true }).waitFor();
        await dialog.getByText('00:28', { exact: true }).first().waitFor();
        await dialog.getByText('2 h 31 min', { exact: true }).waitFor();
        await expectCompactGps(dialog, { arrival: '00:24:09', departure: '00:32:11', phoneDistance: 99.2, accuracy: 8.5 });
        await dialog.getByText('Saved area: Abu Dhabi · Address says Dubai', { exact: true }).waitFor();
        await dialog.getByRole('img').first().waitFor();
        const detailView = dialog.getByText('Details', {exact: true}).filter({visible:true}).first();
        await detailView.click();
        await dialog.getByText('Camera capture', {exact:true}).waitFor();
        await dialog.getByText('Server receipt', {exact:true}).waitFor();
        await dialog.getByText('Last tracker check', {exact:true}).waitFor();
        await dialog.getByText('Truckoom alerts', {exact:true}).waitFor();
        await dialog.getByText('QA-VAN-01', {exact:true}).waitFor();
        const fixTime = dialog.getByText('Phone GPS fix time', {exact:true}).locator('+ dd');
        assert.equal(await fixTime.innerText(), '1 Dec 2026 · 00:28:31.271', 'handset fix uses its own clock');
        await detailView.click();
        await page.waitForFunction(() => [...document.querySelectorAll('dialog img,[role=dialog] img')].some(image => image.complete && image.naturalWidth > 0));
        assert.equal(await dialog.getByText(/Status updated to delivered|Dubai time \(UTC/i).count(), 0);
        await assertContained(page, dialog, label);
        await page.screenshot({ path: path.join(screenshots, 'delivery-' + label + '.png') });
        if (zoom || enlargedText) {
          const vehicle = dialog.getByRole('region', { name: 'Vehicle GPS' });
          await vehicle.scrollIntoViewIfNeeded();
          const gpsBounds = await vehicle.boundingBox();
          const panelBounds = await dialog.locator('.delivery-scroll').boundingBox();
          assert.ok(gpsBounds.y >= panelBounds.y - 1 && gpsBounds.y + gpsBounds.height <= panelBounds.y + panelBounds.height + 1,
            'enlarged vehicle GPS and both clocks can be brought fully into view');
          await page.screenshot({ path: path.join(screenshots, 'vehicle-' + label + '.png') });
        }

        const count = dialog.getByText(/8 events|8 recorded|History \(8\)/i).first();
        await count.waitFor();
        assert.equal(detailCalls, detailCountBeforeOpen, 'popup opened and read history without calling the detail GET');
        const more = dialog.getByRole('button', { name: /show more|load more/i }).first();
        for (let index = 0; index < 3 && await more.isVisible(); index++) await more.click();
        await dialog.getByText('Record created for the evening route').waitFor();
        assert.equal(await dialog.getByText(/Assigned to Example Driver/).count(), 2);
        await dialog.getByText('Leave at reception after hours').waitFor();

        const enlarge = dialog.getByRole('button', { name: /enlarge/i }).first();
        await enlarge.click();
        const lightbox = page.getByRole('dialog', { name: /photo/i }).last();
        await lightbox.waitFor();
        const enlargedImage = lightbox.getByRole('img');
        await enlargedImage.evaluate(image => image.decode());
        assert.equal(new URL(await enlargedImage.getAttribute('src'), origin).pathname, '/fixture-proof/first.svg');
        const thumbnail = dialog.locator('.delivery-gallery img').first();
        assert.ok((await enlargedImage.boundingBox()).height > (await thumbnail.boundingBox()).height, 'lightbox renders a larger original');
        const [original] = await Promise.all([
          context.waitForEvent('page'), lightbox.getByRole('link', { name: 'Open original photo' }).click(),
        ]);
        await original.waitForLoadState();
        assert.equal(original.url(), origin + '/fixture-proof/first.svg');
        await original.close();
        for (let index = 0; index < 12; index++) {
          await page.keyboard.press('Tab');
          assert.equal(await lightbox.evaluate(el => el.contains(document.activeElement)), true, 'tab stayed within the lightbox');
        }
        await page.keyboard.press('Escape');
        await lightbox.waitFor({ state: 'hidden' });
        assert.equal(await enlarge.evaluate(el => el === document.activeElement), true, 'photo restored focus');
        const second = dialog.getByRole('button', { name: /enlarge.*2|photo 2/i }).first();
        await second.click();
        assert.equal(new URL(await lightbox.getByRole('img').first().getAttribute('src'), origin).pathname, '/fixture-proof/second.svg');
        await page.keyboard.press('Escape');

        const map = dialog.getByRole('link', { name: /view (map|location)/i });
        const [mapTab] = await Promise.all([context.waitForEvent('page'), map.click()]);
        await mapTab.waitForLoadState();
        assert.equal(new URL(mapTab.url()).searchParams.get('q'), '25.100892,55.3');
        await mapTab.close();

        const openFull = dialog.getByRole('link', { name: 'Open full page' });
        const [full] = await Promise.all([context.waitForEvent('page'), openFull.click()]);
        await full.waitForURL('**/deliveries/' + ids.main);
        const timelineHeading = visible(full.getByRole('heading', { name: 'Tracking Timeline' }));
        await timelineHeading.waitFor();
        const layout = await timelineHeading.evaluate(el => {
          for (let ancestor = el; ancestor; ancestor = ancestor.parentElement) {
            if (ancestor.classList.contains('lg:grid-cols-12')) return getComputedStyle(ancestor).display;
            if (ancestor.classList.contains('lg:hidden')) return getComputedStyle(ancestor).flexDirection;
          }
          return null;
        });
        assert.equal(layout, width >= 1024 ? 'grid' : 'column', 'preserves the full-page desktop grid and stacked mobile cards');
        await visible(full.getByText('Marked delivered', { exact: true })).waitFor();
        const fullPhoto = visible(full.getByRole('img', { name: 'Delivery proof 1' }));
        await fullPhoto.evaluate(image => image.decode());
        assert.equal(await fullPhoto.getAttribute('src'), origin + '/fixture-proof/first.svg');
        const fullPhotoLink = visible(full.getByRole('link', { name: /Delivery proof 1/ }));
        const [fullOriginal] = await Promise.all([context.waitForEvent('page'), fullPhotoLink.click()]);
        await fullOriginal.waitForLoadState();
        assert.equal(fullOriginal.url(), origin + '/fixture-proof/first.svg');
        await fullOriginal.close();
        await visible(full.getByRole('button', { name: 'Load more history' })).click();
        await visible(full.getByText('Record created for the evening route')).waitFor();
        await full.close();

        for (let index = 0; index < 15; index++) {
          await page.keyboard.press('Tab');
          assert.equal(await dialog.evaluate(el => el.contains(document.activeElement)), true, 'tab stayed within the dialog');
        }
        const savedSearch = await search.inputValue();
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(await button.evaluate(el => el === document.activeElement), true, 'dialog restored opener focus');
        assert.equal(await search.inputValue(), savedSearch);
        if (!enlargedText && (width === 1440 || width === 390)) {
          const sampleVisit = await open(page, 'Sample Estimated');
          await expectCompactGps(sampleVisit.dialog, {
            arrival: '30 Nov 2026 · 23:58:19', departure: '1 Dec 2026 · 00:31:44',
            estimated: true, phoneDistance: 0, accuracy: '<0.1',
          });
          await assertContained(page, sampleVisit.dialog, label);
          await page.screenshot({ path: path.join(screenshots, 'estimated-' + label + '.png') });
          await sampleVisit.dialog.getByText('Details', {exact:true}).click();
          await sampleVisit.dialog.getByText('Truckoom GPS samples', {exact:true}).waitFor();
          assert.equal(await sampleVisit.dialog.getByText('Phone GPS fix time', {exact:true}).locator('+ dd').innerText(),
            '1 Dec 2026 · 00:28:34.500');
          await page.keyboard.press('Escape');
        }
        if (!enlargedText && width === 1440) {
          const outsideVisit = await open(page, 'Sample Outside');
          const outsideSummary = outsideVisit.dialog.getByRole('region', {name: 'Vehicle GPS'});
          await outsideSummary.getByText(/outside.*radius|outside.*area/i).waitFor();
          assert.doesNotMatch(await outsideSummary.innerText(), /arrival|departure/i, 'outside-position fix cannot establish a visit interval');
          assert.doesNotMatch(await outsideVisit.dialog.innerText(), /Truckoom/i);
          await outsideVisit.dialog.getByText('Phone GPS', {exact:true}).locator('+ dd').filter({hasText: 'Accuracy unavailable'}).waitFor();
          await page.keyboard.press('Escape');

          const emptyPopup = await open(page, 'Sample Empty');
          assert.equal(await emptyPopup.dialog.getByText('Record created for the evening route').count(), 0, 'no stale history during switch');
          await emptyPopup.dialog.getByText('No history recorded.', {exact: true}).waitFor();
          await emptyPopup.dialog.getByText(/Tracker not linked/).waitFor();
          await page.keyboard.press('Escape');
          const failedPopup = await open(page, 'Sample Unavailable');
          await failedPopup.dialog.getByText(/History .*unavailable|History could not be retrieved|could not load .*history|Unable to load .*history/i).first().waitFor();
          assert.equal(await failedPopup.dialog.getByText('No history recorded.', {exact: true}).count(), 0, 'error does not look empty');
          await page.keyboard.press('Escape');
          const status = page.locator('select[data-activity-label="Status filter"]');
          await status.selectOption('pending');
          await search.fill('Fixture Stop');
          await page.getByRole('button', {name:'Sample Delivery', exact:true}).filter({visible:true}).waitFor({state:'hidden'});
          const lowerButton = visible(page.getByRole('button', {name: 'Fixture Stop 22', exact: true}));
          await lowerButton.scrollIntoViewIfNeeded();
          await lowerButton.focus();
          const listPanel = page.getByRole('main');
          const listScroll = await listPanel.evaluate(el => el.scrollTop);
          assert.ok(listScroll > 0, 'the list panel actually scrolled to the chosen row');
          await page.keyboard.press('Enter');
          const lowerDialog = page.getByRole('dialog', {name:/Fixture Stop 22/});
          await lowerDialog.waitFor();
          await page.keyboard.press('Escape');
          await lowerDialog.waitFor({state:'hidden'});
          assert.equal(await search.inputValue(), 'Fixture Stop');
          assert.equal(await status.inputValue(), 'pending');
          assert.equal(await listPanel.evaluate(el => el.scrollTop), listScroll);
          assert.equal(await lowerButton.evaluate(el => el === document.activeElement), true);
        }
        console.log('PASS', label, 'vehicle GPS and independent phone fix, window and exception, proof URLs and focus, map link, all history pages, dialog bounds, opener focus', zoom ? '(effective CSS viewport 720 × 450)' : '');
      } catch (error) {
        viewportFailures.push(label + ' ' + error.message);
        console.error('FAIL', label, error);
      } finally { await context.close(); }
    }
    console.log(JSON.stringify({ historyCalls, detailCalls, unknownRequests: [...new Set(unknownRequests)], consoleErrors, failedRequests }));
    console.log('Browser scenarios executed 5; failed', viewportFailures.length, '; skipped 0');
    assert.deepEqual(viewportFailures, []);
    assert.deepEqual(unknownRequests, [], 'all requests match the anonymous fixture');
    assert.deepEqual(consoleErrors.filter(error => !/API Error: .*method: get, status: 503/.test(error)), []);
    assert.deepEqual(failedRequests.filter(([, failure]) => failure?.errorText !== 'net::ERR_ABORTED'), []);
    console.log('Browser scenarios: 5 passed, 0 failed, 0 skipped. Screenshots:', screenshots);
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => {
  console.error(error, JSON.stringify({ historyCalls, detailCalls, unknownRequests: [...new Set(unknownRequests)], consoleErrors, failedRequests }));
  server.close();
  process.exitCode = 1;
});
