# Application and data contracts

Preserve business-date boundaries across storage and display. Capture the actor and persisted outcome when describing an action. Keep the distinction between a displayed operation and a confirmed write when recording activity.

Several entry points render the same data. An HTTP response alone cannot establish who made a change or which data was saved. The implementation-specific records below cover additional contracts that apply only to their own modules.

## Decisions by source

The linked lines identify the implementation at the audit revision. Consecutive comments that explain one choice are recorded together. Identifying examples have been omitted where necessary.

### client/public/service-worker.js

- Audit responses require current staff authorization and generation checks. Leave them to the network and their private HTTP headers, never the driver app's persistent offline cache or navigation fallback. [L6–8](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/public/service-worker.js#L6-L8)
- Intentionally exclude '/' (index.html) to avoid sticky old shell [L21](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/public/service-worker.js#L21)
- Remove live-only entries left by an earlier worker; retain operational offline assets and queued delivery requests in the current cache. [L59–60](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/public/service-worker.js#L59-L60)
- Fetch event - Prefer network for navigations; cache-first for static [L74](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/public/service-worker.js#L74)
- Staff permissions and case data must be checked on each request. [L86](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/public/service-worker.js#L86)
- Production kitchen inputs and reconciliation must fail when offline. A previously cached successful response cannot establish current Matter data. [L98–99](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/public/service-worker.js#L98-L99)
- Handle API requests - Network first with offline queue [L114](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/public/service-worker.js#L114)
- Clone response and cache successful GET API responses only (Cache API limitation) [L119](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/public/service-worker.js#L119)
- If offline, try to return cached API response (only for GET requests) [L129](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/public/service-worker.js#L129)
- Handle page navigation - Network first (prevents stale index.html) [L155](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/public/service-worker.js#L155)
- Handle static assets - Cache first [L175](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/public/service-worker.js#L175)

### client/src/App.js

- Protected Route Component [L67](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/App.js#L67)
- A page is visible only when its permission is explicitly granted. The server sends the effective set (role defaults for unconfigured users, the admin's stored choices — including explicit false — once configured). [L111–113](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/App.js#L111-L113)
- Ordered by likelihood of being granted — first page the user can actually see becomes their landing / fallback route. Permission-driven now, no role list. [L125–126](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/App.js#L125-L126)
- \[example omitted\] to the user's first available page, but renders an access-denied screen instead of navigating when that page is the one we're already on (prevents a redirect loop when the user has no granted pages at all). [L200–202](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/App.js#L200-L202)
- Blocks access unless the user's permission for a given key is explicitly granted (super\_admin always passes). [L225–226](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/App.js#L225-L226)
- Separate guard for partner portal — uses partnerToken, not internal user token [L237](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/App.js#L237)
- Guard for the member portal — uses memberToken; no member login page, so fall back to the last-used join link (or home). [L244–245](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/App.js#L244-L245)
- Standalone design preview (demo data only). The real redesigned flow is served from /menu-select/:token itself, for every menu. [L605–606](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/App.js#L605-L606)

### client/src/EntryApp.js

- Do not evaluate the staff Redux stores for a customer link: some stores read localStorage while loading and can fail before React renders in Safari. [L24–25](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/EntryApp.js#L24-L25)

### client/src/components/ActivityHistoryAccess.js

- History checks the current session before mounting its private content. Other pages retain the existing background refresh without waiting for that check. [L8–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/ActivityHistoryAccess.js#L8-L9)
- Match the credential used by the API client, including a change in another tab. [L24](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/ActivityHistoryAccess.js#L24)

### client/src/components/ActivityHistoryAccess.test.js

- CRA's older Jest resolver cannot follow the installed router's package export map. Use its real \[example omitted\] implementation rather than replacing navigation. [L8–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/ActivityHistoryAccess.test.js#L8-L9)
- React Router uses the standard text encoder, which jsdom does not provide. [L12](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/ActivityHistoryAccess.test.js#L12)

### client/src/components/Layout.js

- Check if a nav item should be visible for the current user. Permission wins: a page keyed with \`permission\` shows iff that permission is explicitly granted (server sends the effective set). Items with no permission key (e.g. Store Keeper) fall back to their \`roles\` list. [L120–123](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/Layout.js#L120-L123)
- The Dashboard is the delivery operations view, so its top-bar label is "Operations". [L159](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/Layout.js#L159)
- A document boundary lets the review frame protect drafts on exit and Back. [L195](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/Layout.js#L195)
- A separate mobile dialog keeps native modality out of the desktop sidebar. [L249](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/Layout.js#L249)
- Pages can portal their controls here (the Dashboard puts its date navigation in it). [L307](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/Layout.js#L307)

### client/src/components/Layout.test.js

- jsdom has no top layer. Assert the component calls the native lifecycle; keyboard containment and focus restoration are checked in a real browser. [L24–25](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/Layout.test.js#L24-L25)

### client/src/components/UpcomingPlanSection.js

- Read only the nested Matter response. Scheduled IDs may return 404 when requested directly; current-plan and internal customer values are not defaults. [L29–30](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/UpcomingPlanSection.js#L29-L30)

### client/src/components/ZoneColorManager.js

- Generate a deterministic color for a zone [L25](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/ZoneColorManager.js#L25)

### client/src/components/dashboard/matter-analytics/MatterAnalyticsDashboard.js

- Dubai "today", refreshed when the tab regains focus (the page can stay open overnight). [L21](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/matter-analytics/MatterAnalyticsDashboard.js#L21)
- Only open incidents are shown, so don't pull the whole history. [L52](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/matter-analytics/MatterAnalyticsDashboard.js#L52)

### client/src/components/dashboard/matter-analytics/RecordDetail.js

- Non-modal companion panel on wide screens; focus stays on the originating row. [L51](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/matter-analytics/RecordDetail.js#L51)
- Focused dialog on phones and tablets. [L75](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/matter-analytics/RecordDetail.js#L75)

### client/src/components/dashboard/matter-analytics/WorkspaceChart.js

- Top to bottom. Missing timing only stacks in the single-day (hourly) view. [L6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/matter-analytics/WorkspaceChart.js#L6)
- Axis labels are thinned so a long range stays readable: about 15 labels on wide screens, about 6 on phones (every bucket keeps its own hover, focus and select target). [L9–10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/matter-analytics/WorkspaceChart.js#L9-L10)
- \[example omitted\] counts chart. Hover/focus only shows a tooltip; activating a segment or a label selects it (the owner narrows the table with it, never the overview totals). [L35–36](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/matter-analytics/WorkspaceChart.js#L35-L36)
- Fixed-position tooltip anchored to the column and clamped to the viewport, so the chart's horizontal scroll container never clips it. [L47–48](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/matter-analytics/WorkspaceChart.js#L47-L48)

### client/src/components/events/CreateEventModal.js

- derive company name from the logged‑in user so the field is not editable available companies and their stored logos [L79–80](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/events/CreateEventModal.js#L79-L80)

### client/src/components/events/EventCalendarView.js

- Yellow Block event delivered by a Matter driver: half Yellow Block pink, half Matter blue, and labelled as such. [L36–37](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/events/EventCalendarView.js#L36-L37)

### client/src/components/events/EventDetailModal.js

- On mobile devices, native share usually includes \[example omitted\] directly. [L271](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/events/EventDetailModal.js#L271)
- Desktop fallback: download PDF then open \[example omitted\] chat text. [L281](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/events/EventDetailModal.js#L281)

### client/src/constants/componentSelectionRules/index.js

- Selection-only rules. Kitchen/auto-assignment deliberately keeps its own policy. [L7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/componentSelectionRules/index.js#L7)
- Protein type is authoritative even when the recipe name is generic. [L30](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/componentSelectionRules/index.js#L30)
- A customer preference is independent of the kitchen action: keeping a public carb/veg does not cancel the private replacement of salad or its dressing. [L64–65](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/componentSelectionRules/index.js#L64-L65)
- Audit kept sides separately: carbConflict/vegConflict are kitchen swaps. [L79](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/componentSelectionRules/index.js#L79)

### client/src/constants/exclusionList.js

- Canonical exclusion phrase list — all items from the predefined list. Sorted longest-phrase-first so the greedy matching always picks the most specific phrase. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/exclusionList.js#L1-L2)
- Takes a raw mealExclusion string (possibly stored as "all, fish" or "All Fish,Eggplant") and returns a clean array of canonical phrases matched against EXCLUSION\_LIST. Uses greedy longest-match, so "all fish" (2 consecutive tokens) becomes "All Fish" instead of \["All", "Fish"\]. Unrecognized tokens are kept as-is. [L182–188](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/exclusionList.js#L182-L188)
- 2. Greedy multi-token assembly — try to combine adjacent tokens into a known phrase e.g. tokens \["all","fish"\] → "All Fish" EXCLUSION\_LIST is sorted longest-first so we always try the most specific match first [L213–215](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/exclusionList.js#L213-L215)
- Unknown token — keep as-is [L234](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/exclusionList.js#L234)
- Umbrella exclusion phrases that should catch more than just their own literal name — a customer excluding "All Nuts" needs to be blocked from a meal whose ingredient is named "almond" or "cashew", not just one literally named "nuts". Keys are lowercased canonical phrases (matching what groupExclusions/EXCLUSION\_LIST produce); values are the specific ingredient names, also lowercased. NOTE: the nut list below reads "peanut, walnut, cashew, pistachio, almond" — "Cashew" fills a gap the original request typo'd as "Cajun" (not a nut); flag if that substitution is wrong. [L243–254](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/exclusionList.js#L243-L254)

### client/src/constants/exclusionMatching/index.js

- Whole-word/whole-phrase substring check — \`\\b\` either side, so "Potato" matches inside "Sweet Potato Mash" but "Egg" does NOT match inside "Eggplant" (no word boundary right after "Egg" there) and "Pea" does not match inside "Peanut" for the same reason. [L9–12](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/exclusionMatching/index.js#L9-L12)
- Normalize simple plurals without broad substring matching (Egg must never match Eggplant, and Pea must never match Peanut). [L18–19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/exclusionMatching/index.js#L18-L19)
- True if \`term\` (a meal ingredient name) should be treated as excluded by \`exclusionPhrase\` (one of the customer's canonical exclusion phrases). Owner (2026-10-13): a real conflict was sometimes missed when the ingredient name was more specific than the customer's plain exclusion phrase — e.g. exclusion "Potato" against a carb named "Sweet Potato Mash" used to require an exact string match and silently passed. Matches now on: an exact match, \`term\` belonging to an umbrella group (EXCLUSION\_GROUPS, e.g. "All Nuts"), or either string containing the other as a whole word/phrase (so "Potato" &lt;-&gt; "Sweet Potato Mash" matches both ways, while "Egg" / "Eggplant" and "Pea" / "Peanut" correctly do not). [L31–42](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/exclusionMatching/index.js#L31-L42)
- Owner: Raw Onion excludes only explicitly raw onion, not generic/cooked onion. Keep this dietary rule separate from the more conservative allergy matcher. [L47–48](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/exclusionMatching/index.js#L47-L48)
- A dietary preference should not warn on the explicit ingredient label "Gluten Free Flour" solely because the word "Gluten" occurs in it. [L50–51](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/exclusionMatching/index.js#L50-L51)
- Known catalogue ingredients can have their own interpretation. A generic "free" claim must never override a separate declared allergen. [L57–58](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/constants/exclusionMatching/index.js#L57-L58)

### client/src/contexts/SocketContext.js

- Only opens a connection for a logged-in staff user (SocketProvider wraps the whole app, including public pages like /menu-select/:token and /join/:token, which have no reason to hold a live socket open). \[example omitted\] to state.auth.token rather than reading localStorage once on mount, so a socket opens right after login (no page refresh needed) and closes right on logout — previously the one-time read meant a user who logged in without reloading kept an unauthenticated socket open for the rest of their session. [L15–22](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/contexts/SocketContext.js#L15-L22)

### client/src/index.css

- Stop mobile browsers (iOS Safari especially) from auto-zooming the page when a form control is focused. That zoom fires whenever the focused field's font-size is &lt; 16px, which our search inputs / filter selects hit via \[example omitted\] text-sm / text-xs. Forcing 16px on the mobile view (matches the &lt;1024px "mobile" breakpoint used by ResponsiveDispatcher) removes the zoom without disabling pinch-to-zoom. [L78–83](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/index.css#L78-L83)
- Matter Analytics dashboard: Inter + Material \[example omitted\], scoped to this page only [L135](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/index.css#L135)
- Customer Management (website subscriptions): Lora serif headings, Matter Brand \[example omitted\] colors, scoped to this page only [L164–165](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/index.css#L164-L165)
- Weekly Menu management page: this design's real fonts are \[example omitted\] (headings) + \[example omitted\] (body), per its imported "organic" design-system styles.css — not the Lora/Inter used by the other matter-brand pages. Layered on top of .customer-mgmt (same element) purely for the shared color tokens; this block wins on font-family since it's declared after. [L199–203](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/index.css#L199-L203)
- The app shell (Layout.js) uses a fixed h-screen + overflow-y-auto scroll region for the main content, so printing would otherwise only capture whatever portion happened to be scrolled into view. Release those height/ overflow constraints for print so the full page content flows and paginates normally instead of being clipped to the on-screen viewport. [L213–217](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/index.css#L213-L217)

### client/src/index.js

- Public links need no staff activity queue or browser-storage initialization. [L7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/index.js#L7)

### client/src/pages/BatchAutoAssign.js

- Changed from 'pending' to 'assigned' to show all active deliveries [L18](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/BatchAutoAssign.js#L18)

### client/src/pages/Complaints.js

- Empty = "All Dates" (every complaint, not just today's) — the default, since that's the view people actually land on this page looking for. [L16–17](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Complaints.js#L16-L17)
- Clear selections when filters change (not when "Load More" appends to the list) [L191](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Complaints.js#L191)
- Use selected complaints if any are selected, otherwise use all [L399](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Complaints.js#L399)

### client/src/pages/Events.js

- hide day list before showing detail so detail sits on top [L184](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Events.js#L184)

### client/src/pages/Renewal.js

- Include customers whose cycle has ended (not renewed) OR those with ≤6 days left [L92](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Renewal.js#L92)
- For not-renewed customers with no lastDeliveryDate, fetch their delivery history individually [L120](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Renewal.js#L120)

### client/src/pages/Reports.js

- Derive from deliveries as fallback (area, assignedTo.area, zone) [L128](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Reports.js#L128)
- treat assigned as pending-equivalent [L203](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Reports.js#L203)
- monthlyRange holds "YYYY-MM-\[example omitted\]" keys — the report API reads them as Dubai business dates (whole end day included). [L237–238](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Reports.js#L237-L238)
- Group deliveries by customerId — skip cancelled deliveries [L252](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Reports.js#L252)
- Meals/day and snacks/day live on the Customer record, not on Delivery (the /reports endpoint this page's data comes from never populates customer) — fetched once here, same endpoint/pattern already used by generateMonthlySalesReport above, and looked up per row by customerId. [L481–484](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Reports.js#L481-L484)
- One worksheet per Dubai business day — keyed with the same offset as formatTime (not the browser's own timezone), so a 03:00 delivery lands on its real day and matches the server's report grouping. [L664–666](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Reports.js#L664-L666)
- Sheet names can't exceed 31 chars or contain : \\ / ? \* \[ \] — "YYYY-MM-\[example omitted\]" is safe [L721](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Reports.js#L721)
- Show page even if loading, just show loading indicator This prevents the page from being stuck on loading screen [L747–748](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Reports.js#L747-L748)

### client/src/pages/Traceability.js

- Keep opaque record references in the retained event and Details, while the first sentence describes the person's change in ordinary language. [L32–33](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Traceability.js#L32-L33)

### client/src/pages/YellowblockApp.js

- Matches a header to one of several accepted spellings, same approach as the Menu Management bulk-upload parser — tolerant of column reordering and reasonable naming variations. [L824–826](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/YellowblockApp.js#L824-L826)
- TOTAL \[example omitted\] is read from the file only to ignore it — the server always recomputes it from Unit Price x Total Count Available, so it never drifts from the two numbers it's derived from. [L865–867](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/YellowblockApp.js#L865-L867)
- Distinct materials among the currently-loaded assets, for the Material filter dropdown — free-text field on the asset itself, so options are derived rather than a fixed list. [L918–920](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/YellowblockApp.js#L918-L920)

### client/src/store/slices/reportSlice.js

- The report API treats "YYYY-MM-\[example omitted\]" as a Dubai business date and owns the timezone math (server/utils/businessDate.js). Sending the picked calendar date — not browser-local midnight as an ISO instant — keeps reports correct even when the browser isn't on Dubai time. [L4–7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/store/slices/reportSlice.js#L4-L7)

### client/src/store/slices/yellowblockSlice.js

- bulk-import assets from Excel — component re-fetches the list afterward, so this reducer only tracks the saving flag/error. [L376–377](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/store/slices/yellowblockSlice.js#L376-L377)

### client/src/styles/matterChrome.css

- AT \[example omitted\] in the navy sidebar and header, as in the design. [L7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/styles/matterChrome.css#L7)
- Navy header user chip, matching the Matter operations design. Scoped so the shared UserAvatar looks unchanged everywhere else (driver lists, profile pages, ...). [L14–15](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/styles/matterChrome.css#L14-L15)
- Sidebar scrollbar: navy track with a white thumb, so it blends into the navy frame. [L21](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/styles/matterChrome.css#L21)

### client/src/styles/matterDashboard.css

- Dashboard "Delivery overview" skin: navy / cream / lime with AT \[example omitted\] (font faces live in matterChrome.css). Everything is scoped to .matter-analytics so no other page changes. Palette and layout follow the approved Matter delivery workspace design. Early = blue, on time = green, late = red, missing timing = hatched gray. [L1–4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/styles/matterDashboard.css#L1-L4)
- \[example omitted\] center + its forms keep their \[example omitted\] markup, recolored to the palette. [L222](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/styles/matterDashboard.css#L222)

### client/src/utils/activityCapture.js

- Browser observations describe edits and submission attempts. The server alone identifies the signed-in person and determines whether a business action saved. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.js#L1-L2)
- Explicit control labels are already human-readable. Keep their record IDs, dates and punctuation intact rather than treating them as source-code keys. [L35–36](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.js#L35-L36)
- Older screens place a visible label beside an input without for/id. Use it only when a small enclosing group contains this single control. [L50–51](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.js#L50-L51)
- Callers supply readable values, never whole records. Unknown structures fail closed rather than serializing credentials or private domain objects. [L107–108](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.js#L107-L108)
- Public links can carry credentials in their path and have no verified actor. [L151](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.js#L151)
- A missing cached account disables durable replay, not live capture. [L160](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.js#L160)
- Colour alone is not evidence: required asterisks, empty placeholders and red action buttons must not become a rejected submission. [L180–181](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.js#L180-L181)
- A separate store leaves the driver's delivery/photo queue untouched. Only sanitized observations and a local account partition are stored, never auth. [L198–199](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.js#L198-L199)
- Display names are not unique. Keep the actual record reference in observed entity choices, while bounding the readable name so repeated-row context fits. [L239–240](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.js#L239-L240)
- Custom widgets call this at the user-change boundary, including when the value never reaches Save. Initial rendering and remote loads do not call it. Actor identity is deliberately absent; capture authentication supplies it. [L246–248](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.js#L246-L248)
- Stored records deliberately omit auth, names and browser actor claims. [L320](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.js#L320)
- React finishes its discrete submit/click update before this next task. Read only this form's visible validation state, without retaining the application's error text or any rejected values. [L407–409](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.js#L407-L409)
- This header is a correlation label only. It never identifies or authorizes a person. Keep it on a retried operation, but leave polling and capture alone. [L622–623](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.js#L622-L623)

### client/src/utils/activityCapture.test.js

- Implements only native asynchronous storage boundaries; events still flow through the real capture listeners, serializer, queue, reload and replay. [L200–201](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/activityCapture.test.js#L200-L201)

### client/src/utils/api.js

- Only force logout for actual app-auth failures. Do not logout on third-party/API 401s (e.g., \[example omitted\] token issues). [L64–65](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/api.js#L64-L65)

### client/src/utils/businessTime.js

- scheduledTime (and similar delivery timestamps) are stored as UTC instants representing a fixed business timezone (Dubai, UTC+4 by default), not the viewer's own device timezone. Rendering them with raw \`Date.getHours()\` / \`.toLocaleString()\` only looks correct when the viewer's OS timezone happens to be set to Dubai — anywhere else, times drift by the difference between the two zones. These helpers always read/write the fixed business offset instead, matching the server's normalizeScheduledTimeInput. [L1–7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/businessTime.js#L1-L7)
- Business-timezone Y/M/D/H/M for a stored UTC instant. [L13](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/businessTime.js#L13)
- "YYYY-MM-\[example omitted\]" in business time — for &lt;input type="date"&gt; values. [L28](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/businessTime.js#L28)
- "\[example omitted\]:mm" (24h) in business time — for &lt;input type="time"&gt; values. [L35](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/businessTime.js#L35)
- "\[example omitted\]:mm" (24h) in business time, for display. [L42](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/businessTime.js#L42)
- "MM/\[example omitted\]/YYYY \[example omitted\]:mm" in business time, for display. [L49](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/businessTime.js#L49)
- 12h clock ("h:mm AM/PM") from a count of seconds since business-day midnight — the convention the route-ETA/soft-deadline calculations use. \[example omitted\] properly for a negative or &gt;86400 input (an implied "yesterday" or "tomorrow" anchor), unlike a bare \`%\`, which stays negative in JS for a negative left-hand side. [L56–60](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/businessTime.js#L56-L60)
- Round to the nearest whole minute FIRST, then wrap — rounding hours/minutes separately from raw seconds can carry a fractional minute up to a literal "60" (e.g. 3599.6s -&gt; 59.99 -&gt; rounds to 60 minutes past the hour). [L63–65](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/businessTime.js#L63-L65)
- Business-local "YYYY-MM-\[example omitted\]" + "\[example omitted\]:mm" -&gt; the equivalent UTC Date instant. [L75](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/businessTime.js#L75)

### client/src/utils/cameraHandsetFix.js

- Start a one-shot reading at the shutter. A denied or slow location request must still allow the original delivery proof to be submitted. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/cameraHandsetFix.js#L1-L2)

### client/src/utils/fileUpload.js

- Exponential backoff: wait longer between each retry [L56](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/fileUpload.js#L56)
- Upload with retry logic [L83](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/fileUpload.js#L83)
- Retry up to 3 times with exponential backoff [L102](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/fileUpload.js#L102)
- Retry with exponential backoff [L155](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/fileUpload.js#L155)

### client/src/utils/gpsParsing.js

- \[example omitted\] { lat, lng } from a Google/Apple Maps link, a raw "lat,lng" string, or any text containing coordinates. Returns null if nothing parseable is found. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/gpsParsing.js#L1-L2)

### client/src/utils/requestReference.js

- Read only a server-generated opaque reference. No URL, body, session or identity is sent to a telemetry service or persisted in browser storage. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/requestReference.js#L1-L2)

### client/src/utils/selectionComponentDetails.js

- Kept sides are audit details, never replacement lists used by the kitchen. [L3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/selectionComponentDetails.js#L3)
- Older records kept scoped side matches in the original conflict arrays. [L7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/selectionComponentDetails.js#L7)

### client/src/utils/selectionDeadlines.js

- Mirror of the company-wide policy in server/config/selectionDeadlines.js. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/selectionDeadlines.js#L1)
- Both the partner calendar and customer Menu Selection use Dubai wall time, even when the customer is travelling or the browser uses another timezone. [L14–15](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/selectionDeadlines.js#L14-L15)

### client/src/utils/textFormat.js

- Sentence-cases display text: only the first letter of the first word is capitalized, everything else is lowercased — independent of how the text was actually typed/stored (e.g. a menu title typed in all caps). [L1–3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/textFormat.js#L1-L3)
- Display-only title case. Keep stored exclusion phrases unchanged so formatting never rewrites imported dietary data or changes matching/removal semantics. [L10–11](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/textFormat.js#L10-L11)

### client/tailwind.config.js

- Matter Brand \[example omitted\] (2025-04-07) — used by the Customer Management / Subscription &amp; \[example omitted\] / Customer Analytics pages. [L43–44](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/tailwind.config.js#L43-L44)
- \[example omitted\] 2727 C — primary: buttons, logo, headings [L46](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/tailwind.config.js#L46)
- \[example omitted\] 916 C — primary: positive/active accents [L47](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/tailwind.config.js#L47)
- \[example omitted\] 282 C — primary: dark text on light bg [L48](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/tailwind.config.js#L48)
- primary: darkest [L49](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/tailwind.config.js#L49)
- secondary: dark neutral [L50](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/tailwind.config.js#L50)
- secondary: warm neutral bg tint [L52](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/tailwind.config.js#L52)
- tertiary accent — use sparingly, danger/urgent [L55](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/tailwind.config.js#L55)
- Weekly Menu (menu-selection page) tonal ramps — ported verbatim from the Design canvas file's :root tokens (Sky Blue / Green / Navy re-expressed as full 100-900 ramps), not re-derived. [L57–59](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/tailwind.config.js#L57-L59)

### server/config/areas-backup.js

- \[example omitted\] list of areas/zones for automatic mapping The system will search for these keywords in delivery addresses and automatically set the zone field accordingly [L1–3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/areas-backup.js#L1-L3)
- Export at the end to ensure array is fully parsed [L2888](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/areas-backup.js#L2888)

### server/config/areas-simple.js

- Export at the end to ensure array is fully parsed [L49](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/areas-simple.js#L49)

### server/config/areas.js

- \[example omitted\]'t auto-correct if: 1. Address contains "Abu \[example omitted\]" 2. Company is "\[example omitted\]" [L2937–2939](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/areas.js#L2937-L2939)
- Export at the end to ensure array is fully parsed [L2969](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/areas.js#L2969)

### server/config/cache.js

- Redis Cache Configuration &amp; Utilities \[example omitted\] centralized Redis connection management and cache utilities. Used for caching frequently-accessed data like menus and customer profiles. Initialize: await initRedis() Cache data: await cacheSet('key', data, 3600) // 1 hour TTL Get data: await cacheGet('key') Invalidate: await cacheDelete('key') [L1–11](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/cache.js#L1-L11)
- If not JSON, return as string [L98](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/cache.js#L98)

### server/config/selectionDeadlines.js

- Fixed, non-configurable selection-deadline policy for weekly menus. Each delivery day's meal selection locks a fixed number of calendar days before the delivery date, at a fixed time — this is a company-wide rule, not something set per menu. Every weekly menu gets exactly this table on create (see routes/menus.js POST /), and it's re-applied on every update too, so it can never drift or be hand-edited into something inconsistent. Monday  -&gt; locks the preceding Friday  at 15:00 (3 days before) Tuesday  -&gt; locks the preceding Sunday  at 00:00 (2 days before) Wednesday -&gt; locks the preceding Monday  at 00:00 (2 days before) Thursday -&gt; locks the preceding Tuesday  at 00:00 (2 days before) Friday  -&gt; locks the preceding Wednesday at 00:00 (2 days before) Saturday -&gt; locks the preceding Wednesday at 00:00 (3 days before) Sunday  -&gt; locks the preceding Wednesday at 00:00 (4 days before) \`daysBefore\` + \`deadlineTime\` follow WeeklyMenu.selectionDeadlines' shape (see models/WeeklyMenu.js): the deadline instant is (delivery date - daysBefore calendar days) at deadlineTime, local time. [L1–19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/selectionDeadlines.js#L1-L19)

### server/config/spaces.js

- Lazy initialization - these will be populated after env vars are loaded [L6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/spaces.js#L6)
- Function to initialize \[example omitted\] config (call this after dotenv.config()) [L10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/spaces.js#L10)
- Configure DigitalOcean \[example omitted\] (S3-compatible) [L38](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/spaces.js#L38)
- Fallback to memory storage if not initialized [L91](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/spaces.js#L91)

### server/config/zoneRules.js

- Automatic zone overrides, applied to every Delivery on create/edit (see the Delivery model's hooks). Owner, 2026-10-12: - a delivery whose emirate (addressDetails.city) is Abu \[example omitted\] gets zone "Abu \[example omitted\]", whatever sub-area the address matched; and - a delivery whose zone is "Dubai South" gets zone "Abu \[example omitted\]". Add further rules here, not at individual call sites. [L1–6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/zoneRules.js#L1-L6)
- Matter's emirate sometimes carries a sub-area suffix ("Abu \[example omitted\] Reem Island") and inconsistent casing ("Abu dhabi", "ABU \[example omitted\]"). [L10–11](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/zoneRules.js#L10-L11)
- Returns the zone this delivery should have: ABU\_DHABI\_ZONE when a rule matches, otherwise the zone unchanged. [L16–17](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/config/zoneRules.js#L16-L17)

### server/createIndexes.js

- Database Index Creation Script This script creates necessary indexes on MongoDB collections for performance optimization. Run this once after deployment: node server/createIndexes.js Indexes created: - WeeklyMenu: startDate, title, createdAt - Customer: email, phone - Bag: flaggedAt, isFlagged, createdAt - Delivery: date, status [L2–13](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/createIndexes.js#L2-L13)

### server/db/schema.sql

- PostgreSQL target schema (draft) — customers, deliveries, menus/kitchen. users, partners, bags and handoffs are minimal \[example omitted\] included only so the foreign keys resolve; expand them in the next pass. Not applied anywhere. Decisions driven by scripts/auditMongoForSqlMigration.js: \* deliveries.customer\_id is nullable (3,100 legacy deliveries reference customer codes that don't exist); code + name are kept as snapshots. \* menu\_selection\_meals.menu\_item\_id is nullable / ON DELETE SET NULL (419 deleted menu items are still referenced); meal\_name is authoritative. \* menu\_selections.customer\_id is NOT NULL — 234 unlinked records must be relinked or removed BEFORE loading. \* amount\_paid / discount become numeric (source has "1,552.00", "10.00%"). \* menu\_items.carbs (a dish name, not a number) becomes carb\_name. \* handoffs are linked only via deliveries.handoff\_id (no id array). [L1–14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L1-L14)
- cached geocode (was Customer.gpsLocation) [L113](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L113)
- Was a comma-separated mealExclusion string plus allergies\[\] / dietaryRestrictions\[\]. [L134](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L134)
- source field \`carbs\` (a dish name, not a number) [L311](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L311)
- default breakfast preset (was WeeklyMenu.breakfastPreset) [L363](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L363)
- selection\_count is intentionally NOT stored: count menu\_selections instead. [L378](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L378)
- Was meals\[\].{date, mealType, items\[\]} [L386](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L386)
- Replaces snackOptionsByDate / mainMealOptionsByDate / breakfastOptionsByDate / matterCoreMealOptionsByDate. \`position\` preserves the kitchen's entry order (Matter Core assignment is positional; main meals cycle in order). [L396–398](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L396-L398)
- Per-menu breakfast preset table (was breakfastPresetsByName Map). [L415](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L415)
- Global kitchen presets (was singleton docs with key='global'). [L428](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L428)
- snapshot at submission [L452](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L452)
- subscription submitted against [L457](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L457)
- cached macro results (source: macros.total / presets) [L459](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L459)
- derived cache (macros.perMeal) [L470](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L470)
- replaces the Mongo partial index [L473](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/db/schema.sql#L473)

### server/finalVerification.js

- May not have orders [L9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/finalVerification.js#L9)

### server/jobs/refundEscalations.js

- Slack has no assumed dedupe guarantee. A crash/timeout after attempting a send requires review. [L26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/jobs/refundEscalations.js#L26)

### server/middleware/errorHandler.js

- Mongoose validation error [L19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/middleware/errorHandler.js#L19)

### server/middleware/matterRevenueInput.js

- Delivery forms can submit a whole record. Ignore the server-owned financial capture so ordinary edits can neither forge nor erase historical pricing. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/middleware/matterRevenueInput.js#L1-L2)

### server/middleware/slowQueryLogger.js

- Slow Query Logging Middleware \[example omitted\] MongoDB queries and logs those exceeding a threshold duration. \[example omitted\] identify performance bottlenecks in the database layer. Initialize: setupSlowQuerylogging() Configuration: - SLOW\_QUERY\_THRESHOLD\_MS: milliseconds threshold (default: 100ms) - LOG\_SLOW\_QUERIES: Enable/disable logging (default: true in development) [L1–12](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/middleware/slowQueryLogger.js#L1-L12)
- Setup slow query logging using low-level MongoDB command monitoring This is more reliable than the Mongoose approach [L66–69](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/middleware/slowQueryLogger.js#L66-L69)

### server/models/Event.js

- Whose driver handles a Yellow Block event: their own ('yellow\_block', the default and the only behaviour before this field existed) or a Matter driver ('matter'). Only meaningful when companyName is 'Yellow Block'. [L150–152](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Event.js#L150-L152)

### server/models/FleetAssignmentReceipt.js

- Kept only in Sidi's receipt for audit and legacy projection validation. [L8](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/FleetAssignmentReceipt.js#L8)

### server/models/FuelLog.js

- A single petrol/fuel purchase logged against a vehicle. Kept in its own collection (rather than an array on Vehicle) so history is unbounded and easy to query/aggregate for spend reports. [L3–7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/FuelLog.js#L3-L7)

### server/models/Invoice.js

- \[example omitted\] total (matter only) [L10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Invoice.js#L10)
- revenue - cost (matter only) [L11](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Invoice.js#L11)

### server/models/InvoiceLine.js

- snapshot \[example omitted\] (matter only) [L9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/InvoiceLine.js#L9)

### server/models/ItemCost.js

- Matter internal \[example omitted\] per item — never exposed to partners. [L3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/ItemCost.js#L3)

### server/models/ServiceRequest.js

- Existing Mongo indexes are not changed by this declaration. See the prepared migration note before enabling split writes in any legacy Mongo deployment. [L20–21](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/ServiceRequest.js#L20-L21)

### server/models/ServiceSourceContact.js

- Dated, manually reviewed source evidence; never inferred from names or phone suffixes. [L3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/ServiceSourceContact.js#L3)

### server/models/SpacePrice.js

- Per-space sell price for a menu item. Each write creates a new record; the current price is the most recent effectiveFrom ≤ now. [L3–4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/SpacePrice.js#L3-L4)

### server/models/TrackerGeofenceEvent.js

- Permanent evidence, independent of Truckoom's remote fence lifecycle. [L3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/TrackerGeofenceEvent.js#L3)

### server/models/TrackerSyncLease.js

- Mongo lease keeps all PM2 workers from creating the same remote geofences. [L3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/TrackerSyncLease.js#L3)

### server/models/User.js

- Which Truckoom-tracked vehicle (their vehicle\_no, e.g. "71591") this driver's real GPS comes from. Dispatch maintains the managed fleet's link from confirmed custody; other driver links remain manually set. Null for drivers with no tracked vehicle. [L41–44](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/User.js#L41-L44)
- \[example omitted\] stops per optimized route for this driver. Optional — when unset, route optimization falls back to the vehicle-type default (see VEHICLE\_STOP\_CAPACITY in services/routeOptimizationService.js). [L53–55](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/User.js#L53-L55)
- false = permissions have never been explicitly set for this user, so page visibility falls back to the role defaults. true = an admin configured them in the permissions modal, so the stored object is authoritative (an explicit \`false\` genuinely hides that page). [L113–116](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/User.js#L113-L116)
- avgLateTime / accuracyRate: pre-existing field names the UI reads (Drivers.js, DriverDetail.js) — now hold the current month's Average Delay (late deliveries only) and On-Time Delivery Rate, computed by services/driverKpiService.js. [L131–134](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/User.js#L131-L134)
- Only re-seed permissions from role defaults when the role changed AND the caller didn't also send an explicit permissions object in the same save. (Previously a role change always wiped custom permissions the admin had just set in the modal, because the modal sends role + permissions together.) [L174–177](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/User.js#L174-L177)
- Role changed on its own — go back to "follows role defaults" mode. [L181](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/User.js#L181)
- Canonical list of page-permission keys. MUST stay in sync with client/src/constants/permissions.js. The trailing group are legacy/non-page keys kept so existing documents and any old checks don't break. [L187–189](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/User.js#L187-L189)
- Which keys default to ON for each role. A role missing here gets nothing. [L200](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/User.js#L200)
- The permission set the app should actually enforce for a user: - super\_admin always gets everything - unconfigured users fall back entirely to role defaults - configured users: their stored value wins for every key it has (true OR false); role defaults only fill keys added after they were configured. [L232–236](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/User.js#L232-L236)

### server/models/zoneRules.test.js

- Automatic zone rules: emirate Abu \[example omitted\], or zone "Dubai South" -&gt; zone "Abu \[example omitted\]". [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/zoneRules.test.js#L1)
- must START with Abu \[example omitted\] [L26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/zoneRules.test.js#L26)
- built, never executed [L57](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/zoneRules.test.js#L57)

### server/observability/activityAccess.js

- Membership comes only from the private release configuration. Roles, email, browser flags and editable permission fields never grant history access. [L20–21](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityAccess.js#L20-L21)

### server/observability/activityDatabase.js

- The writer fences the update on the prior poll clock. Compare the original evidence before it is redacted for display, and retain every baseline write. [L8–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityDatabase.js#L8-L9)
- Undefined object fields are omitted by the tracker write. A removed stored field, including an old error or GPS observation, is a real change. [L19–20](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityDatabase.js#L19-L20)
- A transaction's writes are confirmed only after commit. Aborted writes receive a separate plain-language outcome and never appear as saved changes. [L152–153](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityDatabase.js#L152-L153)
- Preserve the application write; mark the unavailable previous image below. [L230](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityDatabase.js#L230)
- Previous values remain explicitly unavailable. [L285](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityDatabase.js#L285)
- Keep failed attempts visible without serializing the provider/DB error (which may contain credentials). Never replace the original failure. [L383–384](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityDatabase.js#L383-L384)

### server/observability/activityIssues.js

- Closed phrases explain common failures without copying customer data or raw exception text into the activity feed. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityIssues.js#L1-L2)

### server/observability/activityJournal.js

- Each event is committed to a private disk file before database delivery. Stable event IDs make retries and concurrent process drains idempotent in Mongo. [L17–18](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityJournal.js#L17-L18)
- Directory sync protects the committed filename when a host loses power. [L93](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityJournal.js#L93)
- A completed tmp file can be recovered after a process crashed before linking. [L175](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityJournal.js#L175)

### server/observability/activityLanguage.js

- Activity language is deliberately a closed vocabulary. Request bodies may select a known operation, but names, notes, IDs and credentials never enter it. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityLanguage.js#L1-L2)
- Specific operation rules are declared after the general record rules. [L73](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityLanguage.js#L73)
- Describe a source-declared route or a local request path. \`actorName\` must come from verified identity. Only \`outcome: 'saved'\` confirms persistence; an HTTP success, including the tracing outcome 'completed', only confirms acceptance. [L1637–1641](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityLanguage.js#L1637-L1641)
- An unknown explicit operation cannot borrow a known free-text action. [L1664](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityLanguage.js#L1664)

### server/observability/activityPolicy.js

- Non-JSON database values remain summarized. [L64](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityPolicy.js#L64)

### server/observability/activityScope.js

- These models already own detailed source observations and retry/lease history. Business activity must not duplicate a continuously sampled GPS evidence feed. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityScope.js#L1-L2)
- The two-minute tracker verdict refresh retains its terminal audit result. Defer only its duplicate full pre-write snapshot; never classify a human or mixed business update as background tracker maintenance. [L10–12](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityScope.js#L10-L12)

### server/observability/activityStore.js

- A visible gap is reported if both durable paths fail. [L95](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/activityStore.js#L95)

### server/observability/installActivity.js

- Evaluate before route modules compile their Mongoose models. [L5](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/installActivity.js#L5)

### server/observability/requestTrace.js

- Public input cannot choose log IDs, route names or sampling decisions. [L7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/requestTrace.js#L7)

### server/observability/telemetry.js

- Do not serialize Error, request, response, payload or arbitrary fields here. A failed telemetry sink must never fail an application operation. [L36–37](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/telemetry.js#L36-L37)
- Application responses remain independent of logging. [L52](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/telemetry.js#L52)
- Call around each execution, never around timer registration. A completed run records the returned outcome; a caught failure inside work must be marked there. [L56–57](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/telemetry.js#L56-L57)
- Explicit call wrapper preserves the provider client's existing defaults, test adapters, request arguments, retries and returned response/error objects. [L84–85](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/observability/telemetry.js#L84-L85)

### server/routes/alerts.js

- Limit the bag id list length to avoid huge messages [L37](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/alerts.js#L37)
- find bags assigned to this customer (match by customerId exact or customerName case-insensitive) [L78](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/alerts.js#L78)

### server/routes/events.js

- Auto-seed defaults into DB on first request [L168](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/events.js#L168)
- Normalize logistics.food to \[\] for events created before the food field was added [L240](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/events.js#L240) [L272](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/events.js#L272)
- Validate required fields (companyName will be inferred from company record if not sent) [L302](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/events.js#L302)
- if request didn't supply a companyName but we found the company document, use the profile names to keep things consistent. [L328–329](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/events.js#L328-L329)
- Track old status before any changes (for \[example omitted\] notification) [L459](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/events.js#L459)
- Best-effort rollback to preserve previous allocation if the new one fails. [L537](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/events.js#L537)
- When event is completed, assets are returned to stock. [L574](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/events.js#L574)
- If a completed event is reopened, check out assets again. [L580](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/events.js#L580)

### server/routes/externalReportingApi.js

- Keep the source revision so a previously published delivery can be removed. [L54](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalReportingApi.js#L54)
- Return bounded coverage for this allocation even after years of bag reuse. Retain malformed or unclocked deliver rows conservatively. The native bag history remains unmodified, including movements omitted from this projection. [L80–82](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalReportingApi.js#L80-L82)
- Keep the existing restricted zone summary and non-delivery responses. [L119](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalReportingApi.js#L119)
- Excluded or missing peers prevent attribution. Leave their private records outside the reporting response. [L127–128](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalReportingApi.js#L127-L128)
- Older same-day bulk edits named only the first affected order. [L140](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalReportingApi.js#L140)
- Disarming transactional capture preserves the old single-document majority read. Supplemental rows could have changed without a version. [L151–152](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalReportingApi.js#L151-L152)
- The watermark and membership are read from the same snapshot. The ordinary delivery writes outside the outbox still change membership or the source row's update clock and status. Mongoose 7 returns the commit receipt, so keep the final attempt's rows here and use them only once the snapshot transaction has committed. [L221–225](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalReportingApi.js#L221-L225)
- Only a fully acknowledged, immutable capture can be read via this endpoint. [L260](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalReportingApi.js#L260)
- Kept on the existing private reporting router; the original GPS reads stay independent. [L284](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalReportingApi.js#L284)

### server/routes/manualCoords.test.js

- Issue #6: a manual pin correction must only touch the requested delivery. Runs the real POST /:id/manual-coords handler with the Mongoose model statics stubbed (no database). [L1–3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/manualCoords.test.js#L1-L3)
- The old completed delivery at LOCATION-\[example omitted\] (same customer, no GPS) can only be reached through a bulk write — there must be none. [L66–67](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/manualCoords.test.js#L66-L67)
- never delivered history / in-progress stops [L132](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/manualCoords.test.js#L132)
- nothing before today [L133](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/manualCoords.test.js#L133)
- no matching same-place job -&gt; no write at all [L145](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/manualCoords.test.js#L145)
- built, never executed [L181](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/manualCoords.test.js#L181)

### server/routes/timeEdit.test.js

- Issue #5: both "change a delivery's time" paths (dispatcher-applied changes in routes/deliveries.js and pending delivery-changes in routes/deliveryChanges.js) must keep the delivery on its business day, and agree with each other. [L1–3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/timeEdit.test.js#L1-L3)

### server/routes/traceability.js

- An injectable auth boundary allows isolated tests without production sessions. [L20](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/traceability.js#L20)

### server/routes/upload.js

- Memory storage for direct SDK uploads (avoids multer-s3 compatibility issues) [L64](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/upload.js#L64)
- Try upload with public \[example omitted\] first; fall back without \[example omitted\] if bucket disallows it [L105](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/upload.js#L105)
- Prefer CDN/\[example omitted\] if configured and the object actually exists [L191](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/upload.js#L191)
- Fallback to local file [L217](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/upload.js#L217)

### server/routes/xero.js

- One-time admin setup: open this URL directly in a browser to authorise the app with \[example omitted\]. [L8](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/xero.js#L8)
- \[example omitted\] redirects the browser back here with a code after consent. [L17](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/xero.js#L17)

### server/routes/yellowblock.js

- Prefer featured image first, then first image in gallery. [L146](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/yellowblock.js#L146)
- POST /api/yellowblock/assets/bulk Bulk-import assets parsed client-side from an uploaded Excel file (see AssetManagementView's "Upload Excel" button). Unlike the single-create route above, this accepts an initial \`totalCountUsed\` per row — the one place manually entering "already used" makes sense, since bulk import is how existing real-world inventory (which may already have some used) gets digitized in the first place. \`totalPrice\` is still always recomputed server-side (unitPrice x totalCountAvailable), never trusted from the file, so it can never drift from the two numbers it's derived from. [L298–306](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/yellowblock.js#L298-L306)

### server/scripts/applyAddressPinMasterToInternal.js

- Applies the external "Matter Address and Pin Master" CSV onto internal Customer records — overwrites Customer.address AND Customer.gpsLocation (lat/lng/source/address/geocodedAt) for every row that matches an internal customer by name, INCLUDING rows where the pin already agreed (per explicit request — the sheet's address text is more complete than what's on file even when the coordinates already matched, e.g. several "agree" rows had an empty internal Customer.address). source is set to 'manual' (not 'google') — this is a vetted external audit's pin, not an automatic Google geocode, and resolveDeliveryCoordinates Cached (services/geocoding.js) treats gpsLocation.address as the cache key: setting it to the same standardized address string here means this pin will be reused, not silently re-geocoded, on the next delivery for this customer. Skips rows with no internal customer match (reported, not writable) and rows with no usable coordinates in the sheet (the ~4 "UNRESOLVED" rows) — those update the address text only, never fabricate a pin. SAFE BY DEFAULT: dry run unless you pass --apply. Usage: node scripts/applyAddressPinMasterToInternal.js "&lt;csv path&gt;"      (dry run) node scripts/applyAddressPinMasterToInternal.js "&lt;csv path&gt;" --apply  (writes) [L1–24](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/applyAddressPinMasterToInternal.js#L1-L24)

### server/scripts/auditMongoForSqlMigration.js

- Read-only pre-migration audit: finds data that a SQL schema (foreign keys, unique constraints, enums/CHECKs, NOT \[example omitted\], numeric columns) would reject but MongoDB tolerated. Uses only find/aggregate/distinct/count — makes \[example omitted\] changes. Severity: BLOCKER a constraint we plan to add would fail on this data as-is WARN   loads fine but is almost certainly a data bug / needs a decision INFO   sizing or context for the migration Usage: node scripts/auditMongoForSqlMigration.js Output: console summary + scripts/output/mongo-sql-audit.json [L1–12](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/auditMongoForSqlMigration.js#L1-L12)
- Every value in coll.field must exist as target.targetField. [L64](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/auditMongoForSqlMigration.js#L64)
- Values that must be unique once the constraint exists (case-insensitive when \`ci\`). [L88](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/auditMongoForSqlMigration.js#L88)
- ---- Customer linkage (customers.customer\_id NOT NULL on selections) ---- [L198](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/auditMongoForSqlMigration.js#L198)

### server/scripts/bulkResolveStaleMatterLinks.js

- Bulk-runs the app's own self-healing Matter link resolution (services/matterNutritionLookup.js getNutritionForCustomerLink) over every customer flagged by auditCustomerMatterLinkage.js as having a stale/dead matterSubscriptionId. This is the exact same logic that already runs opportunistically whenever Kitchen List fetches a customer's nutrition — this script just triggers it proactively for all of them at once instead of waiting for each to be touched individually. Safe by construction: getNutritionForCustomerLink only ever writes matterCustomerId (permanent, never wrong once found) and replaces matterSubscriptionId only when the existing one is empty or is the exact stale id being looked up — never overwrites a different live link, and gracefully no-ops on a unique-index collision. Usage: node scripts/bulkResolveStaleMatterLinks.js [L1–15](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/bulkResolveStaleMatterLinks.js#L1-L15)

### server/scripts/checkAddressReviewDetailed.js

- Read-only, detailed version of the address-review check: for each of the 57 flagged customers, reports side-by-side: - the address text we were SENT (the file's "Supplied address") - the address text in the internal database (Customer.address) - raw GPS values from all three sources: file, internal database, and the driver's actual captured delivery location - whether file-vs-internal matches, and whether file-vs-driver matches (each with the exact distance in km, not just yes/no) Driver evidence search order: \[example omitted\] 19, then 18, then 17 (as before) — but if NONE of those three produces a match against the file's coordinates, this now searches the customer's ENTIRE delivery history (any date, not just those 3) for a delivery whose captured proof.location does match, and reports exactly which date that was. Makes \[example omitted\] changes. Usage: node scripts/checkAddressReviewDetailed.js "&lt;xlsx path&gt;" [L1–18](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/checkAddressReviewDetailed.js#L1-L18)
- Resolve the internal customer — by email first, falling back to name (several rows in this file have a blank or stale email). [L73–74](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/checkAddressReviewDetailed.js#L73-L74)
- Step 1: the 3 recent candidate dates, stop at the first MATCH (not just the first one with any proof at all — a non-matching recent proof shouldn't block checking older history for a real match). [L95–97](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/checkAddressReviewDetailed.js#L95-L97)
- Step 2: \[example omitted\] 19/18/17 didn't match (or had no proof at all) — widen to the customer's ENTIRE delivery history, looking for ANY day whose captured proof location matches the file's coordinates. [L115–117](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/checkAddressReviewDetailed.js#L115-L117)
- Had proof on a recent day, just didn't match, and nothing in full history matches either — report the closest recent one. [L132–133](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/checkAddressReviewDetailed.js#L132-L133)

### server/scripts/checkMissing96VsInternal.js

- The linked implementation records the private input or verification contract for this operation. Its literal example is omitted here. [L1–10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/checkMissing96VsInternal.js#L1-L10)

### server/scripts/compareAddressPinMasterToInternal.js

- Read-only: cross-checks the external "Matter Address and Pin Master" CSV (customer name, standardized address, lat/lng, verification status) against this app's internal Customer.gpsLocation — the cached geocode used by every delivery/route-optimizer run for that customer (see services/geocoding.js resolveDeliveryCoordinatesCached). Matches rows to internal customers by normalized name (the sheet has no internal customerId column). Reports, per matched customer: whether the sheet's lat/lng agrees with the internal gpsLocation (haversine distance, same function used elsewhere in this codebase), and whether the sheet's address text looks like the same place as the internal Customer.address. Makes \[example omitted\] changes. Usage: node scripts/compareAddressPinMasterToInternal.js "&lt;path to csv&gt;" [L1–15](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/compareAddressPinMasterToInternal.js#L1-L15)
- Minimal RFC4180-ish CSV parser — handles quoted fields with embedded commas/newlines, which the sheet's "Standardized address" column has. [L27–28](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/compareAddressPinMasterToInternal.js#L27-L28)
- Header row is "Address ID,Customer,Standardized address,..." — find it rather than assume a fixed line number, since the sheet has a variable number of title/caption rows above it. [L62–64](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/compareAddressPinMasterToInternal.js#L62-L64)

### server/scripts/findEmailMismatches.js

- The linked implementation records the private input or verification contract for this operation. Its literal example is omitted here. [L1–10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/findEmailMismatches.js#L1-L10) [L50–53](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/findEmailMismatches.js#L50-L53)

### server/scripts/fixMismatchesAndCleanReport.js

- The linked implementation records the private input or verification contract for this operation. Its literal example is omitted here. [L1–16](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/fixMismatchesAndCleanReport.js#L1-L16)
- Keep as-is (MATCH, DELIVERY\_HAS\_NO\_GPS, INTERNAL\_HAS\_NO\_GPS, NOT\_CHECKED) [L75](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/fixMismatchesAndCleanReport.js#L75)

### server/scripts/inspectGpsRuntime.mjs

- Owner-run, read-only Linux diagnostic. Never imports the app, runs PM2, or opens a database/provider connection. Output is an allowlist, not an env dump. Run: node server/scripts/inspectGpsRuntime.mjs \[--pid &lt;actual-node-worker-pid&gt;\] [L1–3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/inspectGpsRuntime.mjs#L1-L3)
- Do not run status/diff: repository fsmonitor or clean filters can execute programs even for apparently read-only worktree inspection. [L153–154](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/inspectGpsRuntime.mjs#L153-L154)
- Resolve only dotenv's parser from the verified application's installed dependencies. A detached /tmp copy needs no own node\_modules. Never call dotenv.config(), loadEnv.js, server.js, or any application module. [L167–169](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/inspectGpsRuntime.mjs#L167-L169)
- No parser errors or configuration contents enter output. [L173](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/inspectGpsRuntime.mjs#L173)
- Receipt create/save filters options differently from query/bulk writes. [L187](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/inspectGpsRuntime.mjs#L187)

### server/scripts/inspectGpsRuntime.test.mjs

- An invalid explicit \[example omitted\] performs no process/version/configuration action. [L174](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/inspectGpsRuntime.test.mjs#L174)

### server/scripts/linkFoundMatterCandidates.js

- The linked implementation records the private input or verification contract for this operation. Its literal example is omitted here. [L1–14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/linkFoundMatterCandidates.js#L1-L14)
- Never overwrite an existing link — this script only fills gaps. [L55](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/linkFoundMatterCandidates.js#L55)

### server/scripts/mergeMissing96Report.js

- The linked implementation records the private input or verification contract for this operation. Its literal example is omitted here. [L1–10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/mergeMissing96Report.js#L1-L10)

### server/scripts/qualifyGpsCrashWorker.mjs

- Child of the explicit localhost-only recovery qualification harness. It cannot accept application environment configuration or a remote database address. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/qualifyGpsCrashWorker.mjs#L1-L2)
- Keep this process alive after a real acknowledged prefix. Only the parent kills it; there is deliberately no catch/release/cleanup path. [L19–20](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/qualifyGpsCrashWorker.mjs#L19-L20)

### server/scripts/reporting-source-operator.mjs

- A valid signature on a deliberately invalid event reaches the parser only. The receiver never queues an event from this request. [L132–133](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/reporting-source-operator.mjs#L132-L133)
- Only this diagnostic process. The driver API's capture is still off. [L166](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/reporting-source-operator.mjs#L166)

### server/scripts/supportWorkspaceLocalPreview.js

- A disposable local rehearsal: real support routes, auth and PostgreSQL commands, fictional accounts, and a read-only operational fixture. No production server, env loader, collector, remote database, provider send or operational write starts. [L2–4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/supportWorkspaceLocalPreview.js#L2-L4)
- Historical fixture snapshots keep their own source message, ticket identity and outcome. [L139](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/supportWorkspaceLocalPreview.js#L139)
- Even an accidentally stale absolute-API client build must stay local. [L155](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/supportWorkspaceLocalPreview.js#L155)
- This endpoint exists only in this explicitly isolated loopback process. [L167](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/supportWorkspaceLocalPreview.js#L167)

### server/scripts/supportWorkspacePreviewRecords.js

- Only the existing-login preview and isolated tests import this fixture. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/supportWorkspacePreviewRecords.js#L1)

### server/scripts/verifySidebarSandbox.mjs

- Repeatable integration rehearsal against the explicitly fictional localhost. Appends a new practice case; never deletes or resets previous practice runs. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/verifySidebarSandbox.mjs#L1-L2)

### server/server.js

- \[example omitted\] allowed to call the API with credentials. The SPA is served by this same server, so genuine same-origin requests never need an entry (the browser doesn't CORS-check them) — this list is for real cross-origin callers and Socket.IO. Add more via ALLOWED\_ORIGINS (comma-separated) without a code change. [L63–66](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/server.js#L63-L66)
- No Origin header → same-origin page, curl, or server-to-server: allow. [L82](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/server.js#L82)
- Unknown cross-origin: withhold CORS headers so the browser blocks it, but do NOT throw — erroring here turns every stray request into a 500 and floods the logs. Same-origin requests are unaffected. [L86–88](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/server.js#L86-L88)
- This handler owns its raw JSON body and existing reporting security headers. [L109](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/server.js#L109)
- External/third-party read-only delivery API — authenticated with a static API key (DELIVERY\_API\_KEYS), not the app's own JWT login. See middleware/apiKeyAuth.js and docs/EXTERNAL\_DELIVERY\_API.md. [L296–298](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/server.js#L296-L298)
- Same static API key, for live driver/vehicle GPS instead of delivery records — see docs/EXTERNAL\_DELIVERY\_API.md. [L301–302](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/server.js#L301-L302)
- Serve index.html for all other routes Ensure index shell isn't browser-cached; \[example omitted\] controls other assets [L358–359](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/server.js#L358-L359)
- The structured completion record carries the safe route and request reference. [L385](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/server.js#L385)
- Local UI testing may use shared credentials without running scheduled jobs or joining the production Socket.IO Redis adapter. [L404–405](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/server.js#L404-L405)
- Initialize Redis for caching. \[example omitted\] (unlike the old fire-and-forget call) so the Socket.io Redis adapter below can attach before the server starts accepting connections — initRedis() has its own 5s connectTimeout and try/catch, so this resolves within a bounded time either way, it just delays startup slightly rather than risking a startup crash. [L408–412](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/server.js#L408-L412)
- Socket.io's default adapter only broadcasts within a single process. This server deploys via PM2 in cluster mode (see ecosystem.config.cjs), so without this, an io.emit() from a request handled by one instance never reaches a client connected to the other — e.g. delivery:created/updated would silently miss some dispatchers depending on which instance they landed on. Reuses the same Redis connection/URL config.js already established for caching — not a new Redis instance. [L418–424](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/server.js#L418-L424)
- Warm the \[example omitted\] recipe search cache so the first meal-editor search of the day isn't the one waiting on a ~2500-recipe cold fetch. [L493–494](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/server.js#L493-L494)

### server/services/accountsRefundPortal.js

- Separate purpose/model: an old single-refund capability never grants portal access. [L13](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/accountsRefundPortal.js#L13)

### server/services/aiAssignment.js

- AI-powered delivery assignment service Uses \[example omitted\] or rule-based scoring to assign deliveries to optimal drivers [L6–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L6-L9)
- Fallback to driver's home base or default location [L45](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L45)
- CRITICAL: Check 35 delivery limit [L116](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L116)
- Driver has reached daily limit [L118](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L118)
- PRIORITY 1: Zone/Area Match (MOST IMPORTANT - 50 points) [L121](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L121)
- Zone match is top priority [L123](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L123)
- Heavy penalty for wrong zone [L125](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L125)
- PRIORITY 2: Workload Balance (30 points max) Favor drivers with fewer deliveries [L128–129](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L128-L129)
- PRIORITY 3: Distance within zone (20 points) [L133](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L133)
- Closer is better [L135](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L135)
- Neutral for unknown location [L138](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L138)
- Factor 4: Performance bonus (0 to +15 points) [L141](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L141)
- Factor 5: Company preference (+10 points) [L145](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L145)
- Factor 6: Timing consideration - penalize if driver has conflicting time slots [L151](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L151)
- Fall back to rule-based scoring [L162](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L162)
- Fall back to rule-based scoring if AI not used or failed [L327](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L327)
- Batch auto-assign multiple deliveries \[example omitted\] zone priority, 35 delivery limit per driver, and timing [L362–365](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/aiAssignment.js#L362-L365)

### server/services/apiSecurity.test.js

- Exercise the complete HTTP middleware chain, with no database or external API. [L14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/apiSecurity.test.js#L14)

### server/services/arrivalSourceEvidence.js

- The old physicalScan flag was also set by driver manual entry. Only the new acquisition receipt records how the delivery app actually obtained this tag. [L20–21](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/arrivalSourceEvidence.js#L20-L21)
- Clocks can diverge during offline delivery. Either acquisition, occurrence or server receipt can establish competing use, never a second arrival. [L51–52](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/arrivalSourceEvidence.js#L51-L52)

### server/services/distanceMatrixService.js

- Self-hosted OSRM server (see server/optimizer/OSRM\_SETUP.md for how to stand one up with Docker + a UAE/Dubai map extract) — no billing, no API key, no per-request cost. Falls back to OSRM's own public demo server, which exists for casual testing only: informally rate-limited, no uptime guarantee, explicitly NOT for production use. Set OSRM\_BASE\_URL once a real self-hosted instance is running. [L3–8](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/distanceMatrixService.js#L3-L8)
- Used for any pair OSRM couldn't find a road route between (e.g. across water, or a genuinely disconnected part of the road graph) — a large penalty so the routing solver strongly avoids pairing them, instead of crashing on a missing matrix cell. [L12–15](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/distanceMatrixService.js#L12-L15)
- Build a full driving distance/duration matrix for a list of {lat, lng} points (e.g. \[depot, ...deliveryStops\]) via OSRM's Table Service. Returns { distances: number\[\]\[\] (meters), durations: number\[\]\[\] (seconds) } indexed identically to the input \`points\` array — distances\[i\]\[j\] is the driving distance from points\[i\] to points\[j\]. Unlike Google's Distance Matrix API (capped at 25 origins/25 destinations/ 100 elements per request), OSRM's Table Service returns a full \[example omitted\] matrix in a single request, up to the server's configured --max-table-size (set this generously, e.g. 1000, when starting your own OSRM instance). [L18–29](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/distanceMatrixService.js#L18-L29)
- OSRM coordinates are "lng,lat" (the opposite order from the {lat, lng} shape used everywhere else in this app) and semicolon-separated. [L38–39](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/distanceMatrixService.js#L38-L39)
- Per-leg driving duration/distance along an ORDERED sequence of {lat, lng} points (e.g. \[depot, stop1, stop2, ...\] in visit order) via OSRM's Route Service. Unlike buildDistanceMatrix (an all-pairs table), this follows the given order and returns exactly one leg per consecutive pair — points.length - 1 legs — which is what an ETA-along-a-route calculation needs and a table doesn't directly give you. [L75–82](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/distanceMatrixService.js#L75-L82)

### server/services/fleetAssignmentGuard.js

- Creates the guard without needing a schema change or a production backfill. [L9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/fleetAssignmentGuard.js#L9)
- Write before reading ownership so concurrent transactions use fresh state. [L19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/fleetAssignmentGuard.js#L19)

### server/services/fleetProofReceipt.js

- The legacy multipart endpoint timestamps submissions at the server. An explicitly bound camera clock can carry the submitting device's own time. [L39–40](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/fleetProofReceipt.js#L39-L40)
- The caller supplies the authenticated request actor and the location from this write. Existing proof.location is never an input to the receipt. [L59–60](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/fleetProofReceipt.js#L59-L60)

### server/services/fleetProofReceipt.test.js

- A legacy multipart file can still complete, but its merged reference cannot create an enhanced receipt without an original in the submission. [L127–128](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/fleetProofReceipt.test.js#L127-L128)

### server/services/matterAllergens.js

- Matter subscription detail supplies allergens separately from exclusions: allergens: \[{ id, name }\]. An omitted/malformed list is unknown, not empty. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterAllergens.js#L1-L2)

### server/services/matterPauseResumeService.js

- Menu-link pauses use only resume dates explicitly chosen by the customer. The preview reads availability; it never generates or books resume dates. [L4–5](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterPauseResumeService.js#L4-L5)
- Resolves the customer's CURRENT Matter subscription (customer id wins over a possibly-stale stored subscription id, since the subscription id changes on every renewal but the customer id is permanent) and its delivery calendar plus current pause state. No writes. Returns { subscription, subscriptionId, existingPaused: Set, usedReturn: Set } on success, or { error } when nothing could be resolved. [L31–39](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterPauseResumeService.js#L31-L39)
- Renewals replace subscription IDs. Retry an exact email lookup on not-found only; auth errors and outages must keep their real error. [L52–53](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterPauseResumeService.js#L52-L53)
- Bypass the nutrition cache: it can still hold the previous cycle's ID. [L58](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterPauseResumeService.js#L58)
- Non-fatal — we can still validate/apply chosen dates, just can't dedupe against days Matter already has paused/reserved. [L87–88](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterPauseResumeService.js#L87-L88)
- Validate before saving meals or calling Matter. An unconfirmed skip must never fall through to automatic resume-date selection. [L102–103](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterPauseResumeService.js#L102-L103)
- Read-only orchestration for the pre-submit preview the customer sees in the pause-confirmation calendar. Never calls createSubscriptionPause. [L124–127](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterPauseResumeService.js#L124-L127)
- Applies the customer's CONFIRMED decisions — exactly what they saw and approved in the calendar, never a server recompute (the preview already ran; re-deriving here risks showing one date and booking another). Each decision is { date, action: 'pause'|'decline', resumeDate }. A 'decline' never touches Matter. Per-date failures are caught and returned, never thrown — a rejected pause must never fail the customer's whole submission. Returns an array of { date, pauseStatus: 'success'|'already\_paused'| 'failed'|'declined', resumeDate, subscriptionId, error }. [L164–174](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterPauseResumeService.js#L164-L174)
- Recheck the live schedule at confirmation: a delivery may have been added after the customer opened the calendar. Never write on lookup failure. [L177–178](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterPauseResumeService.js#L177-L178)

### server/services/matterPauseResumeService.test.js

- Run with: npm test (node --test) from server/. Fixture tests for customer-chosen resume dates — no DB, no Matter API. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterPauseResumeService.test.js#L1-L2)

### server/services/matterReadRetry.js

- Only idempotent subscription reads use this policy. Pause/resume \[example omitted\] keep their existing timeout and are never retried here. [L3–4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterReadRetry.js#L3-L4)
- Never ignore a long rate-limit window or wait without a finite bound. [L17](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterReadRetry.js#L17)

### server/services/mobileUpdatePolicy.js

- Only raise the minimum after that build is available on the drivers' Play track. No database or authentication is required to read this public policy. [L4–5](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/mobileUpdatePolicy.js#L4-L5)

### server/services/poiService.js

- Meeting-point candidates (petrol stations / parking) for van↔bike handoffs, from \[example omitted\] via the Overpass API — free, and the same underlying map data as the self-hosted OSRM routing, so no Google billing involved. The public Overpass instance is fair-use rate-limited, so this never queries per candidate. handoffPlanner asks ONCE per plan for a bounding box; results are cached per ~2 km grid cell (\[example omitted\] are effectively static, 30-day TTL) in Redis via config/cache.js — which returns null/false gracefully when Redis is down — with an in-process Map in front so a Redis outage still doesn't re-hit Overpass within the same server run. [L1–10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/poiService.js#L1-L10)
- Bucket the results into the cells they belong to and cache every missing cell — including empty ones, so an area with no \[example omitted\] isn't re-queried on every plan. [L111–113](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/poiService.js#L111-L113)

### server/services/pushNotificationService.js

- Shared low-level sender: pushes one title/body/data payload to every device registered to a driver, drops tokens \[example omitted\] reports as no-longer- registered, and never throws past its own boundary — callers should fire this with \`.catch(...)\`, never \`await\` it in a way that would block the HTTP response, same pattern as \`sendAndLogSlack\`. [L35–41](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/pushNotificationService.js#L35-L41)

### server/services/refundDailyDigests.js

- Respect any same-day acceptance from the superseded per-refund sender. [L46](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/refundDailyDigests.js#L46)
- Recheck the unpaid queue immediately before provider submission. [L57](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/refundDailyDigests.js#L57)

### server/services/refundEscalations.js

- Owner-selected recipient, verified in the connected Slack directory. [L4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/refundEscalations.js#L4)

### server/services/reportingOutbox.integration.test.js

- The existing exclusion applies to peers and to the selected order. [L138](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/reportingOutbox.integration.test.js#L138)

### server/services/reportingOutbox.js

- Another app instance can initialize the same counter after startup. [L58](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/reportingOutbox.js#L58)
- The installed Mongo driver returns the commit response. Callers need the last successful callback's business result after its transaction commits. [L72–73](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/reportingOutbox.js#L72-L73)
- An internal source revision is evidence metadata. Keep the real business updatedAt from the original write and bypass document hooks on this stamp. [L98–99](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/reportingOutbox.js#L98-L99)
- For existing ordered updates with stable membership throughout the batch: ID-only assignments (including repeated IDs) or disjoint guarded updates. [L107–108](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/reportingOutbox.js#L107-L108)
- The change receipt is persisted after the delivery edit. Wake reporting in that receipt's own transaction so an early read cannot miss the amendment. [L152–153](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/reportingOutbox.js#L152-L153)
- A timeout or lost response can replay the same immutable event ID. [L286](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/reportingOutbox.js#L286)
- Each event is acknowledged before the next claim. [L306](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/reportingOutbox.js#L306)

### server/services/slackEventService.js

- Slack notification service for Events Uses the incoming webhook configured in SLACK\_EVENTS\_WEBHOOK\_URL [L1–4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/slackEventService.js#L1-L4)

### server/services/slackNotifier.js

- If disabled or no webhook, skip send but still log intent for audit [L40](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/slackNotifier.js#L40)
- Prefer Slack Web API to enable future edits [L49](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/slackNotifier.js#L49)
- Fallback to webhook [L72](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/slackNotifier.js#L72)
- \[example omitted\]'t crash on log failure [L105](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/slackNotifier.js#L105)

### server/services/supyService.js

- \[example omitted\]'s public API has no server-side "search by name" filter for recipes (only category/state/type/date/location), so we pull every available recipe once and search in memory. \[example omitted\] on a TTL rather than per request since the retailer's recipe list changes rarely. [L6–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/supyService.js#L6-L9)
- Kick off a background refresh this long before the cache would actually go stale, so a real user's search almost never pays for the ~2500-recipe, 5-page fetch (each page fetched concurrently, but a cold fetch is still the slowest single page's round trip + overhead — worth avoiding). [L11–14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/supyService.js#L11-L14)
- Fetches every available recipe. The retailer has ~2500 recipes, so this is several hundred-\[example omitted\] of JSON across multiple pages — fetched concurrently (after learning the total from page 1) rather than one page at a time, since a sequential fetch measured ~20s cold, which is long enough that a mid-flight page-1 result silently looked like "no matches" once the query resolved after the user had already given up. [L70–77](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/supyService.js#L70-L77)
- Populates the cache, coalescing concurrent callers onto one fetch. [L96](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/supyService.js#L96)
- Cold or expired — callers need to wait for real data. [L115](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/supyService.js#L115)
- Getting stale — refresh in the background, serve what we have now. [L120](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/supyService.js#L120)
- Best-effort cache warm-up — call once at server startup so the first real search isn't the one paying for a cold fetch. [L127](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/supyService.js#L127)

### server/services/trackerGpsVisits.js

- Screening limits, not guarantees of GPS accuracy or continuous presence. [L4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/trackerGpsVisits.js#L4)
- An unusable row breaks speed continuity, but cannot establish movement away from a tainted jump destination. Only a usable changed position can. [L60–61](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/trackerGpsVisits.js#L60-L61)
- Exposes observed transitions only. A segment after a gap starts independently; its first outside observation cannot close an entry from an earlier segment. Use evaluateGpsVisit for photo comparisons; GPS transitions are not geofence alerts. [L87–89](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/trackerGpsVisits.js#L87-L89)
- An unplaceable observation cannot be silently ignored to choose a convenient surrounding fix. Its original receipt is retained, but is not a GPS clock. [L117–118](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/trackerGpsVisits.js#L117-L118)
- A directly observed outside position can warrant review. Absence between samples, or before/after the sampled period, cannot establish an outside visit. [L141–142](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/trackerGpsVisits.js#L141-L142)

### server/services/xeroApiService.js

- refresh a minute early to avoid edge-of-expiry failures [L45](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/xeroApiService.js#L45)
- Line items derived from a Matter subscription's pricing fields (base\_price, bag\_price). \[example omitted\]/\[example omitted\] are org-specific in \[example omitted\], so they're configurable via XERO\_SALES\_ACCOUNT\_CODE / XERO\_TAX\_TYPE. [L167–171](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/xeroApiService.js#L167-L171)

### server/tests/supportWorkspace.browser.mjs

- \[example omitted\] compiled client, staff authentication and canonical PostgreSQL commands. All accounts, provider media and operational records come from the disposable fixture. No production environment, collector or external mutation is loaded. [L1–3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/supportWorkspace.browser.mjs#L1-L3)
- The workspace's Inter font is bundled and loaded unchanged. Unrelated app-wide Google-font CSS uses system fallback in this offline rehearsal. [L32–33](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/supportWorkspace.browser.mjs#L32-L33)
- The older grouped anchor has no raw customerId. It must still use the verified exact native contact, retain 0007 and show both subscriptions. [L149–150](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/supportWorkspace.browser.mjs#L149-L150)
- The source-only legacy creation fixture obtains its user\_id on the server. [L165](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/supportWorkspace.browser.mjs#L165)
- Start a cancellation case from its exact message, then use the existing guided action commands through the new ticket page and reload persistence. [L178–179](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/supportWorkspace.browser.mjs#L178-L179)
- A second authenticated staff session sees its own assignment after a real reassignment. The first session cannot grant the denied account any access. [L236–237](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/supportWorkspace.browser.mjs#L236-L237)
- Reopen requires the chosen customer message and persists the next step. [L254](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/supportWorkspace.browser.mjs#L254)
- A fresh verified contact has no tickets or review assignments. The delegated assigner can create its first ticket without a profile read. [L321–322](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/supportWorkspace.browser.mjs#L321-L322)
- The existing app-wide form observer also tries its local capture endpoint. This fixture leaves that unrelated endpoint unmounted; it is not audit persistence evidence and cannot reach an external system. [L384–386](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/supportWorkspace.browser.mjs#L384-L386)

### server/utils/businessDate.js

- Business-day (Asia/Dubai, UTC+4 by default) date math, shared by every route/service that turns a calendar date into UTC query bounds or groups stored instants by day. scheduledTime is stored as a UTC instant, but "Tuesday" means the Dubai calendar day — a 03:00 Tuesday Dubai delivery is 23:00 Monday UTC, so UTC-midnight bounds or toISOString() day keys put it on the wrong day. Nothing here reads the server's own OS timezone. The offset is read on every call (not captured at import time) so it always reflects the loaded env and tests can set it directly. [L1–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.js#L1-L9)
- UTC instant of 00:00 business-local time on dateKey ("YYYY-MM-\[example omitted\]"). [L40](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.js#L40)
- { startOfDay, endOfDayExclusive } for the business day containing dateInput — a "YYYY-MM-\[example omitted\]" key, or any Date/instant. [L53–54](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.js#L53-L54)
- Calendar date a caller meant: a "YYYY-MM-\[example omitted\]" key as-is, otherwise the business day of the instant. \`new Date("2026-10-13")\` is UTC midnight, which is still that Dubai date (04:00), so both forms agree. [L67–69](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.js#L67-L69)
- Inclusive business-day list. weekday is the Dubai calendar weekday (0=Sun..6=Sat), not the UTC weekday of the window start (which is the previous evening). Throws on a missing/invalid date or an inverted range. [L82–84](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.js#L82-L84)
- Turns a caller-supplied range into \[start, endExclusive) UTC bounds. - Date-only "YYYY-MM-\[example omitted\]" values are business dates: start → that day's business-local 00:00, end → the NEXT business day's 00:00 (exclusive), so the whole end day is included and nothing from the day after is. - Full ISO timestamps are exact instants and used as-is (the end becomes exclusive by +1ms, so an inclusive "…23:59:\[example omitted\]" end still works). Returns null if either value is missing/unparseable or end &lt; start. [L104–110](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.js#L104-L110)
- Strict "H:mm" / "\[example omitted\]:mm" (24h) parse. Returns { hours, minutes } or null. Deliberately NOT lenient about junk: "", "9", "25:00", "09:75" and "6:00 AM" all return null so callers can reject them instead of silently storing 00:00. [L127–129](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.js#L127-L129)
- The instant that is \`timeValue\` ("\[example omitted\]:mm", Dubai wall-clock time) on the SAME business day as \`existingInstant\` — "change this delivery's time", keeping its date. The date is worked out in business time FIRST and only then converted to UTC, so a 03:00 Tuesday (Monday 23:00Z) edited to 05:00 stays Tuesday (01:00Z) instead of landing on Monday. Throws on an invalid time. [L139–143](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.js#L139-L143)

### server/utils/businessDate.test.js

- Run under more than one OS timezone to prove server-TZ independence, e.g.: TZ=UTC node --test utils/businessDate.test.js TZ=\[example omitted\]/New\_York node --test utils/businessDate.test.js [L1–3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.test.js#L1-L3)
- Next morning's 03:00 Dubai stop must NOT leak in (the old setHours bug). [L58](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.test.js#L58)
- The window starts Monday evening UTC; the weekday must stay Tuesday. [L98](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.test.js#L98)
- A delivery on Tue \[example omitted\] 13 (Dubai), stored 03:00 local = Mon 23:00Z. [L129](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.test.js#L129)
- \[example omitted\]:00 Dubai = \[example omitted\]:00Z [L145](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.test.js#L145)
- Mar \[example omitted\]:00 Dubai = \[example omitted\] 28 21:00Z [L149](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/businessDate.test.js#L149)

### server/utils/matterName.js

- Owner (2026-10-16): the delivery sheet and the kitchen sheet must show the SAME customer name — the one on the Matter API subscription — not the internal Customer record's name (which can be misspelled, differ from Matter's, or be missing). Matter's names are sometimes typed all-lowercase or ALL CAPS; only those get tidied to Title \[example omitted\], a mixed-case name is kept exactly as Matter has it. client/src/lib/kitchenData.js (getCustomerName) applies the same rule, so the kitchen paper and the delivery sheet always agree. [L1–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/matterName.js#L1-L9)

### temp.txt

- Fix for default markers in react-leaflet [L17](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/temp.txt#L17)
