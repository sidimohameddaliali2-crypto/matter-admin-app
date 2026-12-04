# Release and recovery

Publish the client shell only after the immutable HTML and bundle have been served through Nginx. Keep older content-addressed assets available to browsers already running an earlier release. The API package is built from tracked inputs. Release, verification, rollback and report maintenance have distinct entry points.

A successful build alone cannot show which files the public server will return. Preserving the old assets and verifying the new ones before switching the shell makes an interrupted rollout recoverable.

## Decisions by source

The linked lines identify the implementation at the audit revision. Consecutive comments that explain one choice are recorded together. Identifying examples have been omitted where necessary.

### .github/CODEOWNERS

- Owner (2026-10-29): Changes require the owner's approval before production. Enforce with the main branch ruleset: Require review from Code Owners. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/CODEOWNERS#L1-L2)

### .github/scripts/api-gateway.mjs

- Capture and increment synchronously. A switch acknowledgement therefore guarantees no later request can select the former target unnoticed. [L31–32](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-gateway.mjs#L31-L32)
- Never retry a write: a disconnected backend can have an uncertain result. [L43](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-gateway.mjs#L43)

### .github/scripts/api-handoff.mjs

- Traffic and publication are committed before retirement. The job owner is deliberately outside this state machine and must never be restarted here. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-handoff.mjs#L1-L2)
- If rollback cannot be verified, leave both processes running and retain the pending receipt. Do not guess which one gateway currently serves. [L17–18](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-handoff.mjs#L17-L18)
- A drain timeout is not permission to kill an in-flight request. Retain the old web process and block further deploys until its retirement is verified. [L35–36](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-handoff.mjs#L35-L36)

### .github/scripts/api-nginx.test.mjs

- Nginx keeps its client connections; only the gateway target changes. [L17](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-nginx.test.mjs#L17)
- A failed public check can happen after users have reached the candidate. Rollback must drain that candidate too, rather than killing its POST. [L123–124](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-nginx.test.mjs#L123-L124)

### .github/scripts/api-release.mjs

- Preserve old traffic while waiting. [L43](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-release.mjs#L43)
- Never change the job owner's files, environment, PM2 registration or \[example omitted\]. [L113](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-release.mjs#L113)
- The retained report reader can allocate a 1 GiB child heap. Do not cold start its replacement on the earlier 256 MiB assumption. [L129–130](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-release.mjs#L129-L130)

### .github/scripts/api-source.test.mjs

- Read the path selection used by the workflow itself. Archive tracked HEAD, not the working directory: .env, uploads and untracked files cannot enter. [L14–15](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-source.test.mjs#L14-L15)
- All dependencies come from the runner's exact server lockfile, as with a real release npm ci. No source files link back to the live checkout. [L53–54](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-source.test.mjs#L53-L54)
- Check literal module-relative assets in runtime source, not just imports. Private per-host state within server remains a separately shared input. [L77–78](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-source.test.mjs#L77-L78)
- Only the unique temporary extraction directory is removed. [L96](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/api-source.test.mjs#L96)

### .github/scripts/audit-sync-status.mjs

- Build output may have a normal directory mode, inside its owned private attempt. The selected files and the independent receipt directory are still owner-only. [L123–124](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/audit-sync-status.mjs#L123-L124)
- The caller holds the worker and replica writer locks. Only files in the previous published package are eligible, with its manifest and source kept. [L318–319](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/audit-sync-status.mjs#L318-L319)
- This payload is limited to the exact reviewed code-only export. [L647](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/audit-sync-status.mjs#L647)
- Read concurrently with neither the reporting worker nor another recovery. [L1393](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/audit-sync-status.mjs#L1393)
- Keep the exact recovery manifest after a partial local cleanup. [L1417](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/audit-sync-status.mjs#L1417)

### .github/scripts/collection-job-repair.mjs

- This operator is transferred independently of the retained job-owner checkout. [L10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/collection-job-repair.mjs#L10)
- No source, process, routing or environment changes occur before the backup and final recheck. [L109](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/collection-job-repair.mjs#L109)
- This is an explicit operator acknowledgement, not an automated claim that async jobs drained. [L119](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/collection-job-repair.mjs#L119)
- Restart only the captured registration. Never reload all, recreate it, or update its environment. [L125](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/collection-job-repair.mjs#L125)
- Pin startup configuration without ever printing its secrets. [L176](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/collection-job-repair.mjs#L176)
- Never restore the automatic mover on a failed restart or print private runtime data. [L262](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/collection-job-repair.mjs#L262)

### .github/scripts/collection-job-repair.test.mjs

- A shell can exec node directly. [L43](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/collection-job-repair.test.mjs#L43)

### .github/scripts/delivery-evidence-checks.sh

- Run from any working directory in a clean checkout with dependencies installed. [L2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/delivery-evidence-checks.sh#L2)
- Only proceed if this run owns the port and elected its own fresh primary. [L28](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/delivery-evidence-checks.sh#L28)

### .github/scripts/deployment-workflow.test.mjs

- These workflow conditions use only the JS-compatible Actions operators and documented startsWith/contains/fromJSON calls. Evaluate their actual text, rather than a second hardcoded routing implementation. [L24–26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/deployment-workflow.test.mjs#L24-L26)

### .github/scripts/driver-audit-native-activation.mjs

- Dispatch provides public identities only. The host derives all private paths. Adapters are limited to isolated fixture execution, never workflow inputs. [L155–156](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-activation.mjs#L155-L156)
- The base file is not required to be secret, but must be the exact owned regular file whose bytes the settings proposal reviewed. [L241–242](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-activation.mjs#L241-L242)
- After activation, a previous startup may already have published a newer report. Freeze the observed heads for this attempt and retain them; never replace them with pre-activation profile pointers. [L340–342](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-activation.mjs#L340-L342)
- Use the actual durable backend selection during this read-only cycle. In particular, never force Mongo before its authority has been admitted. [L446–447](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-activation.mjs#L446-L447)

### .github/scripts/driver-audit-native-activation.test.mjs

- The source-origin guard must stand on its own when an interrupted local recovery has lost its replayable intent file. [L625–626](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-activation.test.mjs#L625-L626)

### .github/scripts/driver-audit-native-builder.mjs

- This operation never starts a process or invokes the auto-resuming deployment wrapper. Public dispatch supplies identities; every private path is host-derived. [L100–101](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-builder.mjs#L100-L101)

### .github/scripts/driver-audit-native-cleanup.mjs

- All file pointers go first. Every chunk deletion then independently proves that \[example omitted\] remaining native file refers to it. No writes increase data usage. [L158–159](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-cleanup.mjs#L158-L159)
- Atlas may reject updates while over quota. Deletion commits deliberately precede this non-growing refund. A failed refund leaves conservative usage and the exact immutable plan/intent; retry reconciles this same plan only. [L185–187](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-cleanup.mjs#L185-L187)

### .github/scripts/driver-audit-native-database-check.mjs

- This identity deliberately excludes usernames, passwords and all URI options. Only its hash leaves this function; even the sealed evidence has no raw hosts. [L18–19](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-database-check.mjs#L18-L19)
- Match the installed dotenv parser's assignment grammar only to count Mongo definitions. Values always come from dotenv.parse, never from this counter. [L63–64](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-database-check.mjs#L63-L64)
- This operation reads configurations and metadata only. It never replaces an environment value, saves PM2 state, imports models, or changes native authority. [L185–186](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-database-check.mjs#L185-L186)

### .github/scripts/driver-audit-native-handoff.mjs

- Private failure text may contain service details. Only the selected \[example omitted\] recipient can read it; stdout never contains an unsealed exception. [L531–532](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-handoff.mjs#L531-L532)
- The original transfer error is retained independently. [L550](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-handoff.mjs#L550)

### .github/scripts/driver-audit-native-import.mjs

- The CLI's imported readers and validation helpers must be the same reviewed application code as the exact byte-pass entry point. [L68–69](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-import.mjs#L68-L69)
- Import only the tracked deployed verifier, with its content identity in the module URL so a long-lived test/operator cannot reuse another implementation. [L85–86](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-import.mjs#L85-L86)
- An earlier profile or fresh parity pass may already prove this exact immutable physical union. Validate its original code, clock and metadata after validating the new CLI result, then retain its bytes unchanged. [L127–129](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-import.mjs#L127-L129)
- The complete original and replacement code, including the other deployed fixes, must be recoverable from Sidi's own native store before a swap. The transferred delta alone is not an independent maintenance source. [L260–262](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-import.mjs#L260-L262)
- The optional adapters are for isolated fixture tests. Dispatch supplies only reviewed public identities; all private paths/modules come from the host. [L615–616](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-import.mjs#L615-L616)

### .github/scripts/driver-audit-native-object-store.mjs

- Lifecycle is an independently managed bucket setting. A successful object read cannot prove that an enabled expiry rule will retain that object. [L82–83](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-object-store.mjs#L82-L83)
- Tags and size predicates cannot establish retention for every existing or future referenced object. Prefix overlap is therefore conservative. [L121–122](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-object-store.mjs#L121-L122)
- The pinned official provider performs the full GET/SHA readback before returning its frozen reference. Do not repeat that entire read here. [L289–290](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-object-store.mjs#L289-L290)
- Match the read-only diagnostic's credential-free location identity. URI credentials and options never become part of this public control identity. [L419–420](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-object-store.mjs#L419-L420)
- false requires cluster-wide enumeration privilege; true or omitted can silently return only the databases visible to a restricted account. [L454–455](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-object-store.mjs#L454-L455)
- This index covers only disposable staging metadata and bounds the orphan query cost. It contains no evidence payload or permanent per-object log. [L696–697](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-object-store.mjs#L696-L697)

### .github/scripts/driver-audit-native-parity.mjs

- Authentication is deliberately excluded from this nonsecret identity. [L79](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-parity.mjs#L79)
- Only file references and referenced chunk IDs/sizes are read. Document-text chunks outside this immutable object union do not invalidate its attestation. [L98–99](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-parity.mjs#L98-L99)
- Call only around the already-authorized migration CLI verification. This constructor does not execute the CLI or touch the database. Its owner-private result can replace another full archive scan after both metadata captures and the exact code-pinned CLI completion have been independently observed. [L227–230](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-parity.mjs#L227-L230)
- This verifier reads native collections and pinned original files only. It never invokes the migration CLI, initializes collections, updates authority, obtains source data, or treats a partial CLI result as complete closure. [L307–309](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-parity.mjs#L307-L309)
- One bounded index read per collection replaces tens of thousands of serial remote lookups. Every text payload is still freshly hash checked. [L351–352](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-parity.mjs#L351-L352)
- Public dispatch supplies identities only. The host derives every private path and every application import from its exact reviewed deployed checkout. [L531–532](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-parity.mjs#L531-L532)

### .github/scripts/driver-audit-native-proofs.mjs

- Export only fixed control files selected from the actual import profile. File bodies and host paths leave the server only inside the \[example omitted\] capsule. [L64–65](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-proofs.mjs#L64-L65)
- Later proof metadata has its own verified encrypted transfer. This operation never changes the original transfer, import profile, datasets or authority. [L203–204](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-proofs.mjs#L203-L204)
- Check the complete destination set before copying any proof. [L284](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-proofs.mjs#L284)

### .github/scripts/driver-audit-native-proofs.test.mjs

- The forbidden relative path must never be written even in the input fixture. [L222](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-proofs.test.mjs#L222)

### .github/scripts/driver-audit-native-settings.mjs

- The proposal was produced by the existing managed-settings writer on an isolated exact copy. Never let that writer adopt a newer effective file as its baseline while applying values captured from this older plan. [L49–51](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-settings.mjs#L49-L51)
- All host modules and paths are resolved after the exact checkout guard. The optional adapters exist only for isolated fixtures; dispatch passes identities. [L62–63](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-settings.mjs#L62-L63)
- The existing pause operation stops the worker without saving PM2's dump. Saving this already-stopped registration does not start either worker. [L259–260](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-settings.mjs#L259-L260)

### .github/scripts/driver-audit-native-settings.test.mjs

- The first four reads are admission/plan/readback guards. The fifth starts the actual writer; the sixth guards its final rename. [L183–184](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-native-settings.test.mjs#L183-L184)

### .github/scripts/driver-audit-operator-transport.test.mjs

- Leave room for the SSH wrapper, public recipient and fixed environment. [L44](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-operator-transport.test.mjs#L44)

### .github/scripts/driver-audit-supabase-app-release.mjs

- A killed environment promotion may leave a private temporary file. Keep it inside the existing ignored environment namespace, never as new code. [L101–102](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-app-release.mjs#L101-L102)
- All callers hold the existing operator exclusion in this owner-private namespace. Finalize complete, fsynced bytes rather than a partial receipt. [L118–119](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-app-release.mjs#L118-L119)
- The actual child health route prewarms, then rereads the 768 \[example omitted\] bounded pointer for exact readiness. Preserve the existing 2 MiB startup reserve; a cold index has its own ordinary admission in addition to those reads. [L278–280](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-app-release.mjs#L278-L280)
- fetch may replace a supplied Host header with its loopback destination. Keep the real configured-origin check in the actual staff middleware. [L290–291](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-app-release.mjs#L290-L291)
- Local genuine current/previous/history rehearsal peaked at 2036 MiB \[example omitted\]. Keep room above that measured envelope; actual host admission is separate. [L423–424](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-app-release.mjs#L423-L424)
- With less than the existing cache reserve, preflight RAM cannot make the restarted API's second cold load free. Both loads must fit the real cap. [L456–457](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-app-release.mjs#L456-L457)
- Core bytes are read by the actual immutable package loader. A named GPS projection and photo exercise real staff routes without issuing a staff JWT. [L467–468](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-app-release.mjs#L467-L468)
- The explicit local fixture boundary. [L559](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-app-release.mjs#L559)
- Only a completely admitted recorded state can be recovered. Foreign input drift above must leave the app untouched for private review. [L716–717](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-app-release.mjs#L716-L717)
- No durable mutation intent can coexist with its abandoned large preflight tree after a hard kill at the app cutover boundary. [L734–735](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-app-release.mjs#L734-L735)

### .github/scripts/driver-audit-supabase-canary-control.mjs

- Exact reviewed source artifact: stdin executes these verified bytes, never a privileged import from the application's mutable user-owned checkout. [L13–14](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L13-L14)
- The caller pins this whole approval artifact. This validator binds its identified job/browser/byte-comparison evidence; it never invents acceptance. [L54–55](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L54-L55)
- Preserve an independent configuration edit. [L150](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L150)
- This function is self-contained when appended to the hash-pinned module. The adapters are an in-process local-test boundary, never JSON input. [L156–157](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L156-L157)
- Preserve conflicting configuration. [L323](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L323)
- Observed only in the unchanged legacy701 checkout. Report entry points use explicit tracked imports; this uppercase singular path is never imported. Preserve it byte-for-byte rather than altering an unrelated business file. [L394–396](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L394-L396)
- The recipe pins transport identity only. It does not assert browser acceptance or refresh any admission clock; the privileged verifier still checks the pack. [L457–458](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L457-L458)
- A crash can leave a pinned recipe without a proof; that exact object may be downloaded again. No partly written proof or different recipe is admitted. [L536–537](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L536-L537)
- Unreadable error details cannot replace the original stopped result. [L554](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L554)
- No shell or caller-selected executable, arguments, cwd or environment. Raw child details remain on the local pipe/nonenumerable error until \[example omitted\] sealing. [L560–561](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L560-L561)
- Keep the root backup and refuse to overwrite independent changes. [L648](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L648)
- Prior reviewed cabd wrapper used one metadata-addressed slot. [L861](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L861)
- Diagnostics cannot replace or open the original closed guard. [L894](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L894)
- Local diagnostics may fail; no plaintext detail can escape. [L922](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.mjs#L922)

### .github/scripts/driver-audit-supabase-canary-control.test.mjs

- Simulate loss of only the tiny local proof. A fresh real backend reuses the already verified compressed cache object; no second object download occurs. [L923–924](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary-control.test.mjs#L923-L924)

### .github/scripts/driver-audit-supabase-canary.mjs

- The plan and diff contain the private selector/configuration. Store or seal them privately; the executing functions return only status and hashes. [L21–22](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary.mjs#L21-L22)
- Nginx rejects a single 4096-byte configuration token. Keep each exact epoch allowlist row small instead of growing one token with the window. \[example omitted\] [L31–33](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary.mjs#L31-L33)
- A named error redirect preserves POST/URI; proxy\_pass without a URI keeps the original full path and arguments. No regex location or variable URI. \[example omitted\] [L53–56](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary.mjs#L53-L56)
- add\_header on the entry disables ordinary inherited headers; repeat the exact server directives there, preserving the inspected security policy. \[example omitted\] [L63–65](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary.mjs#L63-L65)
- Preserve independent edits and private backup. [L133](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary.mjs#L133)
- This executor has no configurable file, command, profile, environment or port. Adapters are exclusively a local test boundary. Live mutation requires UID0. [L139–140](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary.mjs#L139-L140)

### .github/scripts/driver-audit-supabase-canary.test.mjs

- Nginx's configuration reader rejects a single 4096-byte parameter. [L244](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-canary.test.mjs#L244)

### .github/scripts/driver-audit-supabase-control.mjs

- Linux mutations stay attached to the opened parent if its name is moved. The pathname is still checked before and after every mutation. [L103–104](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L103-L104)
- Reject an existing symlink ancestor before mkdir can traverse through it. [L117](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L117)
- Preserve an independent setting edit rather than restoring old bytes. [L924](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L924)
- Lost \[example omitted\]/observation must not release exclusion or stop a foreign registration. [L1053](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L1053)
- A rejected/lost start acknowledgement can still have created a live process. Keep exclusion until the actual registration is resolved. [L1152–1153](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L1152-L1153)
- Keep an unexplained change available privately; never rebaseline a golden or omit a clock/policy field to make the pre-publication comparison pass. [L1252–1253](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L1252-L1253)
- Fixed internal runner: paths and pins arrive over the parent-owned pipe, not command arguments, workflow strings or a new public command interface. [L1274–1275](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L1274-L1275)
- The final source/review reads remain real responses. No replacement body, revision or receipt is supplied to the actual Sync service. [L1475–1476](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L1475-L1476)
- This factory owns its real worker and heavy-work locks. The parent only holds deployment/source exclusion; preflight drain locks were released. [L1480–1481](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L1480-L1481)
- Optional error getters cannot replace the stopped result. [L1519](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L1519)
- Retain exclusion until the owned process is stopped and saved. [L1637](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L1637)
- A diagnostic cannot replace the original closed guard. [L1691](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L1691)
- Keep our interruption handlers installed through the final awaited release. Cancellation during sealing/cleanup cannot mint a success. [L1696–1697](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L1696-L1697)
- The release continuation reuses the exact reviewed host admissions without invoking a preparation, publication or process action. [L1705–1706](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.mjs#L1705-L1706)

### .github/scripts/driver-audit-supabase-control.test.mjs

- A fictional builder implements the existing four-module boundary. The real public package preparation, dependency closure, \[example omitted\] and OS locks run below. [L65–66](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.test.mjs#L65-L66)
- The real isolated child loads a fictional provider facade. Only provider I/O is forwarded through its private \[example omitted\] channel; the real Sync/Replica, builder boundary, heap option, OS locks and child cleanup execute normally. [L364–366](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-control.test.mjs#L364-L366)

### .github/scripts/driver-audit-supabase-handoff.mjs

- Linux mutations stay attached to the opened parent if its name is moved. The pathname is still checked before and after every mutation. [L259–260](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-handoff.mjs#L259-L260)
- Reject an existing symlink ancestor before mkdir can traverse through it. [L273](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-handoff.mjs#L273)
- The real verifier validates this descriptor and every declared reference. A legacy object bundle may omit bytes still present in the pinned runtime; those exact extents are read in place, never copied or remotely fetched. [L510–512](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-handoff.mjs#L510-L512)
- Only these new checkout copies are tightened. Never follow a changed pathname or chmod a shared inode, original package or retained data. [L714–715](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-handoff.mjs#L714-L715)
- A dissociated clone retains advertised refs, not a FETCH\_HEAD-only commit. Fetch that exact object from this already verified LOCAL checkout only. [L989–990](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-handoff.mjs#L989-L990)
- Keep staging.private.json byte-compatible with prior preparation. The separately pinned prefix can be adopted without rewriting that receipt. [L1146–1147](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-handoff.mjs#L1146-L1147)
- No unsafe file is opened for diagnostics. A hash can only have come from the already completed, guarded reader; this branch reads metadata only. [L1194–1195](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-handoff.mjs#L1194-L1195)
- Preserve the original closed guard if private sealing fails. [L1319](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-handoff.mjs#L1319)

### .github/scripts/driver-audit-supabase-handoff.test.mjs

- Match the production FETCH\_HEAD-only release: no branch retains this commit. [L868](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-handoff.test.mjs#L868)

### .github/scripts/driver-audit-supabase-log-archive.mjs

- Optional installed-runtime evidence remains explicitly unknown. [L81](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-archive.mjs#L81)
- No arbitrary fallback path, import, installation or source call. [L89](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-archive.mjs#L89)
- \[example omitted\] writes one metadata file. Log bytes and process registrations remain untouched. [L134](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-archive.mjs#L134)

### .github/scripts/driver-audit-supabase-log-compact.mjs

- No command lines or environments are read. \[example omitted\] administrators are explicitly outside this owner/group census; no global root-\[example omitted\] exclusion is asserted. [L82–83](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-compact.mjs#L82-L83)
- The lifecycle owns this \[example omitted\]. \[example omitted\] a failed pipeline must never close its descriptor behind the descriptor census or cleanup bookkeeping. [L159–160](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-compact.mjs#L159-L160)
- A private diagnostic never replaces the original guard. [L229](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-compact.mjs#L229)
- The helper may replace the stale legacy \[example omitted\] receipt, but the SQLite inode must remain the safely admitted one. Pin the fresh owned receipt. [L270–271](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-compact.mjs#L270-L271)
- Only these freshly read, hash-pinned original bytes can fill an interrupted metadata copy; an existing conflict is never overwritten. [L323–324](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-compact.mjs#L323-L324)
- Discover every prior retirement before checking any published name. A retry may resume a later file after an earlier verified raw was released. [L332–333](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-compact.mjs#L332-L333)
- Exclusive fresh private namespace, not kernel \[example omitted\]/inode \[example omitted\]. [L398](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-compact.mjs#L398)
- Interrupted metadata admission can leave an empty scratch inode; it carries no original bytes and is preserved without reuse. [L439–440](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-compact.mjs#L439-L440)
- Only captured, unchanged incomplete scratch is discarded. The original remains privately retained and freshly hash verified. [L469–470](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-compact.mjs#L469-L470)
- Do not reuse the aborted signal for this bounded recovery capture. Interruption handlers and the mutex remain owned. [L531–532](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-compact.mjs#L531-L532)
- Unbound partials remain intact and cannot be discarded on retry. [L545](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-compact.mjs#L545)

### .github/scripts/driver-audit-supabase-log-compact.test.mjs

- Existing tracked app directory is not a source log parent. [L24](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-log-compact.test.mjs#L24)

### .github/scripts/driver-audit-supabase-release-control.mjs

- Compress before base64 so repeated SHA filenames and values retain their lossless compression. The raw byte identity never changes. [L214–215](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-release-control.mjs#L214-L215)
- The ordinary application stager keeps its36KiB compressed bound. This fixed-alias handoff envelope has its own separately reviewed limits. [L323–324](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-release-control.mjs#L323-L324)
- The real \[example omitted\] control owns the deployment lock, and its held host verification must be able to start the real Sync under the heavy-work lease. [L397–398](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-release-control.mjs#L397-L398)
- No plaintext diagnostics escape a failed private sealer. [L597](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-release-control.mjs#L597)
- Abort may have arrived after that async helper checked its signal but before this continuation. Do not remove the guard or accept success. [L609–610](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-release-control.mjs#L609-L610)

### .github/scripts/driver-audit-supabase-release-control.test.mjs

- Reuse only the existing public fictional factories, without importing or registering their tests. Their actual \[example omitted\] validator stays real. [L118–119](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-release-control.test.mjs#L118-L119)
- Expected if cancellation arrived before completion. [L793](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-release-control.test.mjs#L793)

### .github/scripts/driver-audit-supabase-routing.mjs

- This separate operation accepts no cache path and reads no cache/file bodies. Its metadata is an inspection, never authorization to discard any cache. [L298–299](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-routing.mjs#L298-L299)
- Usage attribution is deliberately separate from the fixed cache inventory. du observes changing filesystem metadata; it does not prove reclaimability. [L404–405](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-routing.mjs#L404-L405)
- An incomplete or invalid stream is never a complete usage claim. [L471](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/driver-audit-supabase-routing.mjs#L471)

### .github/scripts/website-release.mjs

- Keep the existing Nginx root (client/build) and every old hashed asset intact. Public compatibility files are replaced atomically; CRA never runs here. [L189–190](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/website-release.mjs#L189-L190)
- Check the actual immutable HTML and bundle through Nginx before changing the visible shell. This also catches a wrong root/alias or SPA fallback. [L213–214](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/website-release.mjs#L213-L214)
- Retain compatibility with hard-coded /images, /icons, manifest and \[example omitted\] URLs as well as release-prefixed resources. Never clear old static assets. [L238–239](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/website-release.mjs#L238-L239)
- Re-running a successful release must not destroy its rollback target. [L253](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/scripts/website-release.mjs#L253)

### .github/workflows/collection-job-repair.yml

- v4.2.2 [L32](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/collection-job-repair.yml#L32)
- v4.4.0 [L35](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/collection-job-repair.yml#L35)

### .github/workflows/customer-service-support-checks.yml

- v4.2.2 [L35](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/customer-service-support-checks.yml#L35) [L55](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/customer-service-support-checks.yml#L55)
- v4.4.0 [L38](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/customer-service-support-checks.yml#L38) [L58](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/customer-service-support-checks.yml#L58)

### .github/workflows/deploy-digitalocean.yml

- Main pushes deploy the web/API release; privileged operations stay manual. [L100](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/deploy-digitalocean.yml#L100)
- v1.0.0 [L465](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/deploy-digitalocean.yml#L465)
- v4.2.2 [L547](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/deploy-digitalocean.yml#L547)
- v1.2.0 [L581](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/deploy-digitalocean.yml#L581)

### .github/workflows/driver-reports-reader-cutover.yml

- v4.2.2 [L39](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/driver-reports-reader-cutover.yml#L39)
- v1.2.0 [L92](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/driver-reports-reader-cutover.yml#L92)

### .github/workflows/driver-reports-worker.yml

- v4.2.2 [L34](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/driver-reports-worker.yml#L34) [L71](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/driver-reports-worker.yml#L71)
- v4.4.0 [L38](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/driver-reports-worker.yml#L38) [L87](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/driver-reports-worker.yml#L87)
- v4.3.0 [L140](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/driver-reports-worker.yml#L140) [L172](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/driver-reports-worker.yml#L172)

### .github/workflows/reporting-vercel-identity-checks.yml

- v4.2.2 [L122](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/reporting-vercel-identity-checks.yml#L122) [L154](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/reporting-vercel-identity-checks.yml#L154) [L174](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/reporting-vercel-identity-checks.yml#L174)
- v4.4.0 [L125](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/reporting-vercel-identity-checks.yml#L125) [L157](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/reporting-vercel-identity-checks.yml#L157) [L177](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/reporting-vercel-identity-checks.yml#L177)
- The default checkout is shallow. Read the actual commit headers. [L133](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/reporting-vercel-identity-checks.yml#L133)
- v4.6.2 [L200](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.github/workflows/reporting-vercel-identity-checks.yml#L200)

### .gitignore

- Environment files (contain secrets) [L5](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.gitignore#L5)
- PM2 config with hardcoded secrets [L10](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.gitignore#L10)
- Private activity journal awaiting database delivery [L42](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/.gitignore#L42)

### server/ecosystem.config.example.cjs

- Raise only after this Android versionCode is available to all drivers. 0 disables required updates. Restart PM2 with --update-env after edits. [L26–27](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/ecosystem.config.example.cjs#L26-L27)

### server/jobs/processMatterImports.js

- This consumes explicitly queued button requests. It does not enable the separate automatic daily import or enqueue any dates on startup. [L5–6](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/jobs/processMatterImports.js#L5-L6)

### server/scripts/customerServiceDeploy.js

- Explicit release setup only. Application startup never configures access, seeds accounts, runs migrations or starts a second capture writer. [L1–2](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/customerServiceDeploy.js#L1-L2)

### server/scripts/driverAuditSourceDeploy.js

- The adapter keeps process supervision separate from the source data plane. Every activation retains the exact reviewed file identities for recovery. [L31–32](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSourceDeploy.js#L31-L32)
- The host check still reports health when the cache is unavailable. [L183](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSourceDeploy.js#L183)
- Controlled sync verification and durable pause can consume part of the fresh window. Re-read every pinned release proof before dispatch. [L272–273](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSourceDeploy.js#L272-L273)
- Wait for the worker's OS lock too. A PM2 status alone does not prove that the last in-flight handler has left its critical section. [L304–305](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSourceDeploy.js#L304-L305)
- Ordinary app deployments may use another Node major version. Re-execute the control operation with the source worker's qualified interpreter. [L348–349](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/driverAuditSourceDeploy.js#L348-L349)

### server/scripts/generateRouteMap.js

- Windows and Linux checkouts must produce the same source hashes and inventory. [L9](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/generateRouteMap.js#L9)
- Raw handlers are inventoried as dispatch evidence because their method and path predicates are not declarative Express registrations. [L364–365](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/scripts/generateRouteMap.js#L364-L365)

### server/services/apiRuntime.js

- Only the isolated web release gets a control socket. Legacy startup continues to own scheduled work; web handoffs never stop or duplicate those jobs. [L17–18](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/apiRuntime.js#L17-L18)

### server/services/customerServiceDeployment.js

- Explicitly configuring a formerly role-default account must preserve every page it could already use. No role, password or workflow grant changes. [L25–26](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/563df3344180d5da529565467ff0b6a3a0abe21a/server/services/customerServiceDeployment.js#L25-L26)
