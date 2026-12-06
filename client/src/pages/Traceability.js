import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, ArrowUp, Search, X } from 'lucide-react';
import api from '../utils/api';
import { readCaptureStatus } from '../utils/activityCapture';
import { useSocket } from '../contexts/SocketContext';
import {
  avatarColours,
  dayOf,
  dubaiDayStart,
  initialsOf,
  personName,
  placeOf,
  resultOf,
  roleName,
  sentenceOf,
  timeOf,
  valueOf,
  whenOf,
  whyOf,
} from './activityWording';
import './Traceability.css';

export const ACTIVITY_TIMEOUT = 30000;
export const POLL_OFFLINE = 30000;
export const POLL_ONLINE = 120000;
const PAGE = 100;
const SCROLLED = 240;
const FRESH_FOR = 4000;

const RANGES = [
  ['today', 'Today', 0],
  ['yesterday', 'Since yesterday', 1],
  ['week', 'Last 7 days', 6],
  ['any', 'Any time', null],
];
const RANGE_WORDS = { today: 'today', yesterday: 'since yesterday', week: 'in the last 7 days', any: '' };
const NOT_PEOPLE = new Set(['Someone not signed in', 'The app (automatic)', 'Someone', 'A staff member']);

const scroller = () => document.getElementById('main-content');
const scrolledDown = () => (scroller()?.scrollTop ?? window.scrollY) > SCROLLED;
const scrollToTop = () => {
  const element = scroller();
  if (element?.scrollTo) element.scrollTo({ top: 0, behavior: 'smooth' });
  else if (window.scrollTo) window.scrollTo({ top: 0, behavior: 'smooth' });
};

const paramsFor = (criteria, now = Date.now()) => {
  const back = RANGES.find(([key]) => key === criteria.range)?.[2];
  return {
    limit: PAGE,
    ...(criteria.q ? { q: criteria.q } : {}),
    ...(criteria.failed ? { issues: '1' } : {}),
    ...(criteria.person ? { person: criteria.person } : {}),
    ...(back === null || back === undefined ? {} : { since: dubaiDayStart(now, back) }),
  };
};

const newestFirst = (a, b) =>
  String(b.occurredAt || '').localeCompare(String(a.occurredAt || '')) || String(b.eventId || '').localeCompare(String(a.eventId || ''));

const fetchActivity = async (params, signal) => {
  const response = await api.get('/traceability/activity', { signal, params, timeout: ACTIVITY_TIMEOUT });
  const data = response.data?.data;
  if (response.data?.success === false || !Array.isArray(data?.events)) throw new Error('Activity is unavailable');
  return data;
};

function Avatar({ name, size = 36 }) {
  const [background, color] = avatarColours(name);
  return (
    <span className="ah-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.36), background, color }} aria-hidden="true">
      {initialsOf(name)}
    </span>
  );
}

function ResultPill({ event }) {
  const result = resultOf(event);
  return <span className={`ah-pill ah-pill-${result.tone}`}>{result.label}</span>;
}

function Details({ event, onClose }) {
  if (!event)
    return (
      <aside className="ah-details" aria-label="Details">
        <h2>Details</h2>
        <p className="ah-muted">Pick an action to see who did it, when, and exactly what changed.</p>
      </aside>
    );
  const result = resultOf(event);
  const why = whyOf(event);
  const role = roleName(event);
  const changes = event.changes || [];
  const tried = result.key !== 'saved';
  return (
    <aside id="ah-details" className="ah-details" aria-label="Details">
      <div className="ah-details-head">
        <h2>{sentenceOf(event)}</h2>
        <button className="ah-icon-button" onClick={onClose} aria-label="Close details">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <ResultPill event={event} />
      {why && <p className="ah-why-box">{why}</p>}
      <dl className="ah-facts">
        <dt>Who</dt>
        <dd>{personName(event)}{role && ` · ${role}`}</dd>
        <dt>When</dt>
        <dd>{whenOf(event.occurredAt)}</dd>
        <dt>Where</dt>
        <dd>{placeOf(event)}</dd>
      </dl>
      {changes.length > 0 && (
        <>
          <h3>{tried ? 'What they tried' : 'What changed'}</h3>
          <div className="ah-changes">
            {changes.map((change, index) => (
              <div className="ah-change" key={`${change.field}-${index}`}>
                <div className="ah-change-field">{change.field || event.form?.field || 'Field'}</div>
                {change.redacted ? (
                  <div className="ah-change-values">Hidden for privacy</div>
                ) : (
                  <div className="ah-change-values">
                    {!tried && <><s className="ah-before">{valueOf(change.before)}</s><ArrowRight size={14} aria-label="changed to" /></>}
                    <span className="ah-after">{valueOf(change.after)}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      {event.requestId && (
        <details className="ah-reference">
          <summary>Reference for support</summary>
          <p>Request {event.requestId}</p>
        </details>
      )}
    </aside>
  );
}

function Notices({ activity, capture }) {
  const recorded = Number(activity?.coverage?.captureFailures) || 0;
  const browser = Number(capture?.droppedEvents) || 0;
  const missing = recorded + browser;
  const catchingUp = activity?.storage?.kind === 'unavailable' || Boolean(activity?.storage?.issue);
  return (
    <>
      {activity?.preview && (
        <p className="ah-notice ah-notice-quiet"><strong>Preview.</strong> These are made-up examples.</p>
      )}
      {missing > 0 && (
        <p className="ah-notice ah-notice-bad" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>
            <strong>Some activity may be missing.</strong> The app couldn’t record {missing} {missing === 1 ? 'action' : 'actions'} recently. Everything else is here.
          </span>
        </p>
      )}
      {(catchingUp || capture?.queueIssue) && (
        <p className="ah-notice ah-notice-warn" role="status">
          <AlertCircle size={18} aria-hidden="true" />
          <span>
            <strong>History is catching up.</strong> New actions are being kept and will show here shortly.
          </span>
        </p>
      )}
    </>
  );
}

function Problem({ title, text, onRetry, busy }) {
  return (
    <div className="ah-problem" role="alert">
      <div className="ah-problem-text">
        <AlertCircle size={22} aria-hidden="true" />
        <div><strong>{title}</strong> <span>{text}</span></div>
      </div>
      <button className="ah-primary" onClick={onRetry} disabled={busy}>Try again</button>
    </div>
  );
}

export default function Traceability() {
  const { socket } = useSocket();
  const [query, setQuery] = useState('');
  const [criteria, setCriteria] = useState({ q: '', failed: false, range: 'week', person: '', revision: 0 });
  const [activity, setActivity] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState(null);
  const [older, setOlder] = useState({ loading: false, failed: false });
  const [selected, setSelected] = useState(null);
  const [queued, setQueued] = useState({ events: [], replace: null });
  const [fresh, setFresh] = useState([]);
  const [live, setLive] = useState({ connected: Boolean(socket?.connected), failed: false, hidden: document.visibilityState === 'hidden', syncedAt: null });
  const [capture, setCapture] = useState(readCaptureStatus);
  const [peopleSeen, setPeopleSeen] = useState({});
  const activityRef = useRef(null);
  const loadingRef = useRef(true);
  const criteriaRef = useRef(criteria);
  const checking = useRef(null);
  const loadedWindow = useRef(0);
  const again = useRef(false);
  const checkLatestRef = useRef(null);
  activityRef.current = activity;
  loadingRef.current = loading;
  criteriaRef.current = criteria;

  const remember = useCallback((events) => {
    setPeopleSeen((previous) => {
      const next = { ...previous };
      for (const event of events) {
        const name = personName(event);
        if (!NOT_PEOPLE.has(name)) next[name] = (next[name] || 0) + 1;
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const q = query.trim();
      setCriteria((previous) => (previous.q === q ? previous : { ...previous, q }));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const update = () => setCapture(readCaptureStatus());
    window.addEventListener('matter:activity-capture-status', update);
    update();
    return () => window.removeEventListener('matter:activity-capture-status', update);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    checking.current?.abort();
    loadedWindow.current += 1;
    setLoading(true);
    setFailure(null);
    setOlder({ loading: false, failed: false });
    setQueued({ events: [], replace: null });
    const params = paramsFor(criteria);
    fetchActivity(params, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setActivity({ ...data, since: params.since || null });
        remember(data.events);
        setLive((previous) => ({ ...previous, failed: false, syncedAt: new Date().toISOString() }));
        setSelected((current) => (data.events.some((event) => event.eventId === current) ? current : null));
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setActivity(null);
        setFailure(error?.code === 'ECONNABORTED' ? 'slow' : 'broken');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [criteria, remember]);

  const merge = useCallback((pending) => {
    if (!pending.events.length && !pending.replace) return;
    if (pending.replace) {
      loadedWindow.current += 1;
      setOlder({ loading: false, failed: false });
    }
    setActivity((previous) => {
      if (pending.replace || !previous) return pending.replace;
      const known = new Set(pending.events.map((event) => event.eventId));
      return { ...previous, events: [...pending.events, ...previous.events.filter((event) => !known.has(event.eventId))].sort(newestFirst) };
    });
    setFresh(pending.events.map((event) => event.eventId));
    setQueued({ events: [], replace: null });
  }, []);

  const checkLatest = useCallback(async () => {
    if (loadingRef.current || document.visibilityState === 'hidden') return;
    if (checking.current && !checking.current.signal.aborted) {
      again.current = true;
      return;
    }
    const controller = new AbortController();
    checking.current = controller;
    again.current = false;
    const asked = criteriaRef.current;
    try {
      const params = paramsFor(asked);
      const fetched = await fetchActivity(params, controller.signal);
      if (controller.signal.aborted || criteriaRef.current !== asked) return;
      const data = { ...fetched, since: params.since || null };
      setLive((previous) => ({ ...previous, failed: false, syncedAt: new Date().toISOString() }));
      setFailure(null);
      const current = activityRef.current;
      if (current && current.since !== data.since) {
        remember(data.events);
        setSelected((selection) => (data.events.some((event) => event.eventId === selection) ? selection : null));
        merge({ events: [], replace: data });
        return;
      }
      const known = new Set((current?.events || []).map((event) => event.eventId));
      const added = data.events.filter((event) => !known.has(event.eventId));
      setActivity((previous) => (previous ? { ...previous, storage: data.storage, coverage: data.coverage } : previous));
      if (!added.length) {
        if (!current) setActivity(data);
        return;
      }
      remember(added);
      const overlaps = data.events.some((event) => known.has(event.eventId));
      const extendsHistory = !current?.nextCursor && Boolean(data.nextCursor);
      const pending = (overlaps && !extendsHistory) || !current?.events?.length
        ? { events: added, replace: current?.events?.length ? null : data }
        : { events: added, replace: data };
      if (current?.events?.length && scrolledDown())
        setQueued((previous) => ({
          events: [...pending.events, ...previous.events.filter((event) => !pending.events.some((item) => item.eventId === event.eventId))],
          replace: pending.replace || previous.replace,
        }));
      else merge(pending);
    } catch {
      if (!controller.signal.aborted) setLive((previous) => ({ ...previous, failed: true }));
    } finally {
      if (checking.current === controller) checking.current = null;
      if (again.current && !controller.signal.aborted) {
        again.current = false;
        window.setTimeout(() => checkLatestRef.current?.(), 0);
      }
    }
  }, [merge, remember]);
  checkLatestRef.current = checkLatest;

  useEffect(() => {
    if (!fresh.length) return undefined;
    const timer = window.setTimeout(() => setFresh([]), FRESH_FOR);
    return () => window.clearTimeout(timer);
  }, [fresh]);

  useEffect(() => {
    let soon = null;
    const signal = () => {
      window.clearTimeout(soon);
      soon = window.setTimeout(checkLatest, 500);
    };
    const connect = () => {
      setLive((previous) => ({ ...previous, connected: true }));
      checkLatest();
    };
    const disconnect = () => setLive((previous) => ({ ...previous, connected: false }));
    setLive((previous) => ({ ...previous, connected: Boolean(socket?.connected) }));
    socket?.on('activity:recorded', signal);
    socket?.on('connect', connect);
    socket?.on('disconnect', disconnect);
    return () => {
      window.clearTimeout(soon);
      socket?.off('activity:recorded', signal);
      socket?.off('connect', connect);
      socket?.off('disconnect', disconnect);
    };
  }, [socket, checkLatest]);

  useEffect(() => {
    const timer = window.setInterval(checkLatest, live.connected ? POLL_ONLINE : POLL_OFFLINE);
    return () => window.clearInterval(timer);
  }, [checkLatest, live.connected]);

  useEffect(() => {
    const visibility = () => {
      const hidden = document.visibilityState === 'hidden';
      setLive((previous) => ({ ...previous, hidden }));
      if (!hidden) checkLatest();
    };
    const online = () => checkLatest();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('online', online);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('online', online);
      checking.current?.abort();
    };
  }, [checkLatest]);

  useEffect(() => {
    if (!queued.events.length) return undefined;
    const target = scroller() || window;
    const scrolled = () => {
      if (!scrolledDown()) merge(queued);
    };
    target.addEventListener('scroll', scrolled, { passive: true });
    return () => target.removeEventListener('scroll', scrolled);
  }, [queued, merge]);

  useEffect(() => {
    const details = document.getElementById('ah-details');
    const list = document.querySelector('.ah-list');
    if (!selected || !details || !list) return;
    if (details.getBoundingClientRect().top <= list.getBoundingClientRect().top + 1) return;
    details.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [selected]);

  const loadOlder = async () => {
    const cursor = activity?.nextCursor;
    if (!cursor) return;
    setOlder({ loading: true, failed: false });
    const asked = criteria;
    const windowId = loadedWindow.current;
    const current = () => criteriaRef.current === asked && loadedWindow.current === windowId;
    try {
      const data = await fetchActivity({ ...paramsFor(asked), before: cursor });
      if (!current()) return;
      remember(data.events);
      setActivity((previous) => {
        const known = new Set(previous.events.map((event) => event.eventId));
        return { ...previous, nextCursor: data.nextCursor, events: [...previous.events, ...data.events.filter((event) => !known.has(event.eventId))] };
      });
      setOlder({ loading: false, failed: false });
    } catch {
      if (current()) setOlder({ loading: false, failed: true });
    }
  };

  const change = (patch) => {
    setSelected(null);
    setCriteria((previous) => ({ ...previous, q: query.trim(), ...patch }));
  };
  const retry = () => setCriteria((previous) => ({ ...previous, revision: previous.revision + 1 }));
  const clearFilters = () => {
    setQuery('');
    setSelected(null);
    setCriteria((previous) => ({ ...previous, q: '', person: '', failed: false, range: 'any' }));
  };
  const showQueued = () => {
    merge(queued);
    scrollToTop();
  };

  const events = useMemo(() => activity?.events || [], [activity]);
  const groups = useMemo(() => {
    const result = [];
    for (const event of events) {
      const label = dayOf(event.occurredAt);
      if (result.at(-1)?.label !== label) result.push({ label, events: [] });
      result.at(-1).events.push(event);
    }
    return result;
  }, [events]);
  const people = useMemo(() => {
    const names = Object.entries(peopleSeen).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name]) => name);
    if (criteria.person && !names.includes(criteria.person)) names.unshift(criteria.person);
    return names;
  }, [peopleSeen, criteria.person]);
  const pick = events.find((event) => event.eventId === selected) || null;
  const searching = query.trim() !== criteria.q;
  const filtered = Boolean(criteria.q || criteria.person);
  const count = events.length;
  const statusLine = loading
    ? 'Loading activity…'
    : searching
      ? 'Searching…'
      : failure
        ? 'Nothing to show until the history loads'
        : `${count}${activity?.nextCursor ? '+' : ''} ${count === 1 ? 'action' : 'actions'}${criteria.person ? ` by ${criteria.person}` : ''}${criteria.failed ? ' that didn’t save' : ''}${RANGE_WORDS[criteria.range] ? ` ${RANGE_WORDS[criteria.range]}` : ''}`;
  const empty = !loading && !failure && activity && !events.length;
  const emptyCopy = filtered
    ? ['Nothing matches', 'Try another name or action, or widen the dates.', true]
    : criteria.failed
      ? ['Nothing failed', 'Every action in this period saved.', false]
      : criteria.range !== 'any'
        ? ['Nothing in this period', 'Try a wider date range.', true]
        : ['No activity yet', 'Actions will appear here as your team uses the app.', false];
  const marker = live.hidden
    ? ['paused', 'Paused', '· catches up when you return']
    : live.failed
      ? ['offline', 'Offline', live.syncedAt ? `· showing activity up to ${timeOf(live.syncedAt)}` : '· not connected']
      : ['live', 'Live', live.connected ? '· updates on its own' : '· checks every 30 seconds'];

  return (
    <div className="ah">
      <div className="ah-top">
        <div>
          <h1>Activity history</h1>
          <p className="ah-muted">What your team does in the app, newest first, as it happens. Times are Dubai time.</p>
        </div>
        <div className={`ah-live ah-live-${marker[0]}`} role="status" aria-live="polite">
          <span className="ah-live-dot" aria-hidden="true" />
          <span><strong>{marker[1]}</strong> <span className="ah-muted">{marker[2]}</span></span>
          {marker[0] === 'offline' && <button className="ah-primary ah-small" onClick={checkLatest}>Retry</button>}
        </div>
      </div>

      <div className="ah-controls">
        <div className="ah-segments" role="group" aria-label="Show">
          <button aria-pressed={!criteria.failed} onClick={() => change({ failed: false })}>Everything</button>
          <button aria-pressed={criteria.failed} onClick={() => change({ failed: true })}>Didn’t save</button>
        </div>
        <div className="ah-segments" role="group" aria-label="When">
          {RANGES.map(([key, label]) => (
            <button key={key} aria-pressed={criteria.range === key} onClick={() => change({ range: key })}>{label}</button>
          ))}
        </div>
        <label className="ah-search">
          <Search size={17} aria-hidden="true" />
          <span className="ah-sr-only">Search people, customers or actions</span>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search people, customers or actions" />
        </label>
      </div>

      {people.length > 0 && (
        <div className="ah-people" role="group" aria-label="People">
          <span className="ah-muted">People</span>
          {people.map((name) => (
            <button key={name} className="ah-chip" aria-pressed={criteria.person === name} onClick={() => change({ person: criteria.person === name ? '' : name })}>
              <Avatar name={name} size={26} />
              {name}
            </button>
          ))}
          {criteria.person && <button className="ah-link" onClick={() => change({ person: '' })}>Everyone</button>}
        </div>
      )}

      <Notices activity={activity} capture={capture} />

      {failure && (
        <Problem
          busy={loading}
          onRetry={retry}
          title={failure === 'slow' ? 'Activity took too long to load.' : 'Activity couldn’t load.'}
          text={failure === 'slow' ? 'Nothing is lost. Try again in a moment.' : 'The app had a problem reading the history. Nothing is lost.'}
        />
      )}

      {queued.events.length > 0 && (
        <button className="ah-new" onClick={showQueued}>
          <ArrowUp size={16} aria-hidden="true" />
          {queued.events.length} new {queued.events.length === 1 ? 'action' : 'actions'}
        </button>
      )}

      <div className="ah-body">
        <section className="ah-list" aria-label="Activity" aria-busy={loading || searching}>
          <div className="ah-list-head"><span role="status">{statusLine}</span></div>
          {loading && !activity && (
            <div className="ah-skeleton" aria-hidden="true">
              {['62%', '48%', '70%', '55%', '66%', '40%'].map((width) => (
                <div key={width} className="ah-skeleton-row">
                  <span className="ah-skeleton-dot" />
                  <span className="ah-skeleton-lines"><span style={{ width }} /><span /></span>
                </div>
              ))}
            </div>
          )}
          {empty && (
            <div className="ah-empty">
              <h2>{emptyCopy[0]}</h2>
              <p className="ah-muted">{emptyCopy[1]}</p>
              {emptyCopy[2] && <button className="ah-secondary" onClick={clearFilters}>Clear filters</button>}
            </div>
          )}
          {!failure && groups.map((group) => (
            <div key={group.label}>
              <h2 className="ah-day">{group.label}</h2>
              <ol className="ah-rows">
                {group.events.map((event) => {
                  const name = personName(event);
                  const role = roleName(event);
                  const why = whyOf(event);
                  const isSelected = selected === event.eventId;
                  return (
                    <li key={event.eventId}>
                      <button
                        className={`ah-row${isSelected ? ' ah-row-selected' : ''}${fresh.includes(event.eventId) ? ' ah-row-fresh' : ''}`}
                        onClick={() => setSelected(isSelected ? null : event.eventId)}
                        aria-expanded={isSelected}
                      >
                        <Avatar name={name} />
                        <span className="ah-row-main">
                          <span className="ah-row-text">{sentenceOf(event)}</span>
                          <span className="ah-row-meta">{[name, role, placeOf(event)].filter(Boolean).join(' · ')}</span>
                          {why && <span className="ah-row-why">{why}</span>}
                        </span>
                        <span className="ah-row-side">
                          <time dateTime={event.occurredAt || undefined}>{timeOf(event.occurredAt)}</time>
                          <ResultPill event={event} />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
          {older.failed && (
            <div className="ah-older-problem" role="alert">
              <span><strong>Couldn’t load earlier activity.</strong> What’s on screen is unchanged.</span>
              <button className="ah-secondary" onClick={loadOlder}>Try again</button>
            </div>
          )}
          {!failure && activity?.nextCursor && !older.failed && (
            <div className="ah-more">
              <button className="ah-secondary" onClick={loadOlder} disabled={older.loading || loading || searching}>
                {older.loading ? 'Loading earlier activity…' : 'Show earlier activity'}
              </button>
            </div>
          )}
        </section>
        <Details event={pick} onClose={() => setSelected(null)} />
      </div>
    </div>
  );
}
