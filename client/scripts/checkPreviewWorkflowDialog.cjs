const fs = require('node:fs');
const assert = require('node:assert/strict');
const { JSDOM, VirtualConsole } = require('jsdom');
const html = fs.readFileSync(process.argv[2], 'utf8');
const store = new Map();
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => {
  if (!e.message.includes('CSS stylesheet')) console.error(String(e));
});
const dom = new JSDOM(html, {
  url: 'file:///review/preview.html',
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  virtualConsole: vc,
  beforeParse(w) {
    Object.defineProperty(w, 'sessionStorage', {
      value: {
        getItem: (k) => store.get(k) || null,
        setItem: (k, v) => store.set(k, v)
      }
    });
    Object.assign(w, { TextEncoder, TextDecoder, Request, Response, Headers });
    w.matchMedia = () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {}
    });
    w.fetch = () => {
      throw Error('Unexpected network call');
    };
    w.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
      this.querySelector('[autofocus],input,button')?.focus();
    };
    w.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    const nativeFocus = w.HTMLElement.prototype.focus;
    w.HTMLElement.prototype.focus = function (...args) {
      const modal = w.document.querySelector('dialog[open]');
      if (!modal || modal.contains(this)) return nativeFocus.apply(this, args);
    };
  }
});
const w = dom.window,
  d = w.document;
const wait = async (fn, title) => {
  for (let n = 0; n < 240; n++) {
    const t = fn();
    if (t) return t;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error(title);
};
const button = (name, root = d) =>
  [...root.querySelectorAll('button')].find(
    (b) => b.textContent.trim() === name
  );
const modal = () =>
  d.querySelector('dialog[open][aria-labelledby="workflow-dialog-title"]');
const x = (dialog) =>
  dialog.querySelector(
    'button[aria-label*="close" i],button[title*="close" i]'
  );
const custom = () => [...d.querySelectorAll('button.scenario-link')];
let cases = 0;
async function enter(opener) {
  opener.focus();
  opener.click();
  const panel = await wait(modal, 'Dialog did not open');
  panel.getBoundingClientRect = () => ({
    left: 100,
    top: 100,
    right: 800,
    bottom: 700,
    width: 700,
    height: 600,
    x: 100,
    y: 100
  });
  assert.ok(x(panel)?.querySelector('svg'), 'Visible, named icon required');
  return panel;
}
function pointer(target, event, x, y) {
  const e = new w.MouseEvent(event, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0
  });
  Object.defineProperties(e, {
    pointerId: { value: 1 },
    pointerType: { value: 'mouse' },
    isPrimary: { value: true }
  });
  target.dispatchEvent(e);
}
function gesture(start, finish, sx, sy, ex = sx, ey = sy) {
  for (const ev of ['pointerdown', 'mousedown']) pointer(start, ev, sx, sy);
  for (const ev of ['pointerup', 'mouseup', 'click'])
    pointer(finish, ev, ex, ey);
}
async function dismissed(opener) {
  await wait(() => !modal(), 'Dialog still open');
  await wait(
    () => d.activeElement === opener,
    'Focus was not restored to triggering control: ' + d.activeElement?.tagName
  );
  cases++;
}
function rejected(panel) {
  const f = panel.querySelector('form');
  f.requestSubmit();
  assert.equal(f.checkValidity(), false);
  assert.equal(custom().length, 0);
  assert.equal(modal(), panel);
}
(async () => {
  const add = await wait(() => {
    const b = button('Add workflow');
    return b && !b.disabled && b;
  }, 'Missing Add workflow');
  let p = await enter(add);
  rejected(p);
  x(p).click();
  await dismissed(add);
  p = await enter(add);
  rejected(p);
  gesture(p, p, 50, 50);
  await dismissed(add);
  p = await enter(add);
  rejected(p);
  p.dispatchEvent(new w.Event('cancel', { cancelable: true }));
  await dismissed(add);
  p = await enter(add);
  rejected(p);
  button('Cancel', p).click();
  await dismissed(add);
  p = await enter(add);
  const field = p.querySelector('[name="name"]');
  field.value = 'Draft that must be discarded';
  gesture(field, field, 350, 310);
  assert.equal(modal(), p);
  assert.equal(field.value, 'Draft that must be discarded');
  gesture(field, p, 350, 310, 70, 40);
  assert.equal(modal(), p, 'Inside-to-outside drag must not dismiss');
  gesture(p, p, 50, 50);
  await dismissed(add);
  p = await enter(add);
  let form = p.querySelector('form');
  assert.equal(form.elements.name.value, '');
  assert.equal(custom().length, 0);
  form.elements.name.value = 'Evidence review';
  form.elements.type.value = 'bag_return_deposit';
  form.elements.steps.value = 'Read the request\nCheck the linked bag';
  form.requestSubmit();
  await dismissed(add);
  assert.equal(custom().length, 1);
  for (const end of ['x', 'backdrop', 'escape', 'close']) {
    const trigger = custom()[0];
    p = await enter(trigger);
    assert.equal(p.querySelectorAll('li').length, 2);
    if (end === 'x') x(p).click();
    if (end === 'backdrop') gesture(p, p, 90, 85);
    if (end === 'escape')
      p.dispatchEvent(new w.Event('cancel', { cancelable: true }));
    if (end === 'close') button('Close', p).click();
    await dismissed(trigger);
  }
  for (const end of ['x', 'backdrop', 'escape', 'cancel']) {
    const trigger = custom()[0];
    p = await enter(trigger);
    button('Edit', p).click();
    const form = await wait(
      () => modal()?.querySelector('form'),
      'Missing edit form'
    );
    assert.equal(form.elements.name.value, 'Evidence review');
    form.elements.name.value = 'Unsaved edit';
    form.elements.steps.value = 'wrong';
    p = modal();
    p.getBoundingClientRect = () => ({
      left: 100,
      top: 100,
      right: 800,
      bottom: 700
    });
    if (end === 'x') x(p).click();
    if (end === 'backdrop') gesture(p, p, 40, 75);
    if (end === 'escape')
      p.dispatchEvent(new w.Event('cancel', { cancelable: true }));
    if (end === 'cancel') button('Cancel', p).click();
    await dismissed(trigger);
    assert.equal(
      custom()[0].querySelector('strong').textContent,
      'Evidence review'
    );
  }
  p = await enter(custom()[0]);
  assert.deepEqual(
    [...p.querySelectorAll('li')].map((li) => li.textContent),
    ['Read the request', 'Check the linked bag']
  );
  console.log(
    cases +
      ' dismissal/save focus scenarios passed. Add, invalid validation, inside click/drag, draft discard, view, edit, Escape cancel, X, Cancel and backdrop. No external HTTP calls.'
  );
})()
  .catch((e) => {
    console.error(e.stack);
    process.exitCode = 1;
  })
  .finally(() => dom.window.close());
