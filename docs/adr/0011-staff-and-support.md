# Staff access, support and communications

Keep the authenticated actor separate from the customer or staff record a command concerns. Surface a confirmed command result when a subsequent refresh fails. Keep a communications provider receipt distinct from the workflow state presented to a support agent.

Provider acceptance, a saved case update and a refreshed screen can occur at different times. The support workspace needs to retain the strongest available evidence for each.

## Decisions by source

The linked lines identify the implementation at the audit revision. Consecutive comments that explain one choice are recorded together. Identifying examples have been omitted where necessary.

### client/src/components/customerService/Conversation.js

- Render a small subset of \[example omitted\] emphasis as React nodes, never source HTML. [L11](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/Conversation.js#L11)

### client/src/components/customerService/IssueDetailPicker.js

- One deliberate selection supplies both existing taxonomy IDs. No inference. [L3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/IssueDetailPicker.js#L3)

### client/src/components/customerService/RequestActionForm.js

- Storage failure must not reverse a confirmed server save. [L15](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/RequestActionForm.js#L15)
- In-memory input remains available. [L70](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/RequestActionForm.js#L70)

### client/src/components/customerService/RequestActionForm.test.js

- Exercise the universal surface while keeping the earlier action-contract cases. [L19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/RequestActionForm.test.js#L19)

### client/src/components/customerService/RequestWork.js

- Keep in-memory draft when browser storage is unavailable. [L67](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/RequestWork.js#L67)
- Open the useful saved work directly, including a prior resolved request. [L80](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/RequestWork.js#L80)

### client/src/components/customerService/activityDraft.js

- Only user handlers call this helper. Loading a record, recovering a draft and polling establish a baseline; they must not create another staff edit. [L12–13](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/activityDraft.js#L12-L13)
- Legacy forms also hold private explanatory input and evidence. Retain their field changes without copying their text or technical identifiers. [L43–44](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/activityDraft.js#L43-L44)

### client/src/components/customerService/conversationHistory.js

- Several reviewed issues may share one source conversation. Count it once without losing any of its saved reviews or evidence links. [L3–4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/conversationHistory.js#L3-L4)

### client/src/components/customerService/requestTopics.js

- Existing 17-family classifications remain their original stored values. A current tag's explicitly selected include chooses its trusted action family. [L4–5](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/requestTopics.js#L4-L5)

### client/src/components/customerService/serviceUtils.js

- Keep the last response through transient failures, but discard it when access is denied or the record no longer exists. Revalidation is opt-in so older pages keep their existing refresh contract. [L28–30](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/serviceUtils.js#L28-L30)
- Effects run after render. Guard synchronously so a newly selected case can never be paired with the previous customer's payload, even for one frame. [L95–96](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/serviceUtils.js#L95-L96)
- Preserve inbox navigation while changing only the shared search/date filters. [L132](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/serviceUtils.js#L132)

### client/src/components/customerService/useArrivalObservations.js

- Observations stay account-local and retain the original visibility time on retry. [L3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/customerService/useArrivalObservations.js#L3)

### client/src/components/dashboard/matter-analytics/communications/ResolveModal.js

- keep modal open on error [L19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/matter-analytics/communications/ResolveModal.js#L19)

### client/src/components/employees/CreateEmployeeModal.js

- Error handled by Redux [L77](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/employees/CreateEmployeeModal.js#L77)

### client/src/components/employees/EditEmployeeModal.js

- Error handled by Redux [L69](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/employees/EditEmployeeModal.js#L69)

### client/src/components/employees/LeaveRequestModal.js

- Error handled by Redux [L64](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/employees/LeaveRequestModal.js#L64)

### client/src/components/users/CreateUserModal.js

- Error handled by Redux [L103](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/users/CreateUserModal.js#L103)

### client/src/components/users/EditUserModal.js

- Role validation [L132](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/users/EditUserModal.js#L132)
- Prevent changing own role to non-admin [L137](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/users/EditUserModal.js#L137)
- Remove password fields since we're not changing password here [L154](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/users/EditUserModal.js#L154)
- Error handled by Redux [L161](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/users/EditUserModal.js#L161)
- Users can't change their own role [L187](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/users/EditUserModal.js#L187)
- Users can't deactivate themselves [L194](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/users/EditUserModal.js#L194)

### client/src/components/users/UserPermissionsModal.js

- Build a clean permissions object containing only the canonical page keys. [L21](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/users/UserPermissionsModal.js#L21)
- The server already returns the effective permission set (role defaults for unconfigured users, stored choices once configured), so trust it. [L40–41](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/users/UserPermissionsModal.js#L40-L41)
- Error handled by Redux [L79](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/users/UserPermissionsModal.js#L79)
- Users can't change their own role [L110](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/users/UserPermissionsModal.js#L110)

### client/src/constants/permissions.js

- Canonical page-permission model for the app. MUST stay in sync with server/models/User.js (PERMISSION\_KEYS, ROLE\_DEFAULT\_KEYS, getDefaultPermissions). Every navigable page has exactly one key here; the sidebar (Layout.js), the route guards (App.js) and the permissions editor (UserPermissionsModal.js) all key off this list. [L1–6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/permissions.js#L1-L6)
- Legacy / non-page keys the server still stores. Not shown in the editor. [L66](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/permissions.js#L66)
- Which keys default to ON for each role. Keep identical to the server. [L71](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/permissions.js#L71)

### client/src/pages/Users.js

- You'll need to implement this API call in your userSlice dispatch(uploadProfilePicture({ userId: user.\_id, formData })) .unwrap() .then(() =&gt; { loadUsers(); setIsUploading(false); }) .catch(() =&gt; { setIsUploading(false); }); [L114–123](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Users.js#L114-L123)

### client/src/pages/customerService/CustomerChats.js

- Polling merges by source message identity; opening another contact invalidates every pending response. Older loaded pages keep their own pagination cursor. [L17–18](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/customerService/CustomerChats.js#L17-L18)
- Compare the full latest payload, including permissions and recovered context. Unchanged polls must not rebuild the loaded transcript. [L36–37](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/customerService/CustomerChats.js#L36-L37)

### client/src/pages/customerService/CustomerService.js

- An explicit account change discards the prior account's in-memory views and drafts. A transient request failure does not change this boundary. [L45–46](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/customerService/CustomerService.js#L45-L46)

### client/src/pages/customerService/customerService.css

- Compact service views: actions first, source details on demand. [L6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/customerService/customerService.css#L6)
- Staff inbox keeps the selected conversation beside its contact list. [L9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/customerService/customerService.css#L9)
- Source events belong to the timeline, never to a customer message bubble. [L14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/customerService/customerService.css#L14)
- Native inbox: compact customer-left / outgoing-right message rhythm. [L21](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/customerService/customerService.css#L21)
- Daily request work: customer context and actions remain together. [L55](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/customerService/customerService.css#L55)
- One inbox: navigation beside history, with actions alongside the conversation. [L77](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/customerService/customerService.css#L77)
- Approved compact inbox: one viewport, three independent reading surfaces. [L110](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/customerService/customerService.css#L110)
- Action forms preserve the compact inbox and secondary tools. [L183](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/customerService/customerService.css#L183)
- One consistent issue surface; secondary context stays in history. [L194](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/customerService/customerService.css#L194)

### client/src/pages/support/Inbox.js

- Resolve through the server first. A grouped chat's display anchor may not carry the verified link that is present on its current source contact. [L240–241](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/support/Inbox.js#L240-L241)
- File previews can use hash navigation when the History API rejects file URLs. [L646](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/support/Inbox.js#L646)

### client/src/pages/support/Inbox.test.js

- The display anchor deliberately has neither customerId nor sourceAccountMatched. [L66](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/support/Inbox.test.js#L66)

### client/src/pages/support/TicketActions.js

- Keep the existing action registry and command validation. A cancellation detail should not offer a financial refund as its completion outcome. [L9–10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/support/TicketActions.js#L9-L10)

### client/src/pages/support/TicketDetail.js

- A confirmed command is newer evidence than the preceding read. Keep its state visible if the follow-up refresh fails, until a current read arrives. [L219–220](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/support/TicketDetail.js#L219-L220)

### client/src/pages/support/serviceDesk.css

- Shared Matter desk sizing for workspace views and the original service tools. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/support/serviceDesk.css#L1)

### client/src/pages/support/workspace.css

- Keep Frappe Button slot icons and text on the same line. [L370](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/support/workspace.css#L370)

### client/src/store/slices/authSlice.js

- Only login and /auth/me establish this server-derived access flag. [L128](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/store/slices/authSlice.js#L128)

### server/config/customerServiceActions.js

- One serializable registry drives the staff form and authoritative validation. Templates record work, never perform operational/provider actions. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/customerServiceActions.js#L1-L2)

### server/config/customerServiceRequests.js

- Explicit request taxonomy. Legacy categoryIds remain unchanged for provenance. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/customerServiceRequests.js#L1)

### server/config/customerServiceTopicTags.js

- Exact staff Topic / Includes taxonomy. These tags do not rewrite legacy classification: each reason selects an existing, trusted action family. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/customerServiceTopicTags.js#L1-L2)
- This list intentionally contains only the previous 17 stored topic IDs. Newly added internal action families are not accepted as legacy Topic tags. [L79–80](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/customerServiceTopicTags.js#L79-L80)

### server/middleware/apiKeyAuth.js

- Static API-key auth for third-party / machine-to-machine access — separate from \`protect\` (the JWT login used by the app's own staff). A key is pure env config: no DB record, no login flow, so it can be handed to an external party without provisioning them a user account, and revoked by just changing the env var and restarting. DELIVERY\_API\_KEYS accepts one or more "label:key" pairs, comma-separated, e.g.: DELIVERY\_API\_KEYS=logistics\_partner:9f2a3c...,acme\_kitchen:7c1b90... A bare key with no label is accepted too (labelled "default"). Multiple labelled keys let you tell clients apart in logs and revoke one without affecting the others. Clients send the key as either header: x-api-key: &lt;key&gt; Authorization: Bearer &lt;key&gt; [L1–16](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/middleware/apiKeyAuth.js#L1-L16)
- Reuse the tooling key, but opt in only the worker's configured label to additional reporting evidence. Bare external keys use the default label. [L54–55](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/middleware/apiKeyAuth.js#L54-L55)

### server/middleware/auth.js

- Shared by HTTP and Socket.IO. Never accept a built-in fallback signing key. [L5](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/middleware/auth.js#L5)
- Allow access if no roles specified or user has one of the required roles [L63](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/middleware/auth.js#L63)
- Super admin has all permissions [L87](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/middleware/auth.js#L87)

### server/middleware/socketAuth.js

- No caller-supplied driver IDs or status rebroadcasts. HTTP routes validate and persist changes before emitting the authoritative server events. [L16–17](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/middleware/socketAuth.js#L16-L17)

### server/routes/auth.js

- Generate JWT Token No \`expiresIn\` — sessions never expire (drivers and dispatchers stay logged in indefinitely; a token is only invalidated by explicit logout or by the account being deactivated, checked on every request in middleware/auth.js's \`protect\`). [L11–15](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/auth.js#L11-L15)
- Idempotent: drop any existing entry for this token first, then add it fresh, so repeated calls (every login/session-restore) never duplicate. [L312–313](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/auth.js#L312-L313)

### server/routes/communications.js

- Local timezone offset (minutes) used to interpret time-only inputs as local time [L9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/communications.js#L9)
- If starts with @, keep it; Slack may still highlight [L28](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/communications.js#L28)
- Helper to format date without timezone shift [L43](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/communications.js#L43) [L349](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/communications.js#L349)
- endDate intentionally excluded from Slack per requirements [L60](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/communications.js#L60)
- Interpret as local date/time, then convert to UTC like deliveries route [L107](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/communications.js#L107)
- Keep macros as text if provided [L138](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/communications.js#L138)
- Keep new-customer numeric-like fields as text per requirements [L270](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/communications.js#L270)
- Try to edit the previous Slack message in-place [L300](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/communications.js#L300)
- Fallback: post an explicit update message [L304](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/communications.js#L304)
- Normalize to full-day bounds if only YYYY-MM-\[example omitted\] provided [L336](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/communications.js#L336)

### server/routes/customerService.js

- Initial setup exposes a minimal existing-account selector, never the staff administration document, password fields or arbitrary customer records. [L36–37](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/customerService.js#L36-L37)

### server/routes/customerServiceCustomers.js

- Check scope before the customer lookup so reviewers cannot enumerate IDs. [L134](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/customerServiceCustomers.js#L134)

### server/routes/customerServiceGallabox.js

- A lost response must replay its committed receipt, not refetch a moving provider window and reinterpret the original command as new evidence. [L25–26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/customerServiceGallabox.js#L25-L26)
- Profile labels are current, not historical message fields. Preserve the captured label when stable sender/message identity matches. The importer still rejects changed text, timestamps, type, conversation or attribution. [L39–41](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/customerServiceGallabox.js#L39-L41)

### server/routes/customerServiceWebhook.js

- This is an explicit normalized adapter contract, not an assumed native Gallabox payload. [L6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/customerServiceWebhook.js#L6)
- Success only after durable evidence commits. Same requestId is retry-safe. [L13](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/customerServiceWebhook.js#L13)

### server/routes/users.js

- Return a plain user object with \`permissions\` replaced by the effective set the client should enforce (role defaults for unconfigured users, stored values honoured — including explicit \`false\` — once configured). [L8–10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/users.js#L8-L10)
- Get drivers (accessible by all authenticated users) Get user by ID (users can access their own profile, admins can access any) [L106–107](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/users.js#L106-L107)
- Users can only access their own profile unless they're admin/super\_admin [L118](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/users.js#L118)
- Only mark configured when the caller sent an explicit permissions object. [L168](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/users.js#L168)
- Return user without password [L176](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/users.js#L176)
- Only admins can change role, permissions, and active status [L232](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/users.js#L232)
- Assign after role so the pre-save hook (which only re-seeds when permissions weren't also touched) doesn't discard these, and mark the user as explicitly configured so stored \`false\` values are enforced. [L245–247](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/users.js#L245-L247)
- Delete user (super\_admin only) [L271](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/users.js#L271)
- Prevent self-deletion [L281](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/users.js#L281)
- Prevent deletion of other super\_admins [L286](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/users.js#L286)

### server/scripts/customerServiceActionFixture.js

- Explicit loopback-only fixtures for reviewing the real application. No provider client, hosted credential or production server is loaded by this entry path. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceActionFixture.js#L1-L2)
- Additive and idempotent: existing review messages, work and history are untouched. [L62](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceActionFixture.js#L62)
- Stop without deleting any fixture work or recovery history. Restart reuses it. [L86](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceActionFixture.js#L86)

### server/scripts/customerServiceActionQa.js

- Synthetic local acceptance cases. This module never contacts a provider. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceActionQa.js#L1)
- Each stable ID is inserted once; retries never replace source content or work. [L34](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceActionQa.js#L34)
- Independent review and customer-directory journeys need their own records. [L82](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceActionQa.js#L82)

### server/scripts/customerServiceAppLoginPreview.js

- Existing app login + canonical workflow, confined to a preserved local copy. No environment secrets, provider clients, driver jobs or live database loaded. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceAppLoginPreview.js#L1-L2)
- Add separate, explicitly synthetic examples for the newly supplied support reasons. Existing conversations, classifications, reviews and history stay. [L52–53](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceAppLoginPreview.js#L52-L53)

### server/scripts/customerServiceArrivalAudit.js

- Bounded real-provider/durable-capture observation. Does not establish DOM visibility. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceArrivalAudit.js#L1)

### server/scripts/customerServiceCloud.js

- Explicit local-cache migration/recovery only; never falls back to MONGODB\_URI. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceCloud.js#L1)

### server/scripts/customerServiceCoverageReport.js

- Offline reconciliation over a coherent preservation export. No live queries. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceCoverageReport.js#L1)

### server/scripts/customerServiceDataStatus.js

- Bounded read-only metadata audit. Output includes private identities; keep outside Git. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceDataStatus.js#L1)

### server/scripts/customerServiceHttpBenchmark.js

- Bounded loopback HTTP timing. This does not measure rendered browser visibility. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceHttpBenchmark.js#L1)

### server/scripts/customerServiceLocalReadPreview.js

- Explicit loopback-only viewing mode for the local prototype. The destination app's login and staff grants are unchanged. No identity or grant is persisted. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceLocalReadPreview.js#L1-L2)
- Reuse an existing linked read scope. Prefer its existing reporting access. [L19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceLocalReadPreview.js#L19)
- The loopback gate is the preview's authority. Reuse the existing verified- actor/read-scope machinery without issuing any identity-provider session. [L31–32](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceLocalReadPreview.js#L31-L32)

### server/scripts/customerServicePracticeRequests.js

- Fictional intake text for every configured reason. No customer data or policy promise is inferred by this catalogue. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServicePracticeRequests.js#L1-L2)

### server/scripts/customerServicePreservationAudit.js

- Read-only canonical audit; restore writes only a newly created loopback test DB. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServicePreservationAudit.js#L1)

### server/scripts/customerServicePreview.js

- Explicit fictional rehearsals only. Production \[example omitted\] uses customerServiceAdminMount and the existing app login. Never load private reporting or live credentials. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServicePreview.js#L1-L2)

### server/scripts/customerServiceProviderAudit.js

- Bounded GET-only independent provider observation, never a whole-population claim. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceProviderAudit.js#L1)

### server/scripts/customerServiceQaCustomerContext.js

- Additive fixtures in the sandbox's own database. These profiles are explicitly fictional; they never create a real Matter account or infer a customer match. [L6–7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceQaCustomerContext.js#L6-L7)

### server/scripts/customerServiceRestoreChecks.js

- Read-only checks of an already isolated restore; never connects to cloud. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceRestoreChecks.js#L1)

### server/scripts/customerServiceSidebarSandbox.js

- Fictional, loopback-only practice harness. Never mounted by the normal app. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceSidebarSandbox.js#L1)
- This checker is additional QA evidence enforcement; normal action validation, ownership, stale-version checks and idempotent command handling still run. [L87–88](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceSidebarSandbox.js#L87-L88)

### server/scripts/customerServiceSyncFromLocal.js

- Establish the existing destination and limit loads on the local-only source. [L26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceSyncFromLocal.js#L26)

### server/scripts/customerServiceWorkbookProvenance.js

- Read-only workbook map; no fabricated messages, identities or operational writes. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceWorkbookProvenance.js#L1)

### server/services/customerServiceAccountIdentity.js

- A grouped inbox uses its oldest thread as a stable URL. That thread may predate identity reconciliation. Resolve only within the exact native contact/account/channel, and keep every conflicting observation blocking. [L6–8](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceAccountIdentity.js#L6-L8)
- All records here are internal source observations. This shared pure proof permits batched directory reads without weakening the per-thread account read. [L28–29](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceAccountIdentity.js#L28-L29)

### server/services/customerServiceActions.js

- A recorded terminal outcome ends the old work interval. Reopening keeps that outcome in history while starting a new interval of pending work. [L14–15](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceActions.js#L14-L15)

### server/services/customerServiceAdminMount.js

- Consume the canonical Supabase workflow. No alternate Mongo store, login route, collector, account/grant seeding or migration starts here. [L8–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceAdminMount.js#L8-L9)

### server/services/customerServiceApprovedAdmins.js

- Explicit CLI-only operations. The reviewed subject set is supplied privately; no real staff IDs or implicit account grants are shipped in application code. [L6–7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceApprovedAdmins.js#L6-L7)

### server/services/customerServiceCapture.js

- Native conversation/contact IDs establish the message's source thread, not its Matter customer. Retain the old association for review provenance and expose the conflict rather than blocking source capture or choosing either customer automatically. [L73–76](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCapture.js#L73-L76)
- Directory identity enrichment does not alter captured evidence or reviews. [L86](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCapture.js#L86)
- Refresh access metadata only; immutable source evidence and review revisions stay intact. [L105](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCapture.js#L105)
- Reopened primary candidates require an explicit fresh span; submitted revisions retain old evidence. [L147](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCapture.js#L147)

### server/services/customerServiceCaptureHealth.js

- Capture observation only; alert thresholds/destinations require explicit policy. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCaptureHealth.js#L1)

### server/services/customerServiceCloudCache.js

- Small local staff-workflow cache only; source messages stay in Postgres. [L3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudCache.js#L3)

### server/services/customerServiceCloudDirectory.js

- Only the reconciled MySQL users.id observation establishes the upstream user key. [L8](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudDirectory.js#L8)
- Creation can precede the first assignment. This internal lookup returns only the proven ticket key and never authorizes a customer profile read. [L30–31](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudDirectory.js#L30-L31)
- Recover an older blank anchor only after the ordinary assignment scope has admitted that exact thread. A matching source contact narrows the candidates; the shared source proof still rejects ambiguous, stale or overridden groups. [L43–45](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudDirectory.js#L43-L45)
- Reuse the same staff-scoped customer relation. These are captured source observations; a navigation override never grants operational authority. [L115–116](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudDirectory.js#L115-L116)

### server/services/customerServiceCloudRuntime.js

- Explicit opt-in only. The unrelated driver/reporting runtime is untouched. [L4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudRuntime.js#L4)
- The verified published head is immediately readable; catch-up runs in the background so a restart does not hold the staff shell behind bookkeeping. [L18–19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudRuntime.js#L18-L19)

### server/services/customerServiceCloudStore.js

- E literals escape both SQL delimiters and backslashes, independently of standard\_conforming\_strings. A constant lets Postgres use partial indexes; convert\_from(hex) is STABLE and forced full archive scans on access checks. [L8–10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudStore.js#L8-L10)
- Source reads in a workflow reuse its client. The read callback retains a database-enforced read-only scope; another store never inherits this one. [L26–27](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudStore.js#L26-L27)
- Mongo is the existing transactional worker cache. Supabase is the durable published store; no success is reported by callers until publication succeeds. [L71–72](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudStore.js#L71-L72)
- Recovery target must be an empty service cache. No existing cache is replaced. [L110](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudStore.js#L110)

### server/services/customerServiceCloudTransport.js

- Reuse a small server-only pool. Opening a new TLS process for every five-second inbox poll made the cloud preview unnecessarily slow. Never expose this config. [L5–6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudTransport.js#L5-L6)
- Idle socket failures are retried by the next request. [L12](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudTransport.js#L12)
- Queue an entire scoped read together. Concurrent source reads must not interleave savepoints or put a subsequent workflow write in read-only mode. [L39–40](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudTransport.js#L39-L40)
- Match ordinary pooled reads: all successful statements use one round trip. A SQL error stops the batch before cleanup, handled below. [L49–50](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudTransport.js#L49-L50)
- Rolling back this read savepoint restores transaction settings, even after earlier workflow writes, without discarding those writes. [L62–63](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudTransport.js#L62-L63)

### server/services/customerServiceCloudWorkflow.js

- Fail closed for mutation methods that have not been ported. [L108](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceCloudWorkflow.js#L108)

### server/services/customerServiceContactFormat.js

- Matter's UAE local mobile format is normalized explicitly; no suffix match. [L6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceContactFormat.js#L6)
- UAE country code is already explicit; the national trunk 0 is omitted internationally. Never add a country code to a bare nine-digit value. [L8–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceContactFormat.js#L8-L9)

### server/services/customerServiceContactLinks.js

- Used only after the reader's normal authorization; does not expose review evidence. [L14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceContactLinks.js#L14)

### server/services/customerServiceContextRecovery.js

- Metadata-only recovery: never rewrite message evidence, ownership, or reviews. [L3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceContextRecovery.js#L3)

### server/services/customerServiceConversationHistory.js

- A read-only projection of already-authorized records. Capture placeholders remain intact; a conversation preview does not classify or resolve an issue. [L6–7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceConversationHistory.js#L6-L7)

### server/services/customerServiceDestination.js

- Shared by the destination entrypoint and isolated local preview. This is a consumer of the existing cloud writers, not another capture/cache publisher. It never installs login routes, changes users/memberships, or runs migrations. [L7–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceDestination.js#L7-L9)
- The destination also serves unrelated operational screens. A customer-service connection/configuration failure must close only these routes, not hold the entire app's startup or fall back to writing an old Mongo workflow. [L31–33](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceDestination.js#L31-L33)
- Cloud ownership is explicit even when startup fails: never start superseded local collectors against a second source/workflow store. [L42–43](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceDestination.js#L42-L43)

### server/services/customerServiceDirectoryWriter.js

- Splitting by code point keeps \[example omitted\] intact across SQL and JSON boundaries. [L47](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceDirectoryWriter.js#L47)
- A lost acknowledgment may follow a successful commit. Settle under the same lock before cleaning up or reporting a failure. [L58–59](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceDirectoryWriter.js#L58-L59)

### server/services/customerServiceGallabox.js

- Verified contract: \[example omitted\] This probe is read-only and intentionally independent of renewal-message keys. [L5–6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallabox.js#L5-L6)
- Bound the body while streaming, including responses without Content-Length. [L19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallabox.js#L19)
- These two native read contracts were verified against this account on 2026-11-06. Message page=1/2/3 yielded distinct pages then an empty page. Verified 2026-11-07: conversation page/offset/skip repeat the same window; channelId must be sent to discover each authorized channel. Even exhausted message pages do not prove source retention or a stable snapshot while new messages arrive. [L48–52](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallabox.js#L48-L52)
- Verified read-only status filter includes open chats outside the recent window. [L58](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallabox.js#L58)
- Some source messages have no conversation ID. Retain them under an explicit contact group instead of inventing an assignment or dropping them. [L100–101](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallabox.js#L100-L101)
- A single bounded page supports durable automatic checkpoints. Only trusted server discovery supplies the conversation; every returned row is re-scoped. [L122–123](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallabox.js#L122-L123)
- Verified against known IDs preserved in the historical workbook on 2026-11-06. This recovers native contact scope without relying on names or guessed threads. [L139–140](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallabox.js#L139-L140)
- \[example omitted\] (GET contact by ID). [L153](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallabox.js#L153)

### server/services/customerServiceGallabox.test.js

- Fictional fixtures preserve the field shapes independently observed in the authenticated read-only API on 2026-11-06; never check in captured customer data. [L34–35](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallabox.test.js#L34-L35)

### server/services/customerServiceGallaboxSync.js

- Unique scope plus expiring fenced lease protects multiple server processes. [L19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallaboxSync.js#L19)
- The newest native conversation determines the contact's current queue. Never touch review ownership, classifications, message chronology or history. [L32–33](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallaboxSync.js#L32-L33)
- A discovered open conversation must be visible even before its first history page is captured. Only provider identities are used here. [L38–39](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallaboxSync.js#L38-L39)
- Incoming catch-up has its own durable cursor, independent of deep scans. Run one live page first, then one historical page so both make progress. [L59–60](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallaboxSync.js#L59-L60)
- Keep live discovery and recovery responsive during a large history scan. [L80](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallaboxSync.js#L80)
- At-least-once import precedes checkpoint. A crash replays IDs safely. [L94](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallaboxSync.js#L94)
- Short-lived staff-directory cache avoids doubling provider reads when both lanes are active. Message/discovery responses are never cached. Each worker owns its cache, so credentials/accounts cannot share cached identities. [L111–113](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallaboxSync.js#L111-L113)
- The normal scoped reader reports invalid provider responses. [L124](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallaboxSync.js#L124)
- Local/administrative backfill entrypoint. Workbook scope must match configured native account+channel; no names or guessed conversation identities are used. [L132–133](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceGallaboxSync.js#L132-L133)

### server/services/customerServiceHistoryIdentity.js

- Filename scope is preserved from the original export comment. It is used only with an exact native message ID from an authenticated account/channel read. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceHistoryIdentity.js#L1-L2)

### server/services/customerServiceHistorySeeds.js

- Conversation exports supply contact seeds for a scoped native read, not proof of message completeness. A seed's id remains an actual source conversation ID. [L4–5](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceHistorySeeds.js#L4-L5)

### server/services/customerServiceHistoryWorkbook.js

- This workbook is a curated review, not the native message export. Preserve its source observations without inferring account, contact, sender or conversation. [L16–17](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceHistoryWorkbook.js#L16-L17)
- Synthetic groups are connected components of overlapping curated transcript rows. They are explicitly NOT native Gallabox conversations or customer links. [L77–78](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceHistoryWorkbook.js#L77-L78)

### server/services/customerServiceHostedCapture.js

- Retain saved author display names when a provider profile is renamed. [L80](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceHostedCapture.js#L80)
- Existing human reviews and classifications are immutable to capture. A separate source revision exposes stale evidence without deleting judgments. [L93–94](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceHostedCapture.js#L93-L94)
- Live lanes precede historical work, bounded per invocation. [L129](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceHostedCapture.js#L129)

### server/services/customerServiceIdentity.js

- A reviewed declaration is evidence only while its exact native source and current directory identity still validate. It never rewrites the source phone. [L29–30](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceIdentity.js#L29-L30)
- Reviewed sender evidence is conversation-scoped. A complete digest deliberately invalidates on any new or edited message; it never grants future contact ownership. [L51–52](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceIdentity.js#L51-L52)
- This is an exact provider recipient-ID join, never a suffix/country guess. Preserve the raw local endpoint and require its canonical counterpart in the same digest-bound reviewed set. Any current competing owner vetoes it. [L81–83](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceIdentity.js#L81-L83)
- Explicit manual review of a successful account-selection screenshot. The email is not inferred by \[example omitted\], and ownership never extends beyond the reviewed digest. [L99–100](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceIdentity.js#L99-L100)
- Changing a previous identity requires explicit reconciliation, not a silent move. [L181](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceIdentity.js#L181)
- Upgrade earlier native captures with their verified source contact reference. A customer author ID is a native contact ID; staff author IDs are never used. [L214–215](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceIdentity.js#L214-L215)
- Original export filenames retain account identity. Match exact native IDs within that account, keeping the curated representation untouched. Group ownership additionally requires every message to resolve to verified contacts belonging to one currently verified customer; missing/mixed evidence stays unresolved. [L231–234](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceIdentity.js#L231-L234)
- Fence current identity observations before propagating their saved links. [L297](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceIdentity.js#L297)

### server/services/customerServiceInbox.js

- Group only a verified native contact within its original account/channel. The oldest stored thread ID is a stable view anchor; source documents stay intact. [L25–26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceInbox.js#L25-L26)
- This exact outgoing away template was confirmed by the operator. Never infer automation from a missing staff ID or from similar customer text. [L31–32](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceInbox.js#L31-L32)
- Source browsing is an explicit service-member capability, separate from review assignment. No review documents or another reviewer's judgments are returned. [L40–41](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceInbox.js#L40-L41)

### server/services/customerServiceInternalNoteRepair.js

- Only classification and derived contributor fields change; messages' source evidence, issue revisions, reviews and submitted judgments remain untouched. [L5–6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceInternalNoteRepair.js#L5-L6)

### server/services/customerServiceIssueMigration.js

- Ignore display whitespace/parentheses only outside quoted SQL values. A field named "origin \[example omitted\]" must not compare equal to "originMessageId". [L13–14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceIssueMigration.js#L13-L14)
- Data-only signatures include every private table, not just request counts. Receipts contain hashes/counts; no customer payloads or credentials are logged. [L27–28](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceIssueMigration.js#L27-L28)
- This runner intentionally cannot target the hosted database or a regular app database. Live rollout is a separate decision; no automatic startup migration. [L41–42](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceIssueMigration.js#L41-L42)

### server/services/customerServiceMatterDirectory.js

- Only the source's explicit matterCustomerId may join delivery and website records. Similar names, emails, phones and subscription references never join. [L64–65](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMatterDirectory.js#L64-L65)
- Source profiles remain visible even if a name/contact has changed over time. [L85](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMatterDirectory.js#L85)

### server/services/customerServiceMatterDirectoryRefresh.js

- Full reconciliation evidence belongs to the generation manifest once. Copying thousands of source links into every customer can exceed JSON/BSON limits. [L17–18](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMatterDirectoryRefresh.js#L17-L18)
- Reading the same source row again updates its observation date, not its identity. Property order and absent/default fields are not evidence changes. [L23–24](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMatterDirectoryRefresh.js#L23-L24)
- Retain the committed projection verbatim; never reconstruct source rows or infer links. [L37](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMatterDirectoryRefresh.js#L37)
- Saved admin observations remain distinct evidence; isolated Supabase copies never enter this automatic matching projection. [L51–52](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMatterDirectoryRefresh.js#L51-L52)
- Local preview writes only. Each source is read independently; a partial API refresh retains the complete, reconciled remote projection and its old date. [L58–59](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMatterDirectoryRefresh.js#L58-L59)

### server/services/customerServiceMatterDirectoryRefresh.test.js

- Simulate a reviewed, explicit evidence bridge without rewriting the original delivery profile. [L63](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMatterDirectoryRefresh.test.js#L63)

### server/services/customerServiceMedia.js

- Verified 2026-11-06: native media.path uses this host, with account/file paths. Provider URLs remain private and no API credentials are forwarded to storage. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMedia.js#L1-L2)
- Authorization must finish before any lookup or provider request. [L38](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMedia.js#L38)
- Inbox attachments are available to active service members independently of review assignment, but only after validating the exact captured conversation. [L46–47](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMedia.js#L46-L47)

### server/services/customerServiceMessageEvidence.js

- Internal notes retain their real staff actor but are not sent to customers. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMessageEvidence.js#L1)

### server/services/customerServiceMysqlComposition.js

- Full database customer profiles and subscription API records have independent observation times. Only their explicit canonical Matter IDs may join. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMysqlComposition.js#L1-L2)
- subscription.user\_id is independent source evidence. Matching an API customer\_id label cannot override a contradictory database owner. [L5–6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMysqlComposition.js#L5-L6)

### server/services/customerServiceMysqlDirectory.js

- Local preview only. The owner explicitly approved this source's existing REQUIRED encryption-only mode; this is not certificate-verified transport. [L6–7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceMysqlDirectory.js#L6-L7)

### server/services/customerServiceNativeContext.js

- Recover source presentation fields without rewriting the original message body. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceNativeContext.js#L1)

### server/services/customerServicePolicy.js

- Membership is a separate explicit grant. Generic page and administrator permissions never manufacture service membership or supervision. [L12–13](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServicePolicy.js#L12-L13)
- Round-robin original-agent strata first; hashed order supplies a stable baseline sample independent from the separate targeted queue. [L61–62](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServicePolicy.js#L61-L62)

### server/services/customerServiceProviderInbox.js

- These are provider conversation fields, independent of local review ownership. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceProviderInbox.js#L1)
- Verified native conversation responses omit assigneeId for unassigned chats. An unsupported status/partial object must not silently become an open backlog item. [L5–6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceProviderInbox.js#L5-L6)

### server/services/customerServiceProviderInbox.test.js

- Capability fields are deliberately the same ones used by the real staff gate. [L26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceProviderInbox.test.js#L26)

### server/services/customerServiceRemoteDirectory.js

- This client is independent of the application's Mongoose connection. Only countDocuments and projected find queries are issued to the remote database. [L3–4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceRemoteDirectory.js#L3-L4)
- No credential-bearing driver errors are exposed. [L35](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceRemoteDirectory.js#L35)

### server/services/customerServiceReporting.js

- Explicit customer-service reporting grant; no driver role or Supabase membership is manufactured. This local bridge remains read-only. [L12–13](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceReporting.js#L12-L13)
- Same staff login, independently checked reporting membership. Cookie contains only an opaque short-lived capability; upstream credentials never reach report HTML. [L18–19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceReporting.js#L18-L19)

### server/services/customerServiceRequestPolicy.js

- Stable IDs identify one warning per source obligation and rule revision. [L62](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceRequestPolicy.js#L62)

### server/services/customerServiceRequests.js

- Only explicit linked evidence contributes to this request's response clock. [L236](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceRequests.js#L236)
- A deep link selects its exact record across tabs, while retaining the caller's authorized conversation scope. It must not disappear behind an old page offset. [L265–266](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceRequests.js#L265-L266)
- The Follow-ups page reads the same embedded obligations edited in the inbox. [L297](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceRequests.js#L297)
- Conversation context is included on reads, not copied into the durable record. Count both explicit links and conversation scopes so the same reply cannot become an independently attributed answer to sibling issues. [L323–325](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceRequests.js#L323-L325)

### server/services/customerServiceSession.js

- Cache only a short in-flight rotation result; authorization is rechecked for every caller. [L13](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceSession.js#L13)

### server/services/customerServiceStaffAuth.js

- The destination app already authenticates its users. Resolve its verified subject to the canonical staff ID; never match names/emails or create grants. [L10–11](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceStaffAuth.js#L10-L11)
- Matter /auth/me omits isActive; its authenticate middleware rejects disabled users. [L31](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceStaffAuth.js#L31)
- Opt-in on service routes only. Shared app/driver authentication is unchanged. [L37](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceStaffAuth.js#L37)

### server/services/customerServiceStaffDirectory.js

- Resolve and check the exact login plus active staff in one snapshot. No access cache. [L21](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceStaffDirectory.js#L21)

### server/services/customerServiceSupabaseApiMirror.js

- A completed upstream read is committed before the local app receives the data. The historical source\_private import is never modified by this writer. [L11–12](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceSupabaseApiMirror.js#L11-L12)

### server/services/customerServiceSupabaseDirectory.js

- Deliberately fixed identifiers and projection: this reader cannot run caller SQL. [L8](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceSupabaseDirectory.js#L8)
- Provider diagnostics can contain private details; drain but never retain them. [L26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceSupabaseDirectory.js#L26)
- Server-only transport. Fixed source readers/writers define their own SQL. [L65](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceSupabaseDirectory.js#L65)
- Cloud queries constrain read-only mode to their transaction, not a pooled session. [L73](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceSupabaseDirectory.js#L73)

### server/services/customerServiceSupabaseOverlay.js

- A reread of an imported copy is a new observation, not a new upstream edit. [L3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceSupabaseOverlay.js#L3)
- An absent source Matter ID cannot contradict an already verified delivery alias. Only an explicit incoming Matter ID can conflict with its retained owner. [L14–15](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceSupabaseOverlay.js#L14-L15)

### server/services/customerServiceTicketTypes.js

- Persist the reviewed template and label at the time of staff confirmation. [L66](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceTicketTypes.js#L66)

### server/services/customerServiceWorkflow.js

- Provision lazily on the first authorized command. Unique \_id arbitrates concurrent first use across processes without an in-memory mutex. [L55–56](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceWorkflow.js#L55-L56)
- \[example omitted\] the shared write before reading the queue makes claims, membership changes and allocation serializable across PM2 workers. [L79–80](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceWorkflow.js#L79-L80)
- Transactions are required. Never fall back to separate unsafe writes. [L98](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceWorkflow.js#L98)
- Keep the original empty payload fingerprint for unfiltered command replay. [L174](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceWorkflow.js#L174)
- Store only review fields, never caller supplied actor, assignment or status. [L195](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceWorkflow.js#L195)
- Writing the read issue makes a concurrent capture transaction conflict, preventing an obsolete source snapshot from being committed as current. [L267–268](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceWorkflow.js#L267-L268)
- Reopening an obligation also reopens attention on the linked issue. [L340](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceWorkflow.js#L340)
- Directory lists need scope and issue references, not the capped reporting snapshot. [L434](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceWorkflow.js#L434)
- The original is written as well, so concurrent source capture cannot create a split against an obsolete conversation revision. [L553–554](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceWorkflow.js#L553-L554)

### server/services/customerServiceWorkspace.test.js

- Serialize independent connections, just as a one-client pg.Pool would. [L91](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceWorkspace.test.js#L91)
- Supply only the isolated staff account lookup. The existing JWT verification and subject mapping run. [L132](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceWorkspace.test.js#L132)
- Fixture history is loaded in its own transaction. This local setting cannot leak into the real workflow commands exercised by the test. [L150–151](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceWorkspace.test.js#L150-L151)

### server/services/customerServiceWorkspaceReads.js

- Each read starts from a permitted ticket, its captured source, and current verified directory identity. [L120](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceWorkspaceReads.js#L120)

### server/tests/customerService.browser.mjs

- Remote, isolated QA only. Never imports production server.js or starts its jobs. [L2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerService.browser.mjs#L2)
- Timer, real provider adapter and DB complete without clicking capture. [L151](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerService.browser.mjs#L151)

### server/tests/customerServiceActions.integration.test.js

- Registry-wide persistence acceptance; every record here is synthetic and local. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceActions.integration.test.js#L1)
- All terminal cases were explicitly reopened, so previous outcomes cannot count as resolved. [L75](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceActions.integration.test.js#L75)

### server/tests/customerServiceCache.browser.mjs

- \[example omitted\] worker/cache regression with fictional responses and a loopback-only server. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceCache.browser.mjs#L1)

### server/tests/customerServiceData.integration.test.js

- Remote CI only: never fall back to MONGODB\_URI, real staff or a shared database. [L24](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceData.integration.test.js#L24)
- The existing Customer schema declares conflicting legacy email indexes. Exercise the new unique indexes without altering that unrelated schema. [L43–44](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceData.integration.test.js#L43-L44)
- All provider access is a boundary fixture. No test can reach a live Matter API. [L55](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceData.integration.test.js#L55)
- Only this invocation's verified, randomly named database may be removed. [L77](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceData.integration.test.js#L77)

### server/tests/customerServiceDestination.integration.test.js

- Legacy key is deliberately absent. Include archived history and an old command receipt so migration preservation is more than an empty-table test. [L63–64](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceDestination.integration.test.js#L63-L64)

### server/tests/customerServiceDirectoryPublication.postgres.mjs

- A conflicting newer source, discovered during the final transaction, must roll back the first mirror as well as the directory and revision. [L42–43](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceDirectoryPublication.postgres.mjs#L42-L43)

### server/tests/customerServiceDirectoryRefresh.integration.test.js

- Reopen the connection and recreate the worker: provenance must survive process reload. [L25](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceDirectoryRefresh.integration.test.js#L25)

### server/tests/customerServiceMedia.browser.mjs

- Fictional media, isolated random database, real built UI and authenticated routes. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceMedia.browser.mjs#L1)
- Saved review state must survive a later refresh of retrieval metadata. [L39](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceMedia.browser.mjs#L39)
- Images load automatically when the attachment enters the viewport. The old button disappears after successful loading; waiting to click it races the actual product behavior. Require decoded, rendered private image bytes. [L70–72](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceMedia.browser.mjs#L70-L72)

### server/tests/customerServiceWorkflow.integration.test.js

- CI must opt in to an isolated MongoDB replica set. Never use MONGODB\_URI. [L16](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceWorkflow.integration.test.js#L16)
- Only this process's randomly named database collections can be removed. [L35](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceWorkflow.integration.test.js#L35)
- This test-owned update represents a subsequently verified media resource; normal imports cannot manufacture media availability from a placeholder. [L321–322](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/customerServiceWorkflow.integration.test.js#L321-L322)
