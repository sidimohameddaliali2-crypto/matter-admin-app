# Driver audit evidence and resource limits

Keep the original evidence, the report derived from it and the publication receipt independently identifiable. Reuse archived bytes only when the stored identity and digest match. Polling a report or renewing a worker lease does not establish that new delivery evidence arrived.

A stalled job may continue using the host after a timer expires. The fixed-host admission code shares slots across readers and releases them on completion. Separate evidence and execution records allow a report to be replayed without rewriting its history.

## Decisions by source

The linked lines identify the implementation at the audit revision. Consecutive comments that explain one choice are recorded together. Identifying examples have been omitted where necessary.

### server/scripts/driverAuditHostedBootstrap.js

- This receipt binds original API metadata bytes supplied by the provisioning operator. Offline validation does not authenticate their live GitHub origin or make an environment/secret change, qualify Linux, or enroll a worker. [L40–42](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditHostedBootstrap.js#L40-L42)

### server/scripts/driverAuditHostedIndexStage.js

- The injectable clock and backend are only fixture boundaries. The CLI uses the real time, metered Supabase backend and authenticated private input. [L152–153](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditHostedIndexStage.js#L152-L153)
- Reserve room for both directions, fixed request accounting and the final state readback. All actual remote requests use ordinary admission below. [L193–194](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditHostedIndexStage.js#L193-L194)

### server/scripts/driverAuditHostedWorkerBootstrap.js

- Job owns its disposable, owner-private working directory. [L353](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditHostedWorkerBootstrap.js#L353)

### server/scripts/driverAuditMongoMigrate.js

- Previously received objects were already hash-read back by the immutable native writer. Staging checks references and chunk presence without another complete payload scan. It cannot mint a byte-verification or activation proof. [L71–73](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditMongoMigrate.js#L71-L73)
- This inventory proves only its declared objects. It cannot certify that every historical photo, GPS window and review-snapshot dependency was included. Never mint an activation parity receipt from this partial check. [L293–295](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditMongoMigrate.js#L293-L295)

### server/scripts/driverAuditNativeTransfer.js

- Control inputs must be stageable before preparing the hybrid connection. Archive payloads must never silently fill the app's small database instead. [L18–19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditNativeTransfer.js#L18-L19)

### server/scripts/driverAuditSelectReceipts.js

- Run beside the recovery backup. Only the small compressed selected output and its pinned proof need to be transferred to the app host. [L13–14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSelectReceipts.js#L13-L14)
- Link is exclusive and atomic. Existing evidence is never overwritten. [L52](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSelectReceipts.js#L52)

### server/scripts/driverAuditSource.js

- Keep the OS lock until this memory-heavy child has exited. [L70](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSource.js#L70)

### server/scripts/driverAuditSourceQualify.js

- The parent performs only budgeted, content-addressed archive reads. [L220](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSourceQualify.js#L220)
- The sync process must be real and online for the existing \[example omitted\]/\[example omitted\] checks, while its build/publication work stays queued behind this actual source lease. The private token is never supplied to lifecycle callbacks or JSON. [L289–291](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSourceQualify.js#L289-L291)
- Persistent handlers also protect startup and repeated interruption during cleanup. Remove only these handlers after observed stop AND lock release. [L301–302](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSourceQualify.js#L301-L302)
- A failed pause/inspection must not release admission to the queued worker. Cancellation ends qualification, but never cancels this stop. [L319–320](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSourceQualify.js#L319-L320)
- Inspect below, then retry the durable pause. [L323](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSourceQualify.js#L323)
- Retain admission while a process is online or inspection fails. [L325](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSourceQualify.js#L325)
- Existing online host-verification callbacks may share the safe lifecycle, but receive no capability to bypass qualification's nested heavy admission. [L335–336](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSourceQualify.js#L335-L336)
- The archive-backed builder accepts an omitted local immutable chunk. Its independent, verified object reader uses the original as a cache. [L415–416](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSourceQualify.js#L415-L416)

### server/scripts/driverAuditSync.js

- A swap pins the pre-provenance recipe explicitly, or uses null when the original inputs cannot be attributed with evidence. [L101–102](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSync.js#L101-L102)
- The pinned source checks every local object's content hash and size. [L263](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSync.js#L263)

### server/scripts/qualifyGpsRecovery.mjs

- Explicit, synthetic qualification only. Never loads application environment or startup. Supply an absolute path to a separately installed mongodb-memory-server/index.js. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/qualifyGpsRecovery.mjs#L1-L2)
- Independent originals survive in the test process, never reconstructed from backup. [L37](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/qualifyGpsRecovery.mjs#L37)
- not capture-row indexes [L55](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/qualifyGpsRecovery.mjs#L55)
- newly spawned loopback-only database [L123](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/qualifyGpsRecovery.mjs#L123)
- The tooling resolves stop on process exit, before Windows closes its pipes. Await old child close events so they cannot reject the next start listeners. [L155–156](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/qualifyGpsRecovery.mjs#L155-L156)
- This referenced deadline also keeps Node alive after tooling unrefs children. [L161](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/qualifyGpsRecovery.mjs#L161)
- Negative controls are in-memory only; intact restored evidence is not changed. [L198](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/qualifyGpsRecovery.mjs#L198)
- All process handles below belong to this harness. Never read a production \[example omitted\], accept a remote URI, or change another database's replica configuration. [L229–230](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/qualifyGpsRecovery.mjs#L229-L230)
- This library retains a stopped \[example omitted\] handle after an external kill. Clear only that confirmed-dead harness-owned handle so normal cleanup can remove its temporary data directory without touching any running process. [L277–279](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/qualifyGpsRecovery.mjs#L277-L279)

### server/services/customerServiceHostedReportRead.js

- Temporary local recovery reader through the already authorized reporting app. The caller must first enforce local staff access and the frozen resource allowlist. [L3–4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceHostedReportRead.js#L3-L4)

### server/services/driverAuditAuth.js

- A pre-upgrade session cannot serve evidence through an older offline worker. [L3](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditAuth.js#L3)

### server/services/driverAuditBuilderTransition.js

- Caller holds both deployment and worker locks and has drained the direct stage. [L35](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditBuilderTransition.js#L35)

### server/services/driverAuditCollectorReadCache.js

- A corrupt oversized disposable file can be replaced, but is never read. [L56](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditCollectorReadCache.js#L56)
- Use the SAME SQLite OS exclusion as the immutable archive cache. A short transaction needs no \[example omitted\] receipt; finally always releases it on \[example omitted\] failure. [L100–101](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditCollectorReadCache.js#L100-L101)
- The immutable body uses the existing shared SHA.gz cache format and mutex. Its single pointer is disposable metadata, never an authority or stale fallback. [L237–238](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditCollectorReadCache.js#L237-L238)
- Cache admission never changes a completed RPC. [L271](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditCollectorReadCache.js#L271)

### server/services/driverAuditCollectorReadCache.test.js

- The real managed archive writer explicitly creates this file privately before acquiring its shared OS lock; the generic worker helper does not. [L148–149](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditCollectorReadCache.test.js#L148-L149)

### server/services/driverAuditDataBackend.js

- Same-database reads have no Supabase transfer. Keep the bounded readers but avoid creating financial ledger writes for these local reads. [L12–13](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDataBackend.js#L12-L13)
- Sidi-hosted reporting explicitly keeps the existing Supabase data. An inherited setting from the parked migration must not open MongoDB. [L22–23](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDataBackend.js#L22-L23)
- CLI workers use the same MongoDB setting as the app. It stays out of the recovered source environment and private runtime bundle. [L68–69](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDataBackend.js#L68-L69)

### server/services/driverAuditDeliveryCaseProjection.js

- The source reader has already bound each selected window to its immutable GPS namespace. Open only those exact source files, hash both originals, and preserve the two clocks separately. [L121–122](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDeliveryCaseProjection.js#L121-L122)
- Keep an established stop only while both original member bindings and clocks remain exact. A different pair or arrangement requires joint review. [L292–293](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDeliveryCaseProjection.js#L292-L293)
- Project one selected case. All source and retained reads are exact case references; the full report builder and compatibility publisher are never run. [L376–377](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDeliveryCaseProjection.js#L376-L377)

### server/services/driverAuditDeliveryChanges.js

- A reused image has no fresh download clock. Bind it to the original collector receipt time without changing the recorded proof timestamp. [L221–222](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDeliveryChanges.js#L221-L222)
- The rolling raw GPS receipt and the last delivery capture are separate from the durable case identity. Expiring a receipt cannot erase evidence. [L228–229](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDeliveryChanges.js#L228-L229)
- These are date directories and sparse source hashes. Opening a report case to decide if it changed would re-read the evidence for every case. [L267–268](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDeliveryChanges.js#L267-L268)
- A saved incremental case has already passed admission, even when its first publication had no bound raw GPS windows. Its first verified window can be staged through the normal case and evidence checks. [L291–293](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDeliveryChanges.js#L291-L293)
- A verified capture can arrive independently of the assessed row. Compare with the visible case's actual binding so a rolling receipt or retry cannot overwrite or rebuild a photo the report already has. [L303–305](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDeliveryChanges.js#L303-L305)

### server/services/driverAuditDeliveryPublish.js

- Nearby rows are read-only context for a selected case. The slot never calls the complete report builder or changes a neighbor's saved presentation. [L54–55](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDeliveryPublish.js#L54-L55)
- Keep only the active day resident. Immutable archive/cache identities provide reuse if a subsequent slot opens this date. [L79–80](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDeliveryPublish.js#L79-L80)
- The morning decision only uses key membership. The noon decision must compare with each case's last published inputs, including the frozen base. [L157–158](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditDeliveryPublish.js#L157-L158)

### server/services/driverAuditFixedHostBudget.js

- Admission for the fixed server, independent of the preserved Vercel money ledgers. All pools on one backend share slots. The source supervisor's heavy work lock and child timeout provide the cross-process and execution bounds. An unfinished slot is never recycled on a timer: that work may still run. [L9–12](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditFixedHostBudget.js#L9-L12)

### server/services/driverAuditGarbageCollection.js

- A conditional write to the lock and head gives MongoDB a write conflict if a concurrent operator changes either record during this transaction. [L126–127](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditGarbageCollection.js#L126-L127)

### server/services/driverAuditHeavyWork.js

- Queue changes use the short guard lock. The long OS-backed lock belongs to the process doing the work, and process death releases it automatically. [L54–55](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditHeavyWork.js#L54-L55)

### server/services/driverAuditHostedCache.js

- Never export mutable pointers, locks, credentials or temporary files. [L84](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditHostedCache.js#L84)
- write receives bytes for a public encrypted artifact, never an encryption key, local path, mutable pointer or credential. The caller owns durable transport. [L132–133](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditHostedCache.js#L132-L133)
- Preserve the original invalid transport cause. [L191](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditHostedCache.js#L191)
- All frames and the authenticated scope binding must complete before any new file is linked into the cache. Existing files are hash-checked and never replaced. [L196–197](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditHostedCache.js#L196-L197)

### server/services/driverAuditHostedSlots.js

- Use the shared report database to claim a calendar slot before an ephemeral runner can open the delivery/GPS/photo source. A crashed owner does not make the same paid or published work eligible again. Noon remains a new slot. [L26–28](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditHostedSlots.js#L26-L28)

### server/services/driverAuditHttp.js

- Keep the application's existing staff account, activation and report permission checks. This process never opens a user or reporting database. [L13–14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditHttp.js#L13-L14)
- /auth/me runs the original protect middleware, which rejects deactivated accounts before its success response. It returns effective permissions. [L36–37](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditHttp.js#L36-L37)

### server/services/driverAuditIntegration.js

- Disabled by default. No new source collector, model worker, timer, migration, or operational database write is started by mounting this middleware. [L27–28](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditIntegration.js#L27-L28)
- This selection applies only to staff routes. The scheduled worker owns a separate environment and the business app keeps its operational store. [L42–43](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditIntegration.js#L42-L43)
- Lazy evidence reads on the published handler retain the normal fallback. [L100](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditIntegration.js#L100)
- The existing audit client probes its session before enabling review/maps. Staff identity stays with this app; never invoke the Supabase login flow. [L159–160](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditIntegration.js#L159-L160)
- Existing generations stay available while imports are in flight. In particular, saving a review must never join a slow source transfer. [L186–187](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditIntegration.js#L186-L187)

### server/services/driverAuditLightArchive.js

- A changed report publishes a tiny generation index. Identical date pages use the exact references already admitted by the previous publication. [L233–234](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightArchive.js#L233-L234)
- Attach the one-time lookup to a previously staged view without rewriting a date, evidence page, or original report. Each new object is verified. [L366–367](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightArchive.js#L366-L367)

### server/services/driverAuditLightBuild.js

- Runs in the publisher or controlled backfill. The live reader receives only the resulting immutable date index and the pages opened by staff. [L16–17](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightBuild.js#L16-L17)

### server/services/driverAuditLightPhotoSuggestions.js

- The original queues can be tens of megabytes. During the one-time index build, keep only lookups for the original active scope. Result bodies stay in their existing immutable inventory and are read only when needed. [L23–25](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightPhotoSuggestions.js#L23-L25)
- Only fields used to check the original photo binding are needed. [L41](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightPhotoSuggestions.js#L41)
- The first read reuses the shared on-disk collector cache. Later checks ask for a body only when its Supabase revision has changed. [L107–108](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightPhotoSuggestions.js#L107-L108)
- A delivery added to an already graded day can still have its own suggestion. The saved detail carries the original cohort marker. [L132–133](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightPhotoSuggestions.js#L132-L133)
- The compact lookup and these receipt maps were bound to the same immutable inventory when the index was built. [L143–144](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightPhotoSuggestions.js#L143-L144)
- A saved legacy suggestion remains visible as historical evidence. Staff decisions take priority over later automated results. [L199–200](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightPhotoSuggestions.js#L199-L200)

### server/services/driverAuditLightPolicy.js

- Build-time only: the existing preview wrappers evaluate the full frozen population together, including same-day peers and owner arrangements. Staff reads receive the per-case result, never the complete GPS or policy index. [L20–22](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightPolicy.js#L20-L22)
- GPS has its separately verified per-case representation. All other original policy fields, including availability and accepted decisions, remain intact in this compact overlay. [L68–70](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightPolicy.js#L68-L70)
- Flat union matches the original finding validator; these are evaluated finding identities, not replacements for the saved review issue ID. [L74–75](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightPolicy.js#L74-L75)

### server/services/driverAuditLightProjection.js

- Only transforms already verified immutable inputs. It performs no IO, chooses no authority and never treats an unresolved history or review input as empty. [L72–73](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightProjection.js#L72-L73)

### server/services/driverAuditLightReader.js

- An exact retry of a committed event does not call compareAndSwap. New replies recheck the current evidence just before the journal write. [L150–151](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightReader.js#L150-L151)

### server/services/driverAuditLightReviews.js

- Filtering is only a response projection. The original complete journal is read and committed by the unchanged hosted review implementation. [L18–19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightReviews.js#L18-L19)
- The caller supplies a hash-verified resolver, including retained older snapshots. A date filter never substitutes for this original identity. [L51–52](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightReviews.js#L51-L52)
- recordKey selects the immutable context only; the unchanged canonical request/event/\[example omitted\] must never acquire an additional input field. [L87–88](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLightReviews.js#L87-L88)

### server/services/driverAuditLiveImport.js

- Unknown keys stay protected. Acceptance-named namespaces contain genuine review and household history, so a namespace is never a technical category. [L40–41](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLiveImport.js#L40-L41)
- Only bounded control metadata is read here. Current evidence and archived reports are preserved independently; their rows are never a selection filter. [L81–82](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLiveImport.js#L81-L82)
- Package inventories use the same bounded contract as qualification; small control receipts keep their separate one MiB limit. [L135–136](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLiveImport.js#L135-L136)
- Use the same complete seed schema as direct import; this reads no evidence bytes and never stages or activates a package. [L177–178](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLiveImport.js#L177-L178)
- A local accepted candidate can precede bundle preparation/publication. Protect it alongside both Mongo serving roots, without rewriting either. [L308–309](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditLiveImport.js#L308-L309)

### server/services/driverAuditMongoArchive.js

- This archive owns its evidence independently of the disposable serving replica. Every reference names immutable bytes. A caller transaction can atomically commit a new state pointer and its new chunks together. [L15–17](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditMongoArchive.js#L15-L17)
- This path is only called outside canonical state transactions. Protected state/history still use the unchanged Mongo chunk readBytes protocol. [L149–150](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditMongoArchive.js#L149-L150)
- Pin the owned destination before any external I/O. Upload/readback is deliberately outside the metadata transaction and cannot publish state. [L186–187](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditMongoArchive.js#L186-L187)

### server/services/driverAuditMongoImport.js

- Staging keeps original keys, revisions and receipts. \[example omitted\] a verified item reads it back. A differing revision or payload requires a fresh import. [L25–26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditMongoImport.js#L25-L26)
- A writer touching this gate conflicts with a concurrent activation. [L67](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditMongoImport.js#L67)

### server/services/driverAuditMongoRpc.js

- Existing photo receipts validate this exact PostgreSQL jsonb array text. [L60](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditMongoRpc.js#L60)
- Concurrent first inserts can collide before MongoDB labels a retry. [L122](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditMongoRpc.js#L122)
- A staged import proof describes exact saved heads. A new state commit must invalidate that proof and conflict with a concurrent activation. [L175–176](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditMongoRpc.js#L175-L176)

### server/services/driverAuditMongoRpc.test.js

- These signatures were independently read from the restored PostgreSQL functions. [L64](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditMongoRpc.test.js#L64)

### server/services/driverAuditMongoText.js

- Keep publication revisions addressable, but share unchanged byte ranges even when a small insertion moves their positions. No JSON reserialization occurs. [L12–13](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditMongoText.js#L12-L13)
- Historical receipts often repeat a large checkpoint. Compress a bounded group together so the original text stays recoverable without another full compressed copy per update. \[example omitted\] name original \[example omitted\]-8 bytes, not characters. [L41–43](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditMongoText.js#L41-L43)
- One most-recent pack is enough for sequential receipt history reads. Keep transactional reads fresh and bound retained decoded memory to 8 MiB. [L71–72](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditMongoText.js#L71-L72)

### server/services/driverAuditNativeObjectStore.js

- A hint never alters an existing upload. Unsupported URLs simply continue through the ordinary exact-byte private archive path. [L62–63](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditNativeObjectStore.js#L62-L63)

### server/services/driverAuditOffHostWorker.test.js

- Only the external runner boundary is replaced here. \[example omitted\] CLI parsing, complete source/config verification and enrollment reads run in the child; the actual scheduler/build/\[example omitted\] path has separate service fixtures. [L53–55](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditOffHostWorker.test.js#L53-L55)

### server/services/driverAuditOriginalSourceLineage.js

- The original builder's source identity algorithm, independently checked against the original receipt and its restored backup. This file is unchanged in the managed-cache builder. A different algorithm needs explicit review. [L8–10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditOriginalSourceLineage.js#L8-L10)
- This proves only which ORIGINAL SOURCE RECEIPT must survive selection. It explicitly does not recover or verify an absent temporary rendered workspace. [L40–41](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditOriginalSourceLineage.js#L40-L41)
- The existing atomic builder transition may be interrupted after retaining the old directory and before installing the replacement. Only that exact retained builder may supply the unchanged source-basis algorithm. A present corrupt or symlinked canonical builder never gets a fallback. [L50–53](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditOriginalSourceLineage.js#L50-L53)

### server/services/driverAuditPhotoRecovery.js

- The existing raw transport is already metered and performs immutable no-upsert writes followed by full-byte readback. Use the original photo key, including its historical .gz suffix; those image bytes are not re-encoded. [L61–63](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditPhotoRecovery.js#L61-L63)
- The existing alias reader may try its prior archive fallback only on positively missing bytes, never on permission, quota or integrity errors. [L96–97](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditPhotoRecovery.js#L96-L97)

### server/services/driverAuditPollProgress.js

- Only scheduling and retry metadata belongs here. Evidence and its source clocks remain in the immutable archive and protected collector publication. [L3–4](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditPollProgress.js#L3-L4)
- Store only the typed JSON itself; duplicate properties must not hide raw evidence in bytes that JSON.parse would silently discard. [L120–121](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditPollProgress.js#L120-L121)

### server/services/driverAuditReadCache.js

- Compatible with the source/builder SHA.gz cache. These files are disposable copies; native evidence and caller transactions never pass through this writer. [L25–26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditReadCache.js#L25-L26)
- Refuse to open somebody else's file or follow a pre-existing symlink. [L63](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditReadCache.js#L63)
- The OS lock is released on process death. Contention skips this cache write; it never waits for the source/builder heavy-work admission lock. [L72–73](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditReadCache.js#L72-L73)
- Unknown files count against the byte bound but are never removed. An unknown directory prevents a bounded write without traversing it. [L84–85](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditReadCache.js#L84-L85)
- Recheck under the shared lock; another process may have added files. [L115](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditReadCache.js#L115)
- Only committed immutable object reads are cached. In particular putBytes, readBytes, capacity writes, and session-bearing reads retain native semantics. [L184–185](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditReadCache.js#L184-L185)
- Independent cancellation and transactions must not join another call. [L232](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditReadCache.js#L232)

### server/services/driverAuditReaderProxy.js

- Keep report decoding and rendering outside the business API's event loop. The worker only listens on loopback, and only the parent holds its ingress key. [L40–41](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditReaderProxy.js#L40-L41)
- \[example omitted\] can disconnect while the reader is still draining requests. Keep ownership until the OS reports that its process actually exited. [L58–59](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditReaderProxy.js#L58-L59)

### server/services/driverAuditReplica.js

- Only these three dedicated collections are writable. Original business collections and appended reporting history are never updated or deleted. [L5–6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditReplica.js#L5-L6)
- Ambiguous writes retain their allowance reservation; an exact retry reuses it. [L29](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditReplica.js#L29)

### server/services/driverAuditReviewContexts.js

- This small index points at original evidence named by human reviews, so a newer publication cannot strand an older saved response or its photo context. [L32–33](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditReviewContexts.js#L32-L33)
- Check the complete plan before committing immutable index entries. [L75](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditReviewContexts.js#L75)

### server/services/driverAuditSource.js

- The private source environment is the qualified identity. An inherited app alias must not select another credential inside this child. [L173–174](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSource.js#L173-L174)
- Runtime configuration contains source credentials only. Node loader and process options remain controlled by the app's supervised runner. [L250–251](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSource.js#L250-L251)
- Canonical function-only catalogs bind both real transitions independently of observation clocks, JSON key order and unrelated source metadata. [L309–310](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSource.js#L309-L310)
- Supabase stays writable. This closes only the reviewed old hosting budget admission path; it is deliberately distinct from the native mutation fence. [L387–388](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSource.js#L387-L388)
- This mode proves closure of the audited legacy reporting admissions. It does not claim cron processes stopped or revoke shared raw Storage/Gateway keys. [L653–654](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSource.js#L653-L654)
- Do not inherit app secrets, NODE\_OPTIONS or the operator's environment. [L859](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSource.js#L859)

### server/services/driverAuditSource.test.js

- Quiet evidence ended at 04:05:30. The release remains valid until 04:40. [L822](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSource.test.js#L822)
- Restart verification deliberately uses the recorded activation instant. [L826](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSource.test.js#L826)
- The restored count is the authority; the validator does not hardcode five. [L849](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSource.test.js#L849)

### server/services/driverAuditSpacesArchive.js

- Tag/size filters may still match a referenced photo. A narrower selector never proves that expiration cannot remove one of the original uploads. [L27–28](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSpacesArchive.js#L27-L28)
- Always observe an already-created promise, including a synchronous abort in iterator.next(). Otherwise a late stream rejection could escape cancellation. [L130–131](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSpacesArchive.js#L130-L131)
- A prior interrupted test may have left only this exact non-customer alternate. It is the sole path where restoring owned bytes is legal. [L293–294](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSpacesArchive.js#L293-L294)
- If this succeeds, the provider ignored the condition. Restore only our fixed, non-customer sentinel; evidence keys have no overwrite route. [L312–313](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSpacesArchive.js#L312-L313)
- Own the admitted bytes: a caller cannot mutate its Buffer during I/O. [L405](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSpacesArchive.js#L405)
- A missing/mutated/unverifiable current upload cannot represent historical bytes. Preserve the supplied original privately. [L427–428](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSpacesArchive.js#L427-L428)
- Every permitted producer for this content-addressed key has exactly these bytes. On providers without conditional PUT, concurrent absent writes are therefore identical; present corrupt bytes are never overwritten. The probe records which contract the provider supports. [L438–441](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSpacesArchive.js#L438-L441)

### server/services/driverAuditSupabaseAppBackend.js

- The HTTP meter owns durable byte/concurrency admission below the cache. These outer reader adapters must not create Vercel financial receipts or charge a verified disk-cache hit as another remote transfer. [L19–21](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseAppBackend.js#L19-L21)

### server/services/driverAuditSupabaseAppProgress.test.js

- macOS's per-user temporary directory exceeds PostgreSQL's socket-path bound. [L37](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseAppProgress.test.js#L37)

### server/services/driverAuditSupabaseArchive.js

- Existing Supabase objects stay untouched. Only new, fully verified photo references use the original delivery uploads; no image or archive is copied to \[example omitted\] by this adapter. [L10–12](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseArchive.js#L10-L12)
- Admission of a reference must never make a preserved older Supabase object inaccessible. Only the exact same size/hash can recover it; the immutable reference and original uploads are never changed. [L49–51](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseArchive.js#L49-L51)
- An upload changed before admission cannot represent historical bytes. Preserve the caller's exact original in Supabase instead. [L117–118](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseArchive.js#L117-L118)

### server/services/driverAuditSupabaseReplica.js

- The existing package loader verifies browser/generation and requires every deferred-query/GPS reference to be declared. Read ALL declarations here, including optional files, without retaining their bodies in another map. [L169–171](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseReplica.js#L169-L171)
- Canonical Supabase records, reviews and archive objects remain in place. Only this separate \[example omitted\] document selects the staff-visible, verified package. [L185–186](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseReplica.js#L185-L186)
- The supplied archive is already the shared hash-verified read cache. [L197](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseReplica.js#L197)
- Capture caller metadata before any async work. No caller mutation can change the verified identities between archive checks and the \[example omitted\]. [L248–249](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseReplica.js#L248-L249)

### server/services/driverAuditSupabaseSync.js

- These are the existing Workspace compact-builder limits. Keep this small filesystem guard independent of the legacy replica/retirement dependencies. [L122–123](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseSync.js#L122-L123)
- The injectable backend is a testable service boundary, never a CLI/env hook. The public runner below always opens the explicitly selected Sidi backend. [L131–132](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseSync.js#L131-L132)
- Pointer and capacity responses are small. The larger evidence and review reads below have separate bounds so this check can keep serving on a tight day. [L168–169](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseSync.js#L168-L169)
- This reads already retained originals, never delivery/GPS providers or a model. A valid rendered package cannot relabel its collector origin. [L329–330](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseSync.js#L329-L330)
- Record the slot before any source work. A held worker waiting for admission cannot consume the slot by starting and stopping. [L415–416](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseSync.js#L415-L416)
- Save the exact terminal payload before its one metadata \[example omitted\]. A lost bridge/\[example omitted\] retries this payload, never the source or paid work. [L467–468](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseSync.js#L467-L468)
- A scheduled GitHub trigger may only run its own slot. Manual runs and the daemon can still catch up the latest eligible slot for this day. [L483–484](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseSync.js#L483-L484)
- An idle heartbeat neither reads Supabase nor advances evidence clocks. Any persisted admission belongs to a previous process, not this idle one. [L520–521](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseSync.js#L520-L521)

### server/services/driverAuditSupabaseSync.test.js

- A fictional builder implements the existing four-module boundary. The real public package preparation, dependency closure, \[example omitted\] and OS locks run below. [L27–28](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseSync.test.js#L27-L28)
- A later collector receipt alone does not change the evidence basis. [L319](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseSync.test.js#L319)

### server/services/driverAuditSupabaseTransfer.js

- Conservative framing allowance; not a claim about compressed wire headers. [L11](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseTransfer.js#L11)
- Uncertain counts survive pruning of retry rows, across two retained months. Each admission already consumes at least 8192 bytes of its cap. [L66–67](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseTransfer.js#L66-L67)
- Meter the actual HTTP transport below the immutable disk cache. The control RPC is intentionally unwrapped: its bounded reserve/settle overhead is charged by the database policy, without recursively creating accounting requests. [L76–78](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseTransfer.js#L76-L78)
- A rejected request, cancellation, truncation or failed settlement keeps the full admitted bound. No timeout guesses that bytes were not sent. [L122–123](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSupabaseTransfer.js#L122-L123)

### server/services/driverAuditSync.js

- New evidence may fit even when the pinned candidate cannot be imported. [L56](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSync.js#L56)

### server/services/driverAuditSyncStatus.js

- This current document is shared between machines. It contains one terminal slot outcome, never idle heartbeats or raw delivery/review/photo payloads. Existing \[example omitted\] receipts provide exact lost-ack recovery; no new schema is used. [L68–70](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditSyncStatus.js#L68-L70)

### server/services/driverAuditTechnicalState.js

- Only explicit technical keys enter this store. Its values are independently owned, so pruning a retry never removes an immutable evidence chunk. [L11–12](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditTechnicalState.js#L11-L12)
- Payload, retry receipt and quota are retired in the same transaction. [L59](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditTechnicalState.js#L59)
- The caller has already selected the new head inside this transaction. [L69](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditTechnicalState.js#L69)

### server/services/driverAuditTransferCodec.js

- No record is released to storage before its whole frame authenticates. [L129](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditTransferCodec.js#L129)

### server/services/driverAuditTransferDownload.js

- Pull-only iteration is intentional. Each response is fully drained and closed before yielding, so slow authenticated-frame storage never holds an HTTP GET open. A retry discards only one bounded, not-yet-yielded encrypted range. [L22–24](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditTransferDownload.js#L22-L24)

### server/services/driverAuditTransferSession.js

- The \[example omitted\] adapter can access only this session's newly generated encrypted object. The archive adapter owns immutable native objects, never app deliveries. [L57–58](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditTransferSession.js#L57-L58)
- Check the recipient before creating a remote upload capability. [L83](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditTransferSession.js#L83)
- The only deleted remote object is this session's transient ciphertext. Plain source evidence and original backups are never cleanup targets. [L135–136](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditTransferSession.js#L135-L136)

### server/services/driverAuditTransferSession.test.js

- An earlier failed receive may have already committed immutable originals. [L115](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditTransferSession.test.js#L115)

### server/services/driverAuditWorkspace.js

- The saved-data replay used 1.32 \[example omitted\] of working space. Retain additional room for a larger capture. [L21–22](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspace.js#L21-L22)
- Called only by the single sync writer between builds. Original staging data, the current/previous candidates and all MongoDB-protected generations stay. [L56–57](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspace.js#L56-L57)
- Existing seed metadata still protects an attempt when its config cannot be read. [L97](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspace.js#L97)
- The saved source loader fills this cache only from hash-verified immutable archive objects. A cache miss uses its normal verified archive read. [L139–140](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspace.js#L139-L140)
- Keep exact copies of prior build inputs on disk in a smaller form. Neither the live report nor the active build baseline reads these files. [L149–150](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspace.js#L149-L150)
- The next refresh uses the published server-data as its baseline. Its build scratch is only needed for offline inspection and can be stored losslessly. [L164–165](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspace.js#L164-L165)
- The abandoned retirement inventory is terminal. Preserve the remaining inputs byte for byte, even when their provenance was insufficient for removal. [L174–175](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspace.js#L174-L175)
- A duplicate link is safe to drop even after the original was replaced. [L241](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspace.js#L241)
- Preserve all validation receipts and inputs byte-for-byte in compressed form. Only hash-addressed replicas with an exact archive receipt are removed. [L308–309](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspace.js#L308-L309)

### server/services/driverAuditWorkspaceRetirement.js

- Report workspaces contain the immutable archive chunks as well as generated files. [L19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspaceRetirement.js#L19)
- An interrupted compressor may have left a second link to the same gzip. [L206](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspaceRetirement.js#L206)
- Once the published report and original source are independently restorable, the prior attempt's generated build files are disposable. Retain its pointers, preservation receipt and a compact proof of exactly what was retired. [L276–278](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspaceRetirement.js#L276-L278)
- The sync writer holds both the local worker and MongoDB direct-writer locks. The previous local package can shed verified archive copies. Its source, derived reports, manifest and lineage remain available for later retirement. [L340–342](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspaceRetirement.js#L340-L342)
- Keep descriptor chunks so regular retirement can read the package inventory locally after these copies have been removed. [L365–366](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspaceRetirement.js#L365-L366)
- Archive receipts establish exact original inputs even if the interrupted build never wrote a manifest. [L440](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWorkspaceRetirement.js#L440)

### server/services/driverAuditWriter.js

- No timeout can make a concurrent writer safe. Recovery is limited to an exact lock on this boot and \[example omitted\] namespace after its process demonstrably exited. [L45–46](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/driverAuditWriter.js#L45-L46)

### server/services/fixtures/driverAuditOriginalAutomaticRelease.mjs

- Scheduling receipts and lease revisions are not new evidence. Photo-only and GPS-only arrivals are, even when the delivery report hash has not changed. [L8–9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/fixtures/driverAuditOriginalAutomaticRelease.mjs#L8-L9)
- Local candidate promotion only. This never changes the hosted publication or a review journal. A process crash releases the OS lock; successful candidates and failed attempts remain separately inspectable on disk. [L18–20](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/fixtures/driverAuditOriginalAutomaticRelease.mjs#L18-L20)
- Last operation that exposes this generation: one atomic local rename. [L51](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/fixtures/driverAuditOriginalAutomaticRelease.mjs#L51)
- Logging must not break the retry loop. [L62](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/fixtures/driverAuditOriginalAutomaticRelease.mjs#L62)
