const OLD_NAMES = [
  [/^(?:Unidentified visitor|An unidentified actor|Unidentified user)$/i, 'Someone not signed in'],
  [/^Automatic process$/i, 'The app (automatic)'],
  [/^Signed-in staff member$/i, 'A staff member'],
  [/^Person not recorded$/i, 'Someone'],
];

export const personName = (event) => {
  const name = String(event?.actor?.name || '').trim();
  if (!name) return 'Someone';
  const known = OLD_NAMES.find(([pattern]) => pattern.test(name));
  return known ? known[1] : name;
};

const readable = (value = '') =>
  String(value)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/^./, (letter) => letter.toUpperCase());

export const roleName = (event) =>
  event?.actor?.role && !/^(?:unknown|none|anonymous|system)$/i.test(event.actor.role) ? readable(event.actor.role) : '';

export const isAnonymous = (event) => personName(event) === 'Someone not signed in';

export const isSignIn = (event) =>
  /^sign(?:ed)? ?in\b|^log ?in\b/i.test(String(event?.action || '')) || event?.area === 'Staff sign-in';

const failed = (event) => ['rejected', 'failed'].includes(event?.outcome);

const RESULTS = {
  saved: ['Saved', 'good'],
  done: ['Done', 'good'],
  notSaved: ['Didn’t save', 'bad'],
  notSignedIn: ['Didn’t sign in', 'bad'],
  formStopped: ['Form stopped', 'quiet'],
  unsure: ['Not sure', 'warn'],
  partly: ['Partly saved', 'warn'],
  warning: ['Saved with a warning', 'warn'],
  going: ['Still saving', 'quiet'],
  draft: ['Form edit, not saved', 'quiet'],
  sent: ['Form sent', 'quiet'],
  recorded: ['Recorded', 'quiet'],
};

export function resultOf(event) {
  const pick = (key) => ({ key, label: RESULTS[key][0], tone: RESULTS[key][1] });
  if (event?.stage === 'form_validation_failed') return pick('formStopped');
  if (failed(event) && /server could not complete|operation reported a failure/i.test(String(event.issue || ''))) return pick('unsure');
  if (failed(event)) return pick(isSignIn(event) ? 'notSignedIn' : 'notSaved');
  switch (event?.outcome) {
    case 'saved':
      return pick(event.stage === 'record_saved' ? 'saved' : 'unsure');
    case 'accepted':
      return pick('done');
    case 'uncertain':
      return pick('unsure');
    case 'partial':
      return pick('partly');
    case 'degraded':
      return pick('warning');
    case 'pending':
      return pick('going');
    case 'draft':
      return pick('draft');
    case 'submitted':
      return pick('sent');
    default:
      return pick('recorded');
  }
}

const WHY = [
  [/^wrong email or password/i, 'Wrong email or password.'],
  [/permission|not authori[sz]ed|access denied|did not have permission/i, 'No permission for this.'],
  [/sign-in was required|not signed in|log in again/i, 'They weren’t signed in.'],
  [/already used by another account/i, 'That email is already used by another account.'],
  [/matching record already exists|already exists|duplicate/i, 'This already exists, so it wasn’t added again.'],
  [/could not be found|was not found|not found/i, 'The record wasn’t found.'],
  [/conflicted with the current record|someone changed the record first/i, 'Someone else changed it first. Reload, then try again.'],
  [/too many requests/i, 'Too many tries. Wait a minute, then try again.'],
  [/connection ended before the result was confirmed/i, 'The connection dropped before the app confirmed it. Check it before trying again.'],
  [/transaction was cancelled/i, 'The app had a problem. Nothing was saved. Try again.'],
  [/server could not complete|operation reported a failure/i, 'The app had a problem, so it may or may not have saved. Check before trying again.'],
  [/required information was missing|check the required fields|missing or invalid/i, 'Something on the form was missing or wrong.'],
  [/only part of the operation completed/i, 'Only some of it worked. Check the result before trying again.'],
  [/incomplete or using a fallback/i, 'It saved, but something was off. Check the result before relying on it.'],
];

export function whyOf(event) {
  const issue = String(event?.issue || '').trim();
  if (!issue) return '';
  const field = issue.match(/^(.+) needs a valid value before this form can be submitted\.?$/i);
  if (field) return `${field[1]} was empty or wrong.`;
  const known = WHY.find(([pattern]) => pattern.test(issue));
  return known ? known[1] : issue;
}

const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);
const sentenceEnd = (text) => (/[.!?…]$/.test(text) ? text : `${text}.`);

const swapOldName = (summary, event) => {
  const original = String(event?.actor?.name || '').trim();
  const name = personName(event);
  if (original && name !== original && summary.startsWith(original))
    return name + summary.slice(original.length);
  return summary;
};

export function sentenceOf(event) {
  const who = personName(event);
  const result = resultOf(event).key;
  const action = String(event?.action || '').trim();
  if (result === 'notSignedIn') return isAnonymous(event) ? 'Someone tried to sign in.' : `${who} tried to sign in.`;
  if (['notSaved', 'unsure', 'formStopped'].includes(result) && action) {
    if (result === 'formStopped') return `${who} couldn’t send the ${event?.form?.title || 'form'}${/form$/i.test(event?.form?.title || 'form') ? '' : ' form'}.`;
    if (result === 'unsure' && event?.stage === 'record_saved') return sentenceEnd(swapOldName(String(event.summary || ''), event));
    return `${who} tried to ${lowerFirst(action).replace(/[.]$/, '')}.`;
  }
  const summary = String(event?.summary || '').trim();
  if (summary) return sentenceEnd(swapOldName(summary, event));
  return action ? `${who}: ${lowerFirst(action)}.` : `${who} did something in the app.`;
}

const DUBAI = 'Asia/Dubai';
const DUBAI_OFFSET_MS = 4 * 60 * 60 * 1000;

export const dubaiDayStart = (now = Date.now(), daysBack = 0) => {
  const local = new Date(now + DUBAI_OFFSET_MS);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - daysBack);
  return new Date(midnight - DUBAI_OFFSET_MS).toISOString();
};

const valid = (value) => value && !Number.isNaN(new Date(value).getTime());

export const timeOf = (value) =>
  valid(value)
    ? new Date(value).toLocaleTimeString('en-GB', { timeZone: DUBAI, hour: '2-digit', minute: '2-digit', hour12: false })
    : '';

const shortDay = (value) =>
  new Date(value).toLocaleDateString('en-GB', { timeZone: DUBAI, weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');

export function dayOf(value, now = Date.now()) {
  if (!valid(value)) return 'Time not recorded';
  const day = shortDay(value);
  if (new Date(value).getTime() >= Date.parse(dubaiDayStart(now, 0))) return `Today · ${day}`;
  if (new Date(value).getTime() >= Date.parse(dubaiDayStart(now, 1))) return `Yesterday · ${day}`;
  return day;
}

export const whenOf = (value, now = Date.now()) =>
  valid(value) ? `${dayOf(value, now).replace(' · ', ', ')} at ${timeOf(value)}` : 'Time not recorded';

export const valueOf = (value) => {
  if (value === null || value === '') return 'Empty';
  if (value === undefined) return 'Not recorded';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.length ? value.map(valueOf).join(', ') : 'Empty';
  if (typeof value === 'object')
    return Object.entries(value).map(([key, item]) => `${readable(key)}: ${valueOf(item)}`).join('; ') || 'Empty';
  return String(value);
};

export const placeOf = (event) =>
  event?.form?.title || (event?.form?.page && !event.form.page.startsWith('/') ? readable(event.form.page) : '') || event?.area || 'Not recorded';

export const initialsOf = (name) => {
  const words = String(name).replace(/\(.*\)/, '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
};

const AVATARS = [
  ['#d8e7ff', '#143f7a'],
  ['#e7f8cf', '#486034'],
  ['#f6e2d2', '#7a3e14'],
  ['#e6e1f6', '#4b3a8a'],
  ['#dff0ee', '#1d5a52'],
  ['#fdf0d8', '#7a4a06'],
];

export const avatarColours = (name) => {
  let hash = 0;
  for (const letter of String(name)) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  return AVATARS[hash % AVATARS.length];
};
