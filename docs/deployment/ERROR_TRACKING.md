# Server error tracking (Sentry)

The API reports server errors to Sentry when `SENTRY_DSN` is set. Without it, nothing is sent and behaviour is unchanged.

## What is reported

- Errors that reach the Express error handler with a 5xx (or no) status. 4xx errors are not reported.
- Uncaught exceptions and unhandled promise rejections, flushed for up to 2 seconds before the process exits.
- Each event carries `service`, `role` (`web` or `legacy-jobs`), `method`, the route pattern (for example `/api/bags/:id`, never the concrete URL), `status_code`, `request_id` (matches the `X-Request-ID` response header) and, on managed releases, the release SHA.

## What is never sent

`sendDefaultPii` is off and `beforeSend` scrubs every event: the concrete request URL (paths can hold emails and invite tokens; only the route pattern tag is kept), request bodies, cookies, query strings and all headers except `user-agent`, `content-type`, `content-length` and `x-request-id` are dropped; user data is reduced to an id; query strings and fragments are stripped from outgoing-call breadcrumb URLs (geocoding calls carry API keys and addresses there); email addresses (including percent-encoded ones) and phone numbers are masked in messages, exception values, breadcrumbs and source context; keys that look like passwords, tokens, keys, emails, phones or addresses are redacted; local variables are never captured; console breadcrumbs are dropped because existing logs print emails.

## Configuration

Add to the shared server `.env` (read by web releases and the legacy job owner):

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `SENTRY_DSN` | yes, to enable | unset | Create a Node.js project, for example `matter-admin-server`, in the same Sentry organization as the driver app |
| `SENTRY_ENVIRONMENT` | no | `NODE_ENV` | Use `production` on the droplet |
| `SENTRY_TRACES_SAMPLE_RATE` | no | `0` | Performance tracing is off; 0 to 1 |

Web releases pick up the change on the next managed release. The legacy job owner only does so when it is restarted under its own procedure in the [API handoff](API_HANDOFF.md).

## Limits

Sentry is loaded with a top-level import, not `node --import`, so automatic performance instrumentation of Express, MongoDB and HTTP is incomplete. Error capture does not depend on it. Switching the start command to `node --import ./instrument.js server.js` would enable full tracing but changes the managed release start command, so it is left for a separate change.

## Rollback

Remove `SENTRY_DSN` from the `.env` and release; the integration becomes a no-op. Reverting the commit removes it entirely.
