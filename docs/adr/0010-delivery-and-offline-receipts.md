# Delivery, bag custody and offline receipts

Represent assignment, handover and completion as identifiable operations. Treat a rejected scan as its own outcome. Retain offline writes until the receiving service confirms them, and use stable operation identifiers where a retry could repeat a write.

The same device can go offline between a successful server write and its acknowledgement. Keeping a receipt for the operation allows a later retry to recover the result without inventing an additional delivery or bag handover.

## Decisions by source

The linked lines identify the implementation at the audit revision. Consecutive comments that explain one choice are recorded together. Identifying examples have been omitted where necessary.

### client/src/components/BagTagPrintModal.js

- Get tomorrow's date as default print date [L28](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/BagTagPrintModal.js#L28)
- Ignore and fall back [L45](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/BagTagPrintModal.js#L45)
- Fallback: try any existing logo file already on the server under /uploads/bag-tags [L50](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/BagTagPrintModal.js#L50)
- When mounted as a hidden print engine (isOpen=false), the caller's initialWidth/initialHeight/etc. are the source of truth — don't let a stale localStorage preference silently override them. [L71–73](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/BagTagPrintModal.js#L71-L73)
- A delivery combined with its customer's Sunday delivery (see applyWeekendCombining server-side — \`combinedSunday\` on a Saturday delivery) represents TWO meals handed over in one physical drop-off; the Sunday record itself is deliberately excluded from list results so it doesn't look like a separate stop. Print both bag tags automatically here too, same as StickerDesignerModal: the Saturday tag as-is, plus a Sunday-dated clone. Bag tags show a single admin-picked \`printDate\` on every tag rather than each delivery's own scheduledTime, so the clone carries an explicit \`\_bagTagDate\` override the print markup falls back to instead of \`printDate\`. [L167–176](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/BagTagPrintModal.js#L167-L176)
- A customer with only a Sunday meal (no Saturday order) is carried into Saturday's list by the server (\`sundayOnlyCarriedOver\`) since there's no separate Sunday route — its own scheduledTime is already Sunday's real date, so the bag tag just needs to use that instead of the admin's global printDate. [L181–185](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/BagTagPrintModal.js#L181-L185)
- Lets a parent (e.g. PrintConfigModal) trigger printing synchronously from its own click handler, using this instance's current size, without showing this component's own designer UI (isOpen can stay false). [L292–294](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/BagTagPrintModal.js#L292-L294)
- onload doesn't fire reliably for document.write in every browser, so keep the timeout as a fallback — but guard so print() (and thus the print dialog) only ever fires once, whichever trigger wins. [L308–310](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/BagTagPrintModal.js#L308-L310)
- Remove URLs (Google Maps links etc.) — not useful on a physical sticker [L563](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/BagTagPrintModal.js#L563)

### client/src/components/DeliveryCalendar.js

- Dates throughout are plain "YYYY-MM-\[example omitted\]" strings, built from date parts (never \`new Date(isoString)\` directly) so a user's local timezone can't shift a day forward or backward. [L12–14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/DeliveryCalendar.js#L12-L14)
- Monday-first weekday index (0=Mon..6=Sun) instead of JS's Sunday-first getDay(). [L22](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/DeliveryCalendar.js#L22)

### client/src/components/SimpleQrScanner.jsx

- Rate-limit to prevent duplicate rapid captures [L58](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/SimpleQrScanner.jsx#L58)
- Silently skip errors - they're expected when no QR code is visible [L66](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/SimpleQrScanner.jsx#L66)

### client/src/components/bags/WarehouseBagWorkspace.js

- Owner (2026-10-26): the storekeeper gets the mobile MATTER warehouse design, backed by the same verified movement endpoints as the management workspace. [L9–10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/bags/WarehouseBagWorkspace.js#L9-L10)

### client/src/components/bags/WarehouseScanInput.js

- Owner (2026-10-28): warehouse operators scan labels instead of typing them. A handheld scanner sends its tag followed by Enter; camera scans use the same handler. [L5–6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/bags/WarehouseScanInput.js#L5-L6)

### client/src/components/bags/bagQrLabels.js

- Batch QR label sheet (owner, 2026-10-07) — mirrors the "QR Setting.pdf" reference layout: a 9-column grid of cut-apart cells, each holding one bag's code + QR, filled left-to-right then top-to-bottom. The QR payload is the plain bagId string, same convention as the search bar above (a handheld scanner just types the decoded text in, no URL/JSON wrapper). [L6–10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/bags/bagQrLabels.js#L6-L10)
- Renders one QRCodeCanvas per id into a detached, off-screen container so each canvas's pixel data (toDataURL) can be read for jsPDF's addImage — jsPDF can't embed a live React component, only an image data URL. [L17–19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/bags/bagQrLabels.js#L17-L19)
- Two frames: one to commit the render, one to be sure each canvas has painted. [L38](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/bags/bagQrLabels.js#L38)

### client/src/components/dashboard/LateDeliveriesDashboard.js

- Re-export the drag-and-drop dashboard implementation. This file exists to keep legacy imports working. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/LateDeliveriesDashboard.js#L1-L2)

### client/src/components/dashboard/LateDeliveriesDashboardGrid.js

- Static layout only; no saved layout hydration. [L178](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/LateDeliveriesDashboardGrid.js#L178)
- static container replaces grid; preserves order and spacing [L498](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/LateDeliveriesDashboardGrid.js#L498)

### client/src/components/dashboard/matter-analytics/DeliveryWorkspace.js

- The app's top bar offers a slot for the date navigation (see Layout); without it the controls render inside the page header instead. [L92–93](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/matter-analytics/DeliveryWorkspace.js#L92-L93)
- A new period or filter set starts a clean selection; the table returns to page 1. [L122](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/matter-analytics/DeliveryWorkspace.js#L122)

### client/src/components/dashboard/matter-analytics/DeliveryWorkspace.test.js

- react-router v7 ships an \`exports\` map that CRA's Jest cannot resolve, so it is mocked. [L10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/matter-analytics/DeliveryWorkspace.test.js#L10)
- a thinned label is still a button [L178](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/dashboard/matter-analytics/DeliveryWorkspace.test.js#L178)

### client/src/components/deliveries/MatterImportControl.js

- Unmount the polling effect if the staff role is absent or revoked. [L27](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/deliveries/MatterImportControl.js#L27)
- A new local submission must not wait for the old idle timer. Ignore an earlier status read that could overwrite the accepted queued job. [L77–78](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/deliveries/MatterImportControl.js#L77-L78)

### client/src/components/deliveries/PrintConfigModal.js

- Sticker parameters not exposed in this UI — fixed presets rather than user-editable fields per the agreed defaults: A4 sheet, 2-per-row / 4-per-page, square borders, no color band, no header/footer text. [L28–30](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/deliveries/PrintConfigModal.js#L28-L30)
- Hidden print engines — never show their own UI (isOpen=false); remounted via key whenever the relevant fields change so their seeded config stays current, then triggered synchronously via ref on "Print Design" to avoid popup blockers. [L235–237](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/deliveries/PrintConfigModal.js#L235-L237)

### client/src/components/deliveries/TrackerVisitCard.jsx

- Both endpoints return complete records. A missing optional field in a newer snapshot can mean that a photo or tracker verdict was withdrawn. [L54–55](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/deliveries/TrackerVisitCard.jsx#L54-L55)

### client/src/components/deliveries/deliveryEvidenceFormatting.js

- Legacy multipart completion persists a filename under the uploads mount. [L35](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/deliveries/deliveryEvidenceFormatting.js#L35)

### client/src/components/deliveries/popupHistoryWorker.js

- An older driver worker falls back to Cache Storage for every /api GET. Check the actual controller before requesting permission-dependent history. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/deliveries/popupHistoryWorker.js#L1-L2)

### client/src/components/deliveries/useDeliveryHistory.js

- Reload when an existing list update supplies a new row revision. The open popup also refreshes independently through this read-only route. [L88–89](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/deliveries/useDeliveryHistory.js#L88-L89)

### client/src/components/driver/BagHandoverPanel.js

- Adds receipt confirmation to the existing driver screen; no separate role UI. [L4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/driver/BagHandoverPanel.js#L4)

### client/src/components/drivers/EditDriverModal.js

- Truckoom-tracked vehicles, for the "Truckoom Vehicle" dropdown below — fetched once; if the API isn't reachable/configured the dropdown just shows the driver's already-saved value (if any) plus nothing else, rather than blocking the rest of the form. [L55–58](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/components/drivers/EditDriverModal.js#L55-L58)

### client/src/hooks/useDriverAssignmentRefresh.js

- Refetch the authenticated driver's own feed rather than trusting a broadcast payload, including when work is reassigned away. Offline queues stay intact. [L5–6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/hooks/useDriverAssignmentRefresh.js#L5-L6)

### client/src/pages/AddDelivery.js

- Assume format is \[example omitted\]/MM/YYYY unless month would be invalid [L107](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L107)
- Helper function to apply pending changes after delivery creation Enhanced helper function to apply pending changes after delivery creation [L151–152](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L151-L152)
- Use the apply endpoint instead of direct update [L187](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L187)
- The native browser &lt;input type="datetime-local"&gt; time-of-day picker (the scroll-wheel hour/minute/AM-PM widget) is unreliable on mobile — the committed value can end up several hours off from what was actually scrolled to. Hour-only selects sidestep that entirely, and minutes are always forced to :00 since deliveries are never scheduled to the minute. [L209–213](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L209-L213)
- buildScheduledTimeLocal only returns a value once date AND hour are both set, so picking Hour before Date (or vice versa) produces '' — if this field just re-derived its displayed values from that '' every render, an in-progress pick would immediately snap back to blank. Local state keeps whatever the user picked visible; it's only resynced from the parent \`value\` when that prop changes for a reason other than our own emit (e.g. loading a different delivery, or an external form reset). [L239–245](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L239-L245)
- Applied to any imported row that doesn't specify its own "Location Type" column. [L325](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L325)
- address is optional for collections [L441](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L441)
- Server automatically applies pending changes, no need for client-side application [L455](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L455)
- \[example omitted\]-load customer list into cache so search is instant [L531](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L531)
- \[example omitted\] a structured location string like: "City: \[example omitted\]\\nArea: \[example omitted\] 2\\nStreet: \[example omitted\] street\\nBuilding: House 41\\nFloor: 0\\nApartment: 41" Returns an object with named fields, or null if the format is not detected. [L687–689](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L687-L689)
- Must contain at least "city:" and "area:" to be considered structured [L693](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L693)
- Maps free-text "Location Type" cell values to the two categories the backend accepts. Unrecognized/blank values fall through to the batch-wide default selected above the upload area. [L711–713](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L711-L713)
- Use area as zone for auto-detection [L808](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L808)
- Preserve company as provided in sheet; default to Matter when empty [L832](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L832)
- Blank/unrecognized cell -&gt; '' so the batch-wide default applies at submit time. [L885](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDelivery.js#L885)

### client/src/pages/AddDeliveryChange.js

- Keep dateRange and manualForm in sync [L87](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDeliveryChange.js#L87)
- Sync manualForm when multiple dates are selected: set to earliest date for validation/display [L101](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDeliveryChange.js#L101)
- Hidden required inputs to allow browser validation [L214](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/AddDeliveryChange.js#L214)

### client/src/pages/CollectionRefundComplete.js

- Demo mode has no token, makes no API calls and only changes component state. [L7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/CollectionRefundComplete.js#L7)

### client/src/pages/Collections.test.js

- CRA's Jest 27 resolver predates React Router's package exports. [L7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Collections.test.js#L7)

### client/src/pages/Deliveries-MOBILE-OPTIMIZED.js

- NOTE: This is a mobile-optimized version of Deliveries.js Key changes for mobile optimization: 1. Responsive padding: p-3 md:p-6 2. Responsive fonts: text-xs md:text-sm md:text-base 3. Full-width buttons on mobile: w-full sm:w-auto 4. Touch-friendly buttons: py-2.5 (minimum 44px height) 5. Responsive input sizing: font-size 16px on mobile to prevent zoom 6. Horizontal scroll for tables on mobile with md:overflow-x-visible 7. Hidden elements on mobile: hidden md:flex, hidden sm:inline 8. Responsive grid layouts: flex-col md:flex-row 9. Proper icon sizing: w-4 md:w-5 h-4 md:h-5 [L1–11](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries-MOBILE-OPTIMIZED.js#L1-L11)
- To use this optimized version: 1. Backup current Deliveries.js 2. Replace the content with this file 3. The JSX structure remains the same, only className attributes have changed [L13–16](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries-MOBILE-OPTIMIZED.js#L13-L16)
- MOBILE OPTIMIZATION \[example omitted\]: ✅ Responsive padding and spacing (p-3 md:p-6, gap-2 md:gap-3, gap-3 md:gap-4) ✅ Responsive font sizes (text-xs md:text-sm, text-sm md:text-base, text-xl md:text-2xl) ✅ Full-width buttons on mobile with proper touch targets (h-10 for all buttons = 44px min) ✅ Responsive grid layouts (grid-cols-1 md:grid-cols-2 lg:grid-cols-3) ✅ Active states for touch feedback (active:bg-xxx-800) ✅ Responsive table with horizontal scroll (overflow-x-auto md:overflow-x-visible) ✅ Hidden/shown elements based on screen size (hidden sm:inline, hidden md:flex) ✅ Proper input sizing (text-sm md:text-base for 16px on mobile) ✅ Safe areas for notched devices (already in DriverMobile.js, DispatcherMobile.js) ✅ Icon sizing responsive (w-4 md:w-5, h-4 md:h-5) ✅ Touch-friendly spacing (gap-2 sm:gap-3, py-2.5 md:py-2) [L18–29](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries-MOBILE-OPTIMIZED.js#L18-L29)
- ... (all state declarations remain the same) [L38](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries-MOBILE-OPTIMIZED.js#L38)
- ... (all methods remain exactly the same) Just update the JSX return statement with mobile-optimized classes [L66–67](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries-MOBILE-OPTIMIZED.js#L66-L67)
- NOTE: These mobile optimizations should be applied to ALL classes in Deliveries.js: BUTTON SIZING: - Old: px-4 py-2 → New: px-3 md:px-4 py-2.5 md:py-2 (ensures min 44px height on mobile) - Old: w-5 h-5 → New: w-4 md:w-5 h-4 md:h-5 (responsive icon sizing) INPUT SIZING: - Old: text-sm → New: text-sm md:text-base (16px on mobile prevents zoom) - Old: py-2 → New: py-2.5 (taller touch target) LAYOUT RESPONSIVENESS: - Old: flex items-center gap-3 → New: flex flex-col md:flex-row items-center gap-2 sm:gap-3 md:gap-4 - Old: p-6 → New: p-3 md:p-6 (reduced padding on mobile) - Old: space-y-6 → New: space-y-4 md:space-y-6 - Old: text-2xl → New: text-xl md:text-2xl - Old: text-sm → New: text-xs md:text-sm md:text-base VISIBILITY: - Old: flex → New: flex hidden sm:inline (hide text on mobile, show on small+ screens) - Old: flex → New: hidden md:flex (hide on mobile, show on medium+ screens) RESPONSIVE GRID: - Old: grid-cols-4 → New: grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 - Old: gap-4 → New: gap-2 sm:gap-3 md:gap-4 TABLE ON MOBILE: - Old: &lt;table&gt; → New: &lt;div className="overflow-x-auto md:overflow-x-visible"&gt; - Old: w-full → New: min-w-max md:min-w-0 - Old: px-2 → New: px-1.5 md:px-2 - Old: w-28 → New: w-24 md:w-28 TOUCH FEEDBACK: - Add active:bg-xxx-xxx states for all buttons - Ensure all interactive elements are at least 44x44px MODAL/\[example omitted\]: - Old: max-w-md → Keep same (usually good for mobile) - Old: p-6 → New: p-4 md:p-6 - Old: space-y-3 → New: space-y-2 md:space-y-3 [L107–146](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries-MOBILE-OPTIMIZED.js#L107-L146)

### client/src/pages/Deliveries.js

- Matter's own \`emirate\` field (addressDetails.city, populated by the Matter delivery import) sometimes carries a sub-area suffix ("Abu \[example omitted\]", "Abu \[example omitted\] - Khalifa City") and inconsistent casing ("\[example omitted\]" vs "Dubai") — collapse to the real emirate name so the filter has one clean entry per emirate instead of a dozen near-duplicates. [L37–41](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.js#L37-L41)
- scheduledTime is a business-local (Dubai) instant — render it via the fixed business offset rather than the viewer's own device timezone, which otherwise makes the displayed time drift depending on where the viewer's machine is set. [L56–59](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.js#L56-L59)
- Keep receipts above the loading/error branches that can unmount the control. [L116](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.js#L116)
- Owner (2026-10-10): clicking a delivery opens its details in a modal, in place, instead of navigating to a separate page — closing it must NOT refetch the whole table (no fetchDeliveries() call on close). [L120–122](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.js#L120-L122)
- Fetch every delivery for the selected date (all statuses) — status/type/area/timing/ driver/search are all applied client-side below, so the 5 stat cards always reflect the whole day regardless of which table filters are active. [L126–128](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.js#L126-L128)
- A failed background read is not evidence that stored rows vanished. Keep the sheet, selections and import recovery controls mounted. [L174–175](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.js#L174-L175)
- Loading ownership is separate from response ordering: a newer quiet read may finish while the superseded foreground request is pending. [L185–186](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.js#L185-L186)
- Refresh only rows. A terminal import must not trigger the page-loading branch or another standardization run and remount its own polling control. [L196–197](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.js#L196-L197)
- Owner (2026-10-10): "auto refresh whenever someone completes the delivery, and a popup that goes away after 2s" — later refined to "top of the page, driver name, customer name, delivered." Completion fires over Socket.IO as either 'delivery:statusUpdate' (the driver app's own complete/collect-delivery flow) or 'delivery:updated' (bulk/other update paths) — both are broadcast server-wide, not scoped to a room, so this page gets them regardless of who triggered the completion. [L218–224](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.js#L218-L224)
- The emitted delivery's \`driver\` field is just an id (the server doesn't populate it before emitting), so the driver's name is looked up here against the already-loaded driver list. Kept in a ref so the socket listener below doesn't need to re-subscribe every time allDrivers loads. [L227–230](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.js#L227-L230)
- Only Matter-imported deliveries have addressDetails.city populated today, so this list is empty (and the filter hidden) until at least one such delivery is on the selected date. [L289–291](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.js#L289-L291)
- Owner (2026-10-10): always arrange by the driver's ACTUAL delivery time (earliest to latest) — with or without a driver filter applied — not by scheduled time. Deliveries with no actual time yet (still pending) have nothing to sort by, so they're pushed to the end, ordered among themselves by scheduled time. [L340–344](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.js#L340-L344)
- Excel delivery sheet: the selected rows, or everything currently shown. Times are rendered in Dubai time (same helper as the table), not the device's. [L448–449](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.js#L448-L449)

### client/src/pages/Deliveries.matterImport.test.js

- The ordinary Refresh button deliberately goes through the page spinner, remounting the child. Its terminal notification must still be idempotent. [L45–46](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.matterImport.test.js#L45-L46)
- Older standardization refresh is still pending. [L88](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.matterImport.test.js#L88)
- Import refresh wins before the old response. [L91](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Deliveries.matterImport.test.js#L91)

### client/src/pages/DeliveryChanges.js

- customerId is matched client-side (visibleGroups) since the backend only supports an exact customerId match, not a name/partial search. [L44–45](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DeliveryChanges.js#L44-L45)
- Last resort - stringify but keep it readable [L147](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DeliveryChanges.js#L147)
- Every change a customer has requested — address, zone, timing, whatever — belongs on one card per customer, not one card per request or per date. [L167–168](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DeliveryChanges.js#L167-L168)
- Which single request should "represent" the card face, and what date status drives its badge — an Active request always wins (something is happening right now); otherwise the soonest Upcoming request wins even if other requests on the card have already Completed; only when every request has passed does the card read as Completed. [L189–193](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DeliveryChanges.js#L189-L193)

### client/src/pages/DeliveryDetail.js

- Populate with the fixed business timezone (Dubai), not the viewer's own device timezone — scheduledTime is a business-local time, and showing it in whatever zone the browser happens to be set to is what caused edits to silently save the wrong hour. [L84–87](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DeliveryDetail.js#L84-L87)
- For Collections with no address, fetch from customer's last delivery [L106](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DeliveryDetail.js#L106)
- Format date and time in the fixed business timezone (Dubai) — not the viewer's own device timezone, which can differ from where deliveries actually happen. [L126–128](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DeliveryDetail.js#L126-L128)
- \[example omitted\] header (desktop only — covered by the mobile Header Status card below) [L285](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DeliveryDetail.js#L285)
- Mobile-only single-column layout, matching the mobile Delivery Details design [L309](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DeliveryDetail.js#L309)
- Scheduled time: combine business-local date + time if provided. editForm.date/time are business-timezone (Dubai) values, so convert them back through the same fixed offset rather than treating them as UTC — that mismatch was silently saving the wrong hour on every edit. [L1017–1021](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DeliveryDetail.js#L1017-L1021)

### client/src/pages/DriverDetail.js

- safety cap: 6 \* 500 = 3000 records [L78](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverDetail.js#L78)
- Where the driver's phone last reported being, with its street address (the app sends coordinates only; the server looks the address up). [L126–127](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverDetail.js#L126-L127)

### client/src/pages/DriverMobile.js

- ms - reduced for faster stabilization [L66](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L66)
- ms - reduced for instant capture [L67](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L67)
- \[example omitted\] search to 300ms to reduce unnecessary filter recalculations [L238](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L238)
- Only gesture and scanner handlers use these helpers; GPS, hydration, sync responses and device capability updates retain the ordinary setters. [L258–259](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L258-L259)
- Offline stops remain visible until the server acknowledges completion. [L603](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L603)
- Ensure video plays after metadata is loaded [L707](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L707)
- Handle photo complete step - finalize delivery with or without returned bags [L869](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L869)
- Only reset photo if NOT skipping QR [L906](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L906)
- Let the useEffect handle camera start when currentStep changes to 'photo' [L915](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L915)
- The status endpoint commits typed collection movements; failed bags remain retryable. [L1107](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1107)
- Stabilize scan: require same value multiple times within a short window [L1438](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1438)
- Cooldown to avoid rapid duplicate captures from the same frame burst [L1456](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1456) [L1520](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1520)
- Basic validation similar to normal flow [L1463](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1463)
- Clear the ref after 2 seconds to allow scanning a different bag [L1492](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1492)
- Stabilize scan: require the same value multiple times within a short window [L1499](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1499)
- Validate QR code format - must be at least 3 characters [L1527](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1527)
- Reject values that are purely numeric and very short (likely stray captures) [L1533](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1533)
- Validate that QR contains at least one alphanumeric character and is not just random noise Bag IDs typically start with letters (like BAG, DELIVERY, etc.) [L1538–1539](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1538-L1539)
- Clear the ref after 1 second to allow scanning a different bag [L1567](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1567) [L1589](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1589)
- Auto-clear error after 4 seconds to reduce user frustration [L1624](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1624)
- Validate bag ID format - must be at least 3 characters with at least one letter [L1641](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1641)
- \[example omitted\] reason and photo steps, go directly to completion [L1696](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1696)
- The queued submission owns one original, including for multi-bag deliveries. [L1764](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1764)
- One server request handles all outgoing and collected bag movements. [L1827](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1827)
- Reset everything after a delay to show success message [L1844](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L1844)
- When searching, show results only in the dropdown (sticky search handles it) [L2125](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L2125)
- \[example omitted\]↔bike handoffs sit at the top of the route list. Only shown in the natural route order — with a search, letter filter or alphabetical sort active the order is meaningless, so the card is hidden rather than misplaced. [L2131–2134](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L2131-L2134)
- Bike: due once every trip-1 stop (the ones WITHOUT a handoff link) is done. \[example omitted\]: due once the stop it detours after is done. [L2138–2139](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L2138-L2139)
- Return bags question modal - check BEFORE photo step [L3548](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L3548)
- Estimate travel time (avg speed 40 km/h in city) + 5 min stop time [L4535](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L4535)
- Fixed Return Bag Button - Only show when not in a delivery flow [L5249](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverMobile.js#L5249)

### client/src/pages/DriverReports.js

- The report can open with default filters if browser storage is unavailable. [L27](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverReports.js#L27)
- Renew the cookie without reloading the review and its draft. [L98](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverReports.js#L98)
- A failed or no-longer same-origin frame has no report filters to retain. [L165](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverReports.js#L165)

### client/src/pages/DriverReports.test.js

- Even if the storage event has not arrived yet, the current token is checked. [L47](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/DriverReports.test.js#L47)

### client/src/pages/Drivers.js

- jspdf-autotable v5 no longer auto-patches jsPDF.prototype.autoTable on import inside a bundler (its side-effect patch only fires if it finds a \`window.jsPDF\` global, which doesn't exist in a CRA/webpack build) — call the functional API (autoTable(doc, options)) instead of doc.autoTable(...). [L8–11](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Drivers.js#L8-L11)
- Matches the category options in components/drivers/LogDeductionModal.js. [L31](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Drivers.js#L31)
- A driver is flagged for review when performance is poor, regardless of their available/busy/offline status — mirrors the mockup's amber "warning" card state using real KPI/complaint data instead of an invented status. [L51–53](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Drivers.js#L51-L53)
- "Active" here means the badge shown on the card: enabled AND currently available (not busy/offline) — not just "not disabled". [L114–115](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Drivers.js#L114-L115)
- Active drivers first, everyone else (busy/offline/disabled) after. Array.prototype.sort is stable, so each group keeps its original order. [L133–134](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Drivers.js#L133-L134)
- "Active" here means employed/enabled (isActive !== false) — deliberately NOT the stricter available/busy/offline "Active" badge shown on cards (isActiveDriver above). A driver who's busy or offline right now is still an active employee and still owed a salary slip. [L138–141](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Drivers.js#L138-L141)
- Shared by both the PDF and Excel salary exports so they can never disagree — same current-pay-period deduction filter and net-salary formula the driver's own detail page uses (currentMonthDeductions / netSalary in DriverDetail.js). Returns raw values; each export formats them for its own medium (display strings for the PDF, real numbers for the spreadsheet). [L144–149](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Drivers.js#L144-L149)
- Deductions — traffic fines, equipment/vehicle damage, or other logged deductions for this pay period only. Only rendered when there's actually something to show, per the driver's own logged deductions (LogDeductionModal / profile.deductions) — never invented. [L262–265](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Drivers.js#L262-L265)
- Net salary — base salary minus this period's deductions (0 when there are none), same formula the driver detail page uses. [L291–292](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Drivers.js#L291-L292)
- Performance — informational context only, doesn't affect the amount above. [L303](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Drivers.js#L303)
- One combined description per driver — e.g. "Traffic Fine: Speeding (12/09/2026); Other: Lost bag (18/09/2026)" — so multiple fines in the same period still fit the one-row-per-driver table. [L353–355](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/Drivers.js#L353-L355)

### client/src/pages/StoreKeeper.js

- ===== EXTERNAL REDUCER FUNCTIONS (Outside component to prevent re-declaration) ===== [L33](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L33)
- 2-second lock (ULTRA-SHORT) [L43](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L43)
- BATCH PROCESSING: Refs to collect scans without immediate processing [L97](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L97)
- Set to prevent duplicate QR codes in same session [L101](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L101)
- Throttle scanner frame processing (100ms = 10/sec max) [L102](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L102)
- No need to fetch all bags - we fetch on-demand when scanning [L247](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L247) [L372](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L372)
- OPTIMIZED: Fetch only the specific bags we scanned [L292](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L292)
- \[example omitted\]'T fetch all bags on mount - we now fetch only what we need on-demand This prevents loading 10k bags and freezing the page [L403–404](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L403-L404)
- Cleanup scanner when closing to prevent memory leaks [L412](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L412)
- \[example omitted\]'T clear refs here - they need to persist for batch processing Refs are cleared in processBatchAssignment's finally block after processing Clear last scan time [L418–420](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L418-L420)
- Auto-clear messages after 2 seconds to prevent stale UI state [L425](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L425)
- Only fetch bags for assign/return tab bag lists [L475](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L475)
- Call batch processing BEFORE clearing state (it needs selectedCompanyForAssignment) [L513](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L513)
- ULTRA-LIGHT THROTTLE: 100ms = 10 scans/sec max (just to reduce frame processing) [L662](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L662)
- Collect the scan (no API calls, just accumulate) [L685](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L685)
- Customer Assignment (Never disappears) [L1698](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/pages/StoreKeeper.js#L1698)

### client/src/store/slices/deliverySlice.js

- also attach bags to the delivery object for compatibility with components [L215](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/store/slices/deliverySlice.js#L215)
- ignore if cannot attach [L219](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/store/slices/deliverySlice.js#L219)

### client/src/store/slices/driverMobileSlice.js

- Try the driver/today endpoint first, with fallback to main endpoint [L38](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/store/slices/driverMobileSlice.js#L38)
- Fallback: use main endpoint with date filters [L45](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/store/slices/driverMobileSlice.js#L45)
- Only the /driver/today endpoint knows about handoffs; the date-range fallback doesn't, so this is simply empty on that path. [L111–112](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/store/slices/driverMobileSlice.js#L111-L112)
- Preserve the last confirmed feed when a background request fails. [L189](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/store/slices/driverMobileSlice.js#L189)

### client/src/styles/driver-mobile-lite.css

- Lightweight animations for old phones - CSS only, no JS animations [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/styles/driver-mobile-lite.css#L1)
- Reduce animations on low-end devices [L46](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/styles/driver-mobile-lite.css#L46)
- Lighter shadows for better performance [L61](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/styles/driver-mobile-lite.css#L61)
- Disable \[example omitted\]-intensive effects on scroll [L66](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/styles/driver-mobile-lite.css#L66)

### client/src/utils/collectionCompletion.js

- Persist the photo and attempt before showing success, online or offline. \[example omitted\] reuse the same event ID and the original attempt clock. [L4–5](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/collectionCompletion.js#L4-L5)

### client/src/utils/deliveryCoords.js

- Delivery locations arrive in several shapes depending on how they were captured (gpsLocation object, bare lat/lng, \[example omitted\] \[lng, lat\] arrays, …). \[example omitted\] all of them to a single { lat, lng } or null. [L1–3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryCoords.js#L1-L3)
- Great-circle distance in km — same formula as the server's geocoding.js. [L13](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryCoords.js#L13)
- matches the server's plausibility check [L22](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryCoords.js#L22)
- Some stored addresses were geocoded (usually by the old OSM/\[example omitted\] fallback, before it was disabled) and mismatched to another country entirely — e.g. "\[example omitted\] 5, Street 5" landed in \[example omitted\]. That's still a syntactically valid coordinate, so a bare world-bounds check doesn't catch it. Without a depot to compare against, callers can only apply the loose check; pass \`depot\` (from GET /deliveries/depot) wherever it's available so obviously-wrong stored pins are treated as "no usable location" instead of being trusted and plotted on the other side of the world. [L24–31](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryCoords.js#L24-L31)
- \[example omitted\]-style arrays are \[lng, lat\]. [L58](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryCoords.js#L58)

### client/src/utils/deliveryTimingModel.js

- Date-range and bucketing helpers for the dashboard's delivery-history chart. All days are Dubai calendar days ("YYYY-MM-\[example omitted\]"); the server does the timezone work, so this file only does string/UTC-date arithmetic. [L1–3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryTimingModel.js#L1-L3)
- The table tabs; "unknown" is shown as "Missing timing" in this view. [L22](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryTimingModel.js#L22)
- Same convention as the owner's design: historical presets cover complete days before today; "Today" and custom ranges are inclusive. [L53–54](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryTimingModel.js#L53-L54)
- 24 scheduled Dubai hours for a single-day range (server \`hours\` rows). [L80](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryTimingModel.js#L80)
- Day buckets up to 45 days, Monday-Sunday weeks up to ~1 year, calendar months beyond. Only periods that have deliveries appear (no fabricated zero buckets). [L106–107](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryTimingModel.js#L106-L107)
- Monday = 0 [L117](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryTimingModel.js#L117)
- Clip edge weeks/months to the selected range. [L126](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryTimingModel.js#L126)
- Text starting with = + - @ is prefixed with ' so spreadsheets never run it as a formula. [L150](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryTimingModel.js#L150)

### client/src/utils/deliveryWindow.js

- Legacy stored clocks without an offset represent Dubai local time. [L14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryWindow.js#L14)
- Match the list's established precedence. Some legacy delivery paths set deliveredTime only, and completed collections can supply collectedAt. [L21–22](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/deliveryWindow.js#L21-L22)

### client/src/utils/driverVehicle.js

- Fleet assignments take precedence over manually entered driver profile fields. Show every explicit assignment when there are several, rather than guessing. [L4–5](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/driverVehicle.js#L4-L5)

### client/src/utils/offlineStorage.collection.test.js

- Exercise the IDB request/transaction ordering explicitly. Request success may precede transaction abort; it must never be treated as committed evidence. [L3–4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineStorage.collection.test.js#L3-L4)

### client/src/utils/offlineStorage.js

- Offline Storage Utility Handles storing photos and delivery updates in IndexedDB for offline support [L1–4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineStorage.js#L1-L4)
- Ensure timestamp index exists (older DBs should already have it) [L43](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineStorage.js#L43)
- Migrate existing records: copy legacy status -&gt; syncStatus if missing [L48](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineStorage.js#L48)
- Best-effort migration; ignore errors [L63](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineStorage.js#L63)
- Collection success on the handset means the original proof and its replay instruction committed together, not merely that an individual add succeeded. [L140–141](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineStorage.js#L140-L141)
- Fallback for legacy DBs [L208](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineStorage.js#L208)
- Re-throw original if no legacy index [L212](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineStorage.js#L212)
- Keep the provider URL and its original together before sending a delivery update. A lost HTTP response must replay the same file after reopening. [L231–232](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineStorage.js#L231-L232)

### client/src/utils/offlineSync.js

- exponential backoff: 1s, 5s, 30s, 5m, 10m [L26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineSync.js#L26)
- Recover work interrupted by a closed tab, crashed browser or expired session. A persisted 'syncing' flag is not proof of server completion. [L176–177](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineSync.js#L176-L177)
- Legacy multi-bag queues may contain identical copies of one photo. [L232](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineSync.js#L232)
- Upload any remaining orphaned photos (photos without a matching queue item) [L269](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineSync.js#L269)
- Auto-retry failed items with exponential backoff [L314–316](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineSync.js#L314-L316)
- Wait a bit to ensure connection is stable [L385](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineSync.js#L385)
- Note: no cleanup here; app lifecycle manages timers [L412](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/client/src/utils/offlineSync.js#L412)

### server/jobs/collectionRefundEmails.js

- Less than \[example omitted\]'s 30-minute deduplication window. [L9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/jobs/collectionRefundEmails.js#L9)

### server/jobs/importMatterDeliveries.js

- Owner (2026-09-22, refined same day: "the Wednesday one \[should import\] on Tuesday at 6:00 AM"): pull tomorrow's delivery schedule from the real Matter subscription platform every morning, so dispatchers have the whole day to review/assign drivers (via Optimize Routes) before the very early (~1-2 AM) departure, instead of the schedule only existing on Matter's side. Runs once daily at RUN\_HOUR local time (setTimeout-then-setInterval, same pattern as jobs/recalculateDriverKpis.js), PLUS once immediately on every server start — found the hard way (2026-09-22): the KPI job's "wait for the next occurrence" pattern means a server that starts (or restarts) any time after RUN\_HOUR simply misses that whole day's import, with the next one importing the WRONG day (e.g. deploying at 1 PM Tuesday meant Wednesday's schedule never got imported at all, and the next run — Wednesday 6 AM — would have imported Thursday's, not backfilled Wednesday's). The import is idempotent (see matterDeliveryImportService's dedup checks), so an extra run on every restart is harmless — it just re-confirms nothing changed — while guaranteeing a missed 6 AM never leaves a day genuinely empty. [L6–22](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/jobs/importMatterDeliveries.js#L6-L22)
- Owner (2026-09-23): "remove the option to fetch the active delivery to the delivery page from matter api" — the automatic import is off by default now. The code stays in place (and the manual runImportMatterDeliveriesOnce(dateKey) escape hatch still works from a script) in case it's wanted again later; set MATTER\_IMPORT\_ENABLED=1 to turn the nightly job back on. Deliveries already imported before this change are untouched — this only stops new ones from being pulled in. [L26–32](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/jobs/importMatterDeliveries.js#L26-L32)

### server/jobs/moveUncollectedCollections.js

- Owner (2026-12-03): collection dates and assignments must remain unchanged until staff explicitly reschedule them. Retain these no-op exports for older callers; never register midnight timers or mutate collection records. [L1–3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/jobs/moveUncollectedCollections.js#L1-L3)

### server/jobs/recalculateDriverKpis.js

- Recompute every driver's month-to-date KPI scorecard once a day at local midnight. The scorecard is otherwise only recomputed when a driver actually completes a delivery (see recalculateDriverKPI call sites in routes/deliveries.js), so without this job a driver with nothing to deliver yet today — or on the 1st of a new month — would keep showing yesterday's (or last month's) numbers instead of resetting cleanly. [L4–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/jobs/recalculateDriverKpis.js#L4-L9)

### server/middleware/collectionRefundInput.js

- Ordinary delivery edits (including whole-record forms) cannot overwrite the manager-owned refund ledger. Only /collections/:id/refund writes these fields. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/middleware/collectionRefundInput.js#L1-L2)
- Intent/history corrections use the dedicated admin endpoint, not generic delivery edits. [L27](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/middleware/collectionRefundInput.js#L27)

### server/middleware/legacyBagMovements.js

- Old clients are kept compatible, but cannot bypass custody/history or delete physical assets. Reads never provision stock or backfill customer addresses. [L9–10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/middleware/legacyBagMovements.js#L9-L10)

### server/models/Bag.js

- Absent on legacy records until an explicit physical observation. Never default old inventory to ready or verified (owner, 2026-10-22). [L4–5](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Bag.js#L4-L5)
- Legacy direct state writes are intentionally unavailable. Every physical transition must include an actor, event ID and atomic movement history. [L208–209](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Bag.js#L208-L209)

### server/models/BagRefundCase.js

- A return can belong to only one case, including after refund completion. [L17](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/BagRefundCase.js#L17)

### server/models/Delivery.js

- Contact entered by dispatch stays with this delivery snapshot. [L33](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L33)
- Set when this delivery was auto-imported from the real Matter subscription platform (services/matterDeliveryImportService.js, jobs/importMatterDeliveries.js) — the Matter subscription\_id it came from, as a string (matches Customer.matterSubscriptionId's type). Null for every manually-entered/CSV-imported delivery, i.e. almost all existing rows. [L35–40](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L35-L40)
- Immutable identity for newly imported subscription/service-day obligations. Not derived from editable scheduledTime and absent on historical/manual jobs. [L47–48](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L47-L48)
- Independent of editable delivery names, times and subscription references. Never reprice completed work from a newer subscription. [L52–53](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L52-L53)
- Matter's own id for the saved address this delivery goes to (customer\_addresses\[\].id, as a string) — a stable identity for "this place", unlike customerId (a customer can have several addresses) or the free-text \`address\`. Pin corrections only propagate between deliveries that share it (see POST /:id/manual-coords). Null for manual/CSV deliveries and for rows created before this field existed — those never match anything. Cleared automatically if the address text is edited (see the hooks below), since the id no longer describes the new text. [L57–64](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L57-L64)
- Position of this delivery within the assigned driver's route for the day, as computed by the route optimizer (server/optimizer/solve\_routes.py). Null means no route has been computed for this delivery yet — driver lists fall back to sorting by scheduledTime in that case. [L81–84](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L81-L84)
- Internal acknowledgments of reviewed plans with no business changes. [L93](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L93)
- Set on a bike's second-trip deliveries: the van↔bike meeting where the bike collects them. Null for everything else. [L95–96](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L95-L96)
- The saved address's own label from the source system (e.g. Matter's "Home"/"Work") — distinct from locationType below, which is Villa vs Apartment. [L122–124](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L122-L124)
- This saved address's own status at the source (e.g. Matter's "active"/"inactive" for that customer\_address entry) — distinct from the delivery's own top-level \`status\` (pending/assigned/delivered/...). [L138–140](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L138-L140)
- Category of the delivery location, settable from the bulk import sheet (a "Location Type" column, or a batch-wide default) and from manual entry. [L142–143](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L142-L143)
- Must explicitly include null — its own default value — or Mongoose's enum validator rejects it on full-document validation (re-saving ANY existing delivery that still has the default, which is ~all of them, e.g. via the manual pin-correction endpoint's delivery.save()). [L146–149](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L146-L149)
- Set when a customer-facing field (address, schedule, notes, pin, etc.) is edited AFTER a driver was already assigned, so the driver app can surface a "this changed since you were assigned" banner. Cleared when the assigned driver explicitly acknowledges it. [L188–191](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L188-L191)
- Refund intent at request creation; does not execute or approve a refund. [L220](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L220)
- Legacy declaration only; never reinterpret as a refund request. [L224](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L224)
- This should store URLs, not base64 [L262](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L262)
- Primary photo URL (kept in sync with images\[0\]) [L263](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L263)
- Set by an authenticated completion and read only by the versioned feed. [L288](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L288)
- Failed driver completion: retain only the bag references needed to trace a rejected scan, without treating it as a completed delivery or proof. [L294–295](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L294-L295)
- Server-owned tracker evidence, separate from the driver's proof and KPI. [L304](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L304)
- Server-owned evidence preserved across proof resets and changes to verification. [L329](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L329)
- One recorded AED 155 deposit refund per customer in the collection tracker. [L372](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L372)
- Pin-correction propagation (same customer + address id, future jobs) [L387](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L387)
- Editing a delivery's address text makes its addressId stale — it would still point at the old saved address. Drop the id unless the same write sets one. [L389–390](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L389-L390)
- Mongoose casts plain dispatcher updates to $set only AFTER middleware. [L407](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L407)
- Bulk edits cannot share one old address; invalidate dependent fields conservatively unless the caller supplies replacements. [L417–418](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L417-L418)
- Ordinary administrative proof replacements cannot inherit a driver receipt. A background address-label edit leaves the photographed coordinates intact. [L424–425](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L424-L425)
- Automatic zone rules (config/zoneRules.js): emirate Abu \[example omitted\], or zone "Dubai South", -&gt; zone "Abu \[example omitted\]". Enforced here so it holds on every path: create / bulk insert / save all run 'validate'; the update hook covers findByIdAndUpdate-style edits (applyChangesToDelivery, dispatcher edits). [L439–442](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L439-L442)
- The emirate being set now, else (single-document edits only) the one on file. [L458](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L458)
- emirate changed to Abu \[example omitted\] without a zone in the same edit [L468](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L468)
- Owner (2026-10-10, enforced on this legacy completion path too): driver phone coordinates must never move the customer's saved pin. [L499–500](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Delivery.js#L499-L500)

### server/models/DeliveryChange.js

- Made optional to support system-generated changes [L46](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/DeliveryChange.js#L46)

### server/models/Vehicle.js

- Current fuel tank level, 0-100%. Not the same as fuel \*efficiency\* (km/L) — this app has no odometer/fuel-consumption data to derive real efficiency from, so only tank level is tracked. [L33–35](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/models/Vehicle.js#L33-L35)

### server/routes/bagRefunds.js

- A bags permission alone never gives a driver or dispatcher financial access. [L17](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/bagRefunds.js#L17)
- The staff date/time control has minute precision; compare approval at that same precision rather than rejecting the approval minute itself. [L84–85](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/bagRefunds.js#L84-L85)

### server/routes/bags.js

- Compatibility reads for existing driver scanners and operational pages. All inventory mutations are handled by the audited movement adapter above. [L10–11](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/bags.js#L10-L11)

### server/routes/collectionRefundLinks.js

- The financial record is the authority, including when this receipt update fails. [L36](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/collectionRefundLinks.js#L36)

### server/routes/collections.js

- No collection lookup, link creation, ledger update or payment operation. [L47](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/collections.js#L47)
- Validate the reason before any writes, including standalone Mongo deployments. [L120](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/collections.js#L120)
- Validate before uploading. [L299](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/collections.js#L299)

### server/routes/deliveries.js

- A dispatcher manually placing a pin is the most trustworthy source there is — cache it on the customer so it's reused everywhere (Optimize Routes, new deliveries, map views) without ever being re-geocoded, and so it can't later be overwritten by a re-geocode of the same address. [L80–83](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L80-L83)
- Timezone handling: treat client-supplied local times as LOCAL\_TZ when they lack an explicit offset [L92](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L92)
- Strings without timezone should be interpreted in LOCAL\_TZ [L107](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L107)
- Fallback to native parsing [L130](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L130)
- Vary: \* also prevents older driver workers from storing an authenticated history read. [L269](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L269)
- All routes are protected [L276](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L276)
- Tracker verdicts, their baseline evidence and proof receipts are server-owned. [L281](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L281)
- Simulation-only: a dispatcher-set departure that deliberately overrides the normal 1:00 AM earliest-departure rule for a what-if preview. Any other caller leaves this out and the usual rule applies. [L435–437](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L435-L437)
- Preserve the caller's visit order, not Mongo's — that order is the whole point. [L461](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L461)
- Kitchen → every stop in order → back to the kitchen. The last leg is the return, so there are withCoords.length + 1 legs and totals cover the whole day the driver actually drives. [L479–481](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L479-L481)
- The driver's planned second-trip pickup for this day, if any. A bike has at most one (a van handoff OR a kitchen return); a van can be the counterpart for several bikes. [L486–488](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L486-L488)
- Where the detour goes: immediately before the first second-trip stop. Matched by delivery id rather than the stored routeOrder, so a stop dropped above for having no location can't shift it onto the wrong leg. [L502–504](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L502-L504)
- Needs a stop before it to leave from; index 0 would mean the whole route is trip 2, which the planner never produces. [L510–511](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L510-L511)
- Price the real side trip: last trip-1 stop → kitchen/meeting point → first trip-2 stop, against the direct leg it replaces. Measured fresh (the planner's per-leg figures aren't stored) so the arrival AT the pickup can be reported as a clock time, not just a total. [L514–517](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L514-L517)
- A kitchen return is a solo reload; a van handoff also carries the wait for whichever driver gets there first. expectedWaitSeconds is the gap between the two planned arrivals, so it's an upper bound. [L526–528](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L526-L528)
- kitchen\_return: why no van took it (a van meeting is tried first). [L542](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L542)
- Flat per-vehicle figure, same at every stop on this route (see serviceSecondsForVehicleType) — villa and apartment no longer differ. [L550–551](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L550-L551)
- Latest departure that still has EVERY scheduled stop arriving by its scheduled time, given real travel + dwell up to each one. [L561–562](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L561-L562)
- The kitchen's departure rule: usual time; earlier only if this route needs it; never before the earliest allowed. [L577–578](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L577-L578)
- Dispatcher pinned this exact time in a simulation — no earliest cap. [L584](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L584)
- The second-trip pickup happens on the way to this stop: note the clock time the driver reaches the kitchen / meeting point, then charge the whole side trip before the (direct) leg below. [L605–607](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L605-L607)
- Actually delivered: the real timestamp replaces the projection and re-anchors everything still pending. Early/late straight from the two real timestamps so a delivery just after local midnight can't wrap. [L614–616](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L614-L616)
- Departure that would have every stop on time — may be before the earliest allowed, in which case it's informational only. [L668–669](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L668-L669)
- Extra time for the second-trip side trip, already folded into the \[example omitted\] and backAtKitchenSeconds above (0 when there isn't one). [L678–679](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L678-L679)
- This driver's own second-trip pickup (bike side), with the clock time it happens — null when the day needs no second trip. [L686–687](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L686-L687)
- Bikes meeting THIS driver (van side) — informational; the van's own stop \[example omitted\] above don't include its small detour to each meeting. [L689–690](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L689-L690)
- Drivers can only see their own deliveries [L762](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L762)
- The older date-range fallback must retain the same unfinished collections. [L765](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L765)
- Normalizes free-text location-type input (from the bulk import sheet, a batch-wide default, or manual entry) to the schema's enum, or null when it doesn't recognize the value — never lets a stray string reach Mongoose and fail the addressDetails.locationType enum validation. [L878–881](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L878-L881)
- Weekend combining (owner, 2026-09-14, refined same day: "no delivery should be seen on Sunday, all should be seen on Saturday, and this should go through the API"): when a customer has a delivery on both Saturday and the immediately-following Sunday, the two are combined into one physical drop — the Saturday delivery is annotated with \`combinedSunday\`, and the Sunday delivery is REMOVED from list results entirely (list endpoints only — a direct fetch by id still returns the real document, annotated with \`combinedIntoSaturday\` instead, so it's never truly invisible, just absent from the day-to-day lists where a driver/dispatcher would otherwise think it still needs a separate trip). [L968–977](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L968-L977)
- --- Saturday -&gt; does the same customer have a Sunday delivery? --- Grouped by the Sunday window immediately following each Saturday delivery, so one query covers every customer sharing that window. [L995–997](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L995-L997)
- customerId + Sunday-window key -&gt; that Sunday's delivery, so a customer appearing under two different \[example omitted\] (a wide date range) can't cross-match to the wrong week. [L1006–1008](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1006-L1008)
- --- Sunday -&gt; does the same customer have a Saturday delivery? --- A separate reverse lookup, since a Sunday-only query (e.g. the dispatcher table filtered to just that day) wouldn't have the Saturday sibling in the current result set to cross-reference against. [L1020–1023](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1020-L1023)
- Sunday-only carryover: a customer who has ONLY a Sunday delivery (no Saturday order at all — so applyWeekendCombining above has nothing to combine) still needs a physical drop-off on Saturday's route, since no separate Sunday route exists. When the request is for a single business Saturday's deliveries (the normal day-view fetch), pull those Sunday-only records into the result too, annotated with \`sundayOnlyCarriedOver\` so the UI/prints can call out that the meal itself is for Sunday even though it rides along on Saturday's route (their own real \`scheduledTime\` stays Sunday's date, so stickers/bag tags built from it are already correct). Scoped to the unfiltered dispatcher view (no driver constraint) since the Sunday record carries no driver/route of its own to filter against. [L1070–1080](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1070-L1080)
- Single-record version for GET /:id — never removes the record (a direct fetch by id must always return something), just annotates whichever side applies: \`combinedSunday\` on a Saturday delivery, or \`combinedIntoSaturday\` on a Sunday delivery that a list view would have hidden. [L1115–1118](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1115-L1118)
- No Saturday sibling — this customer only has a Sunday meal, which still rides along on Saturday's route (mirrors injectSundayOnlyIntoSaturday above, for whoever opens this Sunday delivery's own detail page directly). [L1145–1147](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1145-L1147)
- Non-cancelled deliveries per business day per customer, for the Subscription &amp; \[example omitted\] dashboard. The list endpoint caps a page at 500 rows, far below a month of deliveries (~5,000), so the dashboard counts here instead of downloading rows. GET /api/deliveries/daily-customer-counts?dateFrom=2026-10-01&amp;dateTo=2026-10-21 (inclusive business-day keys, Dubai time) [L1178–1183](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1178-L1183)
- The selected service date belongs to the deadline, even when completion crosses midnight. [L1251](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1251)
- Dashboard delivery overview. Both endpoints take an inclusive Dubai-day range (start/end = YYYY-MM-\[example omitted\]) plus optional search / zone / driver / status / customerId filters. They must stay above '/:id'. [L1314–1316](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1314-L1316)
- Linked history never uses the detail handler's proof address enrichment. [L1356](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1356)
- Street address of where the driver's phone reported the drop-off (the app only sends coordinates). Looked up once, saved, and cached. [L1409–1410](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1409-L1410)
- Default company when not provided or blank [L1505](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1505)
- Pin from what the delivery already carries: its own coordinates, a Google Maps link, or the customer's saved pin for this exact address. No address guessing — unpinned deliveries wait for a dispatcher (see resolveDeliveryCoordinates in services/geocoding.js). [L1526–1529](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1526-L1529)
- Notify Slack only for manually created single deliveries (not bulk) [L1580](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1580)
- Pin from what the delivery already carries: its own coordinates, a Google Maps link, or the customer's saved pin for this exact address (resolveDeliveryCoordinatesCached — read-only, never calls Google). An unpinned delivery stays unpinned for a dispatcher to place. [L1665–1668](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1665-L1668)
- How many have no map pin (no coordinates, Maps link, or saved pin for the address) — they wait for a dispatcher to place one. [L1731–1732](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1731-L1732)
- Compute an optimized multi-driver route plan for a set of deliveries. Does not modify anything — the dispatcher reviews the proposed plan and calls /optimize-routes/apply to actually assign it. Expensive (geocoding + Distance Matrix API calls + an OR-Tools solve), same "on demand only" cost profile as other heavy endpoints in this codebase. [L1751–1755](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1751-L1755)
- Dispatcher controls, both one-time/per-plan — nothing is persisted. [L1761](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1761)
- Simulation-only — previews "what if bikes carried more/fewer per trip" without touching any driver's real profile.stopCapacity. [L1773–1774](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1773-L1774)
- Simulation-only — caps how early a FLOATING departure may go, replacing the real earliest-departure floor for this plan; ignored when fixedDepartureSeconds is also set. [L1777–1779](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1777-L1779)
- Persist a route plan (from /optimize-routes, possibly dispatcher-edited) onto the underlying deliveries — sets driver, routeOrder, routeOptimizedAt — plus any van↔bike handoffs the plan included. [L1803–1805](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1803-L1805)
- Statuses a delivery can no longer be pulled back from — it's already been carried out, so unassigning would just orphan a finished record. [L1942–1943](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L1942-L1943)
- Push notify the driver — only for a real driver reassignment or a status change, not for every minor field edit (avoids spamming the driver's phone every time a dispatcher fixes a typo in notes/address). [L2047–2049](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2047-L2049)
- Merge proof from request body (React Native sends CDN URLs here) [L2241](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2241)
- CDN photo URL can also arrive as a top-level req.body.photoUrl [L2255](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2255)
- label the drop-off spot; never blocks the driver [L2316](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2316) [L2582](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2582)
- Preserve actionable bag/validation rejections for the driver's saved sync queue. Treating every rejection as HTTP 500 causes endless blind retries. [L2329–2330](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2329-L2330)
- \[example omitted\]↔bike handoffs this driver is part of, for the same day window the deliveries above use (today, plus tomorrow once the early-next-day cutoff has passed — mirroring getDriverTodaysDeliveries). [L2354–2356](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2354-L2356)
- Update delivery with bag assignment Driver acknowledges the "changed since assignment" banner on their own delivery, clearing it. Only the assigned driver can clear their own flag. [L2389–2391](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2389-L2391)
- \[example omitted\] marked as completed should not carry over delivery timing penalties [L2502](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2502)
- Keep photoUrl and images in sync so both web and React Native sources work [L2532](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2532)
- Owner (2026-10-10): "make two pins, the actual location and the driver location, do not overwrite" — this used to copy the driver's phone GPS at delivery time into delivery.gpsLocation, silently replacing the address/geocoded pin with wherever the driver's phone happened to be standing (which can be off by blocks — GPS drift, parked nearby, inside a building). proof.location is already preserved as its own field by the Object.keys(proof) merge above — it's the driver's on-site GPS, kept separate from the address pin so both can be shown (see DriverRouteMap2GIS.jsx). [L2547–2555](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2547-L2555)
- Recalculate this month's KPI scorecard whenever this endpoint reaches a terminal outcome (the mobile driver app's status-update path). [L2574–2575](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2574-L2575)
- PATCH endpoint to update delivery gpsLocation Restricted to dispatch roles (matches PUT /:id) — this used to have no role check at all, meaning any authenticated user, including a driver, could silently move a delivery's pin with zero audit trail. Only caller is the dispatcher map-assign tool (DispatcherMapAssignModal.jsx). [L2755–2759](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2755-L2759)
- Must have a complaint [L2959](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L2959)
- Get assignment suggestions (without saving) [L3065](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L3065)
- A pin correction applies to THIS delivery, plus other deliveries ONLY if they are provably the same place: same customer AND same Matter addressId, still editable (pending/assigned — never delivered history, never a stop a driver is already working), and scheduled today or later. (Issue #6: this used to write the pin onto every delivery for the customer with no GPS, including completed ones at other addresses.) A delivery with no addressId (manual/CSV, or an address edited since) propagates nowhere; later deliveries at the same address text still reuse the pin via the Customer.gpsLocation cache saveCustomerCoords sets. [L3124–3132](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveries.js#L3124-L3132)

### server/routes/deliveryChangeDates.test.js

- Issue #12: creating a delivery change for a date must use the same Dubai business day as applying one. UTC-midnight bounds missed 03:00 Dubai and selected the next morning instead. [L1–3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveryChangeDates.test.js#L1-L3)

### server/routes/deliveryChanges.js

- Test POST route without authentication [L123](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveryChanges.js#L123)
- Date-only ranges are Dubai business days, same window manual apply uses (issue #12). UTC-midnight bounds missed a 03:00 Dubai job and caught the next morning's instead. [L237–239](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveryChanges.js#L237-L239)
- Weekday is the business date, not UTC weekday of 20:00 the evening before. [L268](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveryChanges.js#L268)
- Same Dubai business day as apply and range creation (issue #12). [L431](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveryChanges.js#L431)
- Both response shapes are kept for their existing callers. [L536](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveryChanges.js#L536)

### server/routes/deliveryOrder.js

- Handoff positions refer to stop numbers. Preserve those plans until edited together in the route planner. [L41–42](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/deliveryOrder.js#L41-L42)

### server/routes/driverAddress.test.js

- The two places an address is attached to what the driver app reports: the drop-off spot on a delivery, and the driver's current position. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/driverAddress.test.js#L1-L2)

### server/routes/drivers.js

- Per-driver stats computed with $group in MongoDB instead of pulling every matching delivery document into Node and reducing them here — the all-time query matches ~75k of this collection's 80k+ documents, which made fetching the raw documents take 10+ seconds even once the query itself had an index to use. [L30–34](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/drivers.js#L30-L34)
- $in on the two concrete types (not $ne: 'Task') so this can use the driver+type index below — $ne isn't sargable. Only complaintsCount is pulled from this any more (score/avgLateTime/accuracyRate now come from the stored, month-to-date driver.kpi below) — it's an all-time reputation count, not part of the monthly scorecard. [L47–51](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/drivers.js#L47-L51)
- score/avgLateTime/accuracyRate/updateRate are the month-to-date scorecard maintained by services/driverKpiService.js — read as stored instead of recomputing a separate all-time figure here, so the driver list card matches the driver detail page exactly. [L87–90](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/drivers.js#L87-L90)
- Get driver locations for live map (must be declared before :id route) [L104](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/drivers.js#L104)
- The app sends coordinates only; look the street address up (cached and throttled per driver — see services/reverseGeocode.js). [L124–125](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/drivers.js#L124-L125)
- One driver's last reported position and its street address (the app sends coordinates only; the address is looked up server-side). [L155–156](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/drivers.js#L155-L156)
- This endpoint is hit every ~10-30s per active driver (live location tracking), so it's worth a targeted partial update instead of loading the full User document (profile, kpi, dashboardLayout, etc.), mutating one field, and re-validating/re-saving the whole thing. [L210–213](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/drivers.js#L210-L213)
- Get driving directions through an ordered sequence of points, for the mobile Route Navigator screen (driver's live position + remaining stops, in the dispatch-assigned visit order). \[example omitted\] Google Directions so the API key stays server-side — the mobile app never holds it directly. [L243–246](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/drivers.js#L243-L246)
- score/avgLateTime/accuracyRate/updateRate are the month-to-date scorecard maintained by services/driverKpiService.js — read as stored instead of recomputing a separate all-time figure here, so this matches the driver list card exactly. complaintsCount stays an all-time reputation count, computed fresh. [L323–327](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/drivers.js#L323-L327)
- Include the entire end date [L498](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/drivers.js#L498)
- Return driver without password [L583](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/drivers.js#L583)
- Protect an intervening assignment on this account, including an explicit release. An echo of the same alias does not write it back. [L618–619](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/drivers.js#L618-L619)
- score/avgLateTime/accuracyRate/updateRate now come from the month-to-date scorecard in services/driverKpiService.js (stored on driver.kpi) — see that file for the formula. Only complaintsCount (an all-time reputation count, not part of the monthly scorecard) is still computed here. [L706–709](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/drivers.js#L706-L709)

### server/routes/externalDeliveryApi.js

- Read-only delivery API for external/third-party consumers (logistics partners, kitchen systems, etc.) — authenticated with a static API key (see middleware/apiKeyAuth.js), not the app's own JWT login. Every delivery in the response carries the assigned driver's details and the customer's current meal count (Customer.mealPerDay), so a consumer never has to make a second call to look either up. [L8–14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalDeliveryApi.js#L8-L14)
- Same business-day convention as the rest of the app (utils/businessDate.js) so "give me the 11th" matches the business day drivers actually see, not a UTC slice of it. [L22–24](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalDeliveryApi.js#L22-L24)
- Turns a \`date\`/\`dateFrom\`/\`dateTo\` query value into a real Date. - A bare "YYYY-MM-\[example omitted\]" is treated as a LOCAL calendar day: \`endOfDay\` picks whether it becomes that day's 00:00:\[example omitted\] or 23:59:\[example omitted\]. This is what makes \`?date=2026-09-11\` or \`?dateFrom=2026-09-01&amp;dateTo=2026-09-07\` return every delivery scheduled anywhere in those local days, not just ones at exact UTC midnight. - Anything else (a full ISO datetime) is parsed as-is, so a caller who wants exact instant boundaries can still get them. Returns null for an unparseable value. [L27–36](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalDeliveryApi.js#L27-L36)
- early / on-time / late, recomputed from the two timestamps (3-hour early threshold) so it's correct even when lateMinutes/earlyMinutes/deliveryType were never persisted — same rule used across the app (see enrichDeliveryTiming in routes/deliveries.js). [L60–63](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalDeliveryApi.js#L60-L63)
- \`customersById\` is a Map keyed by Customer.customerId (delivery.customerId is the same string, not a Mongo ref) — pass it pre-fetched so a list endpoint doesn't do one Customer lookup per delivery. [L87–89](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalDeliveryApi.js#L87-L89)
- The customer's own details, grouped together — name, this delivery's timing/zone/address/GPS from the customer's point of view, and location type (Villa/Apartment), plus meal count/plan. Owner, 2026-09-23: "include the customer name, customer timing, customer zone, customer address, customer gps location, and Location Type." The same values already exist as flat top-level fields above (kept as-is — an existing consumer may already read them there); this is purely additive, not a breaking rename. [L140–147](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalDeliveryApi.js#L140-L147)
- \`date\` is the single-day shortcut ("give me the 11th"); \`dateFrom\`/ \`dateTo\` cover a range. Both accept either a bare YYYY-MM-\[example omitted\] (expanded to that local day/range) or a full ISO datetime for exact bounds. [L196–198](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/routes/externalDeliveryApi.js#L196-L198)

### server/scripts/applyCorrectionListToOct14Deliveries.js

- The linked implementation records the private input or verification contract for this operation. Its literal example is omitted here. [L1–16](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/applyCorrectionListToOct14Deliveries.js#L1-L16)

### server/scripts/auditBagInventory.js

- Read-only: native collection reads, no app models or automatic index creation. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/auditBagInventory.js#L1)

### server/scripts/checkOct14DeliveryVsInternalCustomer.js

- The linked implementation records the private input or verification contract for this operation. Its literal example is omitted here. [L1–11](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/checkOct14DeliveryVsInternalCustomer.js#L1-L11)

### server/scripts/registerABagRange.js

- Fixed owner-requested range only. Read-only unless --apply is supplied. [L1](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/registerABagRange.js#L1)
- Preserve the bounded preflight evidence before attempting any insertion. [L20](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/registerABagRange.js#L20)

### server/services/applyDeliveryChange.js

- Time-of-day amendments stay on the delivery's Dubai business date. [L16](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/applyDeliveryChange.js#L16)

### server/services/bagFollowupPolicy.js

- Warehouse-received stock is no longer a customer liability. Unresolved legacy links remain a review signal, never confirmed physical holdings. [L14–15](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagFollowupPolicy.js#L14-L15)
- Include past follow-ups in the report as resolved after physical custody clears; resolving never needs a manual flag reset or a GET database write. [L23–24](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagFollowupPolicy.js#L23-L24)

### server/services/bagInventoryAudit.js

- Printed QR labels use BAG\_ while inventory IDs use BAG-. Keep every digit, including leading zeros; the separator is the only interchangeable part. [L3–4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagInventoryAudit.js#L3-L4)

### server/services/bagLifecycleService.js

- Pure transition policy. The store commits state and the event together in one atomic bag-document update; no transaction-capable Mongo deployment is required. [L10–11](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagLifecycleService.js#L10-L11)
- A confirmed dispatcher scan can reconcile recorded custody and pack in one write. [L44](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagLifecycleService.js#L44)
- Owner (2026-10-27): the driver's physical delivery scan is authoritative from every prior state, including collected/retired or another holder. Keep damage evidence and old custody in history rather than blocking save. [L84–86](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagLifecycleService.js#L84-L86)
- Immutable metadata on the first accepted movement. \[example omitted\] above return the original event, including a historical event with unknown acquisition. [L148–149](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagLifecycleService.js#L148-L149)
- Concurrent identical retries may have committed while we were reading. [L159](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagLifecycleService.js#L159)

### server/services/bagMovementStore.js

- The new record and its first customer handover are one insert. There is no intermediate available/warehouse record and no fabricated receipt. [L13–14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagMovementStore.js#L13-L14)
- Old bag custody can refer to an order subsequently deleted. [L48](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagMovementStore.js#L48)
- Bag state + receipt are authoritative and atomic. Updating the related delivery is retryable from that same receipt, never from all historical uses. [L62–63](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagMovementStore.js#L62-L63)

### server/services/bagRecordLookup.js

- Preserve existing records and receipts. Never rename stock or choose between two physical inventory records that happen to share an equivalent label. [L3–4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagRecordLookup.js#L3-L4)

### server/services/bagRefundPolicy.js

- GET derives the queue without creating records. Pair receipt with collection so moving a collected bag into warehouse cannot create a second refund. [L7–8](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagRefundPolicy.js#L7-L8)
- Old exchanges stay in history, rather than becoming presumed debt. [L33](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/bagRefundPolicy.js#L33)

### server/services/collectionArchive.js

- Older imports can store ISO text rather than BSON dates. Compare the actual instant in either case; malformed/missing dates must never enter a bulk archive. [L7–8](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/collectionArchive.js#L7-L8)
- The same old imports can also have text updatedAt values. Preserve the revision check without casting text to a BSON Date that cannot match it. [L20–21](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/collectionArchive.js#L20-L21)

### server/services/collectionHistoryDates.js

- A delayed/offline collection belongs to the actual attempt's history day. Date-only historical entries retain their scheduled day without an invented clock. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/collectionHistoryDates.js#L1-L2)

### server/services/collectionRefund.js

- Pending includes earlier Not refunded updates so no unpaid request disappears. [L7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/collectionRefund.js#L7)

### server/services/collectionRequest.js

- Date-only requests use the start of the chosen Dubai day for the existing dispatch date index. This is not a promised collection appointment time. [L6–7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/collectionRequest.js#L6-L7)

### server/services/deliveryAddress.js

- Manual deliveries use Matter's customer\_addresses field names. Retain the existing aliases for maps, exports and older driver clients. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryAddress.js#L1-L2)

### server/services/deliveryAddressEdit.js

- A new destination must not retain the previous destination's breakdown, identity or numeric pin. Forms may resend unchanged nested objects. [L8–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryAddressEdit.js#L8-L9)
- Keep a newly supplied Maps link, but never treat it as verified coordinates. [L35](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryAddressEdit.js#L35)

### server/services/deliveryAssignmentOperation.js

- A simultaneous request can claim the same key on different documents. The losing transaction rolls back before reading the committed receipt. [L33–34](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryAssignmentOperation.js#L33-L34)
- Delivery documents are a current display projection. The smaller saved outcome stays available even if a delivery is reassigned or removed. [L48–49](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryAssignmentOperation.js#L48-L49)

### server/services/deliveryBagMovements.js

- Physical movements own the normalized stock references. Photo-only updates can replace the photographed evidence without erasing earlier bag receipts. [L7–8](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryBagMovements.js#L7-L8)

### server/services/deliveryChangeFlag.js

- Fields that, when edited on a delivery, should surface a "this changed" banner to whichever driver ends up assigned to it. Deliberately a subset of what CAN be edited — e.g. \`driver\`/\`status\` changes already have their own dedicated push notifications elsewhere, and \`customerId\`/\`company\` aren't driver-facing. Shared by every route that can mutate an existing delivery's customer-facing fields — routes/deliveries.js (dispatcher edit + pin update) and routes/deliveryChanges.js (the "Delivery Change" upload/apply flow, which has its own separate update path). Keeping this in one place means a new edit route automatically stays correct instead of silently missing the flag the way deliveryChanges.js originally did. [L3–14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryChangeFlag.js#L3-L14)
- Compares \`originalDoc\` (the delivery as it was BEFORE this update) against \`updatedFields\` (the delivery's fields AFTER — either a partial fields object already in final DB-ready shape, or a full updated document/plain object) and, if anything driver-relevant actually changed, sets \`changeFlag\`. Deliberately NOT gated on a driver already being assigned: a delivery can get edited (e.g. via a Delivery Change upload) before anyone is assigned to it, and the flag should still be there waiting — visible to whichever driver ends up assigned, whenever that happens — rather than only counting edits made after assignment. [L39–47](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryChangeFlag.js#L39-L47)

### server/services/deliveryHistory.integration.test.js

- Allow only the loopback API traffic in this fixture. Provider calls fail the request before transport, including a regressively coupled GET. [L77–78](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryHistory.integration.test.js#L77-L78)

### server/services/deliveryHistory.js

- When reporting is enabled it owns the transaction and sequence. Otherwise the business operation still requires a transaction and publishes no outbox. [L101–102](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryHistory.js#L101-L102)
- Compute the diff after normal model hooks and validators have run, while keeping both writes private to the transaction until the receipt commits. [L116–117](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryHistory.js#L116-L117)
- Change receipts supply restricted fields through the authorized reader. [L139](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryHistory.js#L139)
- Ownership, duplicate detection, bag movements and delivery history share a session. A retried transaction starts from fresh delivery and bag state. [L205–206](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryHistory.js#L205-L206)
- Match the admin role gate on the change log and the configured page permission. [L339](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryHistory.js#L339)

### server/services/deliveryTimingHistory.js

- Delivery timing queries for the dashboard's delivery overview (metrics, chart, table). Timing rules deliberately mirror GET /deliveries/late-early so the numbers on the dashboard agree with each other: a delivery is "delivered" when status === 'delivered' and it has a deliveredTime; diff = deliveredTime - scheduledTime in whole minutes; early = more than 180 min before the scheduled time, late = after it, anything else on time. Deliveries that are not delivered yet have no timing ("unknown") and are kept out of the rate. [L1–8](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryTimingHistory.js#L1-L8)
- range match + optional record filters. \`skip\` lets the filter-option query ignore the dimension being listed. [L81–82](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryTimingHistory.js#L81-L82)
- Per-day counts, per-hour counts (single-day ranges only), lateness stats and the zone / driver / status options available in the range. [L121–122](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryTimingHistory.js#L121-L122)
- \[example omitted\] records behind the table, a chart segment or an export. bucket: optional { hour } narrows to one scheduled Dubai hour. [L219–220](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/deliveryTimingHistory.js#L219-L220)

### server/services/driverKpiService.js

- Monthly driver scorecard: On-Time Delivery Rate, Average Delay, Delivery Update (status-compliance) Rate, and a weighted composite score. Recomputed from THIS CALENDAR MONTH's deliveries only — the 1st of the month through "now", in the local business timezone (LOCAL\_TIMEZONE\_OFFSET\_MINUTES / BUSINESS\_TZ\_OFFSET\_MINUTES) — so the numbers reset to a clean slate every month instead of averaging in years of history. \`jobs/recalculateDriverKpis.js\` also recomputes every driver once at local midnight, so the reset to a new month is visible immediately even before that driver's first delivery of it. \[example omitted\] Rate (%)  = onTime / totalAssigned \* 100 \[example omitted\] Delay (min) = sum(delay minutes) / count(LATE deliveries only) — on-time deliveries are excluded from this average entirely (not averaged in as 0), so a good day never dilutes how bad a late one actually was. Update Rate (%) = deliveries with a logged outcome / totalAssigned \* 100 (delivered / completed / collected / failed count as "logged"; still pending/assigned/on\_route/picked\_up do not, even once their scheduled time has passed) Driver Score  = w1\*\[example omitted\]% + w2\*\[example omitted\]% - w3\*\[example omitted\], clamped 0-100 A delivery counts as "on time" when it's delivered at or before its scheduled time, or within DRIVER\_KPI\_GRACE\_MINUTES of it. [L4–26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverKpiService.js#L4-L26)
- Start of the current calendar month in local time (as a UTC instant), plus "now" as the other edge of the month-to-date window, and the 'YYYY-MM' label these numbers reflect. [L40–42](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverKpiService.js#L40-L42)
- Everything assigned to this driver, due (scheduled) so far this month. A delivery scheduled later today or later this month hasn't happened yet, so it doesn't count against the driver until its own time comes — this is what makes the scorecard grow day by day through the month. [L55–58](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverKpiService.js#L55-L58)
- never actually completed — not on-time, not late, no delay to measure [L75](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverKpiService.js#L75)
- accuracyRate / avgLateTime are the pre-existing field names the UI already reads (Drivers.js, DriverDetail.js) — kept so no front-end change is required; they now hold the \[example omitted\] rate and average delay computed under this month-to-date formula instead of the old all-time one. [L98–102](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverKpiService.js#L98-L102)
- Recompute every driver's scorecard — used by the daily midnight job so a new month (or a day with no completed deliveries) still shows fresh month-to-date numbers instead of stale ones from whenever a driver last happened to complete a delivery. [L118–121](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverKpiService.js#L118-L121)

### server/services/driverScheduleVisibility.js

- An unfinished collection keeps its booking date but remains actionable after midnight. [L3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverScheduleVisibility.js#L3)

### server/services/matterDeliveryComparison.js

- Read-only comparison. A current Matter snapshot cannot establish a future or historical effective address/window, nor invalidate a dispatcher correction. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryComparison.js#L1-L2)

### server/services/matterDeliveryImportService.js

- Only pending/assigned work today or later can receive a name refresh. [L14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L14)
- The linked implementation records the private input or verification contract for this operation. Its literal example is omitted here. [L17–25](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L17-L25)
- "By 6 AM" — used only if delivery\_window is missing/unparseable. [L29](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L29)
- Matter's delivery\_window label is "By N AM" (verified live against every window id 1-8 on 2026-09-22: 3 AM through 10 AM, one hour apart) — a simple regex is more resilient to a label wording tweak than hardcoding the id-&gt;hour map. [L31–34](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L31-L34)
- "YYYY-MM-\[example omitted\]" (business-local calendar date) + an hour -&gt; the UTC instant for that local wall-clock time, same convention scheduledTime uses throughout the app (see routes/deliveries.js's normalizeScheduledTimeInput). [L50–52](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L50-L52)
- Matter's \`area\` field is usually \[example omitted\], but has been observed live (2026-10-15, \[example omitted\] sub 498/1239 and \[example omitted\] Cooper sub 542) to come back in \[example omitted\] script for some addresses — the same street/building record, same coordinates, just localized differently on Matter's side. Taking it as-is leaked \[example omitted\] text into both the driver-facing address line and the dispatcher's zone filter. \`street\`/\`additional\_details\` usually still carry an \[example omitted\] place name alongside the \[example omitted\] (e.g. "... - \[example omitted\] Village Triangle - \[example omitted\] - ..."), so keyword-detecting against those is the fallback instead of ever displaying the raw \[example omitted\]. [L59–67](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L59-L67)
- Owner (2026-09-22): "the delivery address ... need to be not one line as before but changed to field: label, emirate, area, building, unit, floor, status" — addressDetails now carries every one of those as its own field (see models/Delivery.js). This still builds a single readable line too (kept in \`address\`) since the rest of the app — the dispatcher table's Location column, the driver app's address banner, map popups — reads that one flat string; nothing there assembles addressDetails into a line on its own, so dropping it would leave those views blank for every Matter-imported delivery. [L76–84](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L76-L84)
- One proposal shape for new imports and read-only comparisons. No writes. [L91](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L91)
- Matter's id for this saved address — the stable identity pin corrections key on (see Delivery.addressId). [L135–136](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L135-L136)
- Imports every subscription with an active delivery on dateKey ("YYYY-MM-\[example omitted\]") as a real Delivery document. Idempotent — safe to re-run for the same date (already-imported subscriptions are skipped, matched by matterSubscriptionId + that day's bounds, not exact scheduledTime, so a dispatcher hand-editing the time afterward doesn't cause a re-run to insert a duplicate). Also skips a subscription entirely if that CUSTOMER already has ANY delivery that day from another source (manual entry, CSV import, etc.) — not just one this job created. Found via real data (2026-09-22, \[example omitted\] / subscription 2830): plenty of customers already have today's delivery tracked the existing way, and checking only matterSubscriptionId would have created a genuine duplicate delivery for every one of them — a real duplicate driver stop, not just a harmless double DB row. [L141–156](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L141-L156)
- A name changed (or was fixed) in Matter after the delivery was imported — keep the sheet in step, unless the delivery is finished. [L195–196](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L195-L196)
- Owner (2026-10-11): "use only the location that have current from matter api." selectBestAddress (matterApiService.js) falls back to a "most complete"/primary address when no saved address is flagged current\_delivery\_address — fine for contact-list exports, not for where a driver actually goes, so address\_detail alone isn't trusted here. BUT (owner, 2026-10-11, after \[example omitted\]/\[example omitted\]/\[example omitted\] de \[example omitted\]'s real Monday deliveries got silently skipped): requiring the flag outright turned out too strict — current\_delivery\_address just isn't reliably set in Matter even for ordinary active customers. The actual goal is "never guess between multiple candidates," not "require the flag" — so a subscription with exactly ONE active address is unambiguous and safe to use even unflagged; only skip when there's genuine ambiguity (0 or 2+ active addresses with none marked current). Checked before customer resolution so a skipped subscription doesn't still leave behind a newly-created Customer record. [L213–228](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L213-L228)
- A pre-existing customer may already have today's delivery tracked the existing (non-Matter) way — skip rather than double it up. [L260–261](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L260-L261)
- Best effort from the already verified local Matter capture. Import and driver operation must never depend on financial API availability. [L296–297](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.js#L296-L297)

### server/services/matterDeliveryImportService.test.js

- Run with: npm test (node --test) from server/. Pure-function coverage for the Matter delivery import job (owner, 2026-09-22): parsing Matter's "By N AM" delivery\_window label into an hour, and converting a business-local date + hour into the UTC instant scheduledTime uses. The DB-writing half (importMatterDeliveriesForDate) needs a live Matter API + DB and was verified manually against one real subscription (see the plan doc), not covered here. [L1–7](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.test.js#L1-L7)
- 2026-09-23 06:00 Dubai time = 2026-09-23 02:00 UTC. [L31](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.test.js#L31)
- 2026-09-23 00:00 Dubai time = 2026-09-22 20:00 UTC. [L37](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryImportService.test.js#L37)

### server/services/matterDeliveryInsert.js

- Explicitly await the unique index even when production autoIndex is off. Historical/manual rows without a key are excluded; no backfill is needed. [L8–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryInsert.js#L8-L9)
- A replacement worker may have inserted after our read/lease check. A renewal can change subscription ID while still being the same stop. [L25–26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryInsert.js#L25-L26)

### server/services/matterDeliveryInsert.test.js

- Emulate the unique index at MongoDB's insert boundary, not the earlier eligibility lookup/lease check (both workers have already passed those). [L34–35](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryInsert.test.js#L34-L35)

### server/services/matterDeliveryStandardization.js

- Past schedules cannot prove a historical window. Owner explicitly approved replacing completed records with CURRENT Matter values on 2026-10-21. [L13–14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryStandardization.js#L13-L14)
- Only names and windows come from Matter here. Internal profiles supply the permanent identity link, never a fallback name, time, or meal configuration. [L39–40](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryStandardization.js#L39-L40)
- A concurrent completion or dispatcher edit must not be overwritten. [L103](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryStandardization.js#L103)
- Coalesce tabs and brief reloads, including when Redis is unavailable. [L115](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/matterDeliveryStandardization.js#L115)

### server/services/retainedVehiclePlayback.js

- The writer keys each Dubai day's cache with the UTC date of its start. [L100](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/retainedVehiclePlayback.js#L100)

### server/tests/deliveryEvidence.browser.cjs

- Handset fixes arrive separately from photo coordinates, capture time and server receipt. [L54](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/deliveryEvidence.browser.cjs#L54)
- Render the built app offline, using its fallback fonts. Never contact a provider. [L132](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/tests/deliveryEvidence.browser.cjs#L132)

### server/utils/matterCoreDelivery.js

- Owner (2026-10-23): a Matter Core customer delivered only on Monday, Wednesday and Friday gets a DOUBLE delivery on Monday (covering Monday + Tuesday) and on Wednesday (covering Wednesday + Thursday); Friday stays a single delivery. Prefer Matter's explicit double-delivery dates. For older API responses without food-day flags, infer a double day only when the customer's Matter delivery dates for that week are exactly that pattern: deliveries on Mon, Wed and Fri and none on Tue or Thu. A customer who is normally delivered every day but has one day paused is therefore never mistaken for it. Pure function — client/src/utils/kitchenListCalculations.js carries the same rule (the client can't import from server/), keep the two in step. [L1–13](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/matterCoreDelivery.js#L1-L13)
- Matter's explicit dated food-day flags cover midweek starts and pauses. null/undefined retains the old pattern only for APIs without those flags. [L17–18](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/matterCoreDelivery.js#L17-L18)

### server/utils/matterCoreDelivery.test.js

- Thursday still delivered [L34](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/utils/matterCoreDelivery.test.js#L34)
