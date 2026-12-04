# Driver reliability dependency validation

Date: 4 December 2026, Asia/Dubai. MC-013 engineering stage: CHANGE PREPARED.

The Android reliability change also uses the server photo, upload, database and staff receipt paths. The dependency patch keeps those paths on reviewed versions and adds checks at their actual library boundaries. It does not deploy the app, retire the legacy collection timer, approve a driver trial or prove physical battery life.

## Reviewed dependency changes

The server pins Axios 1.20.0, Express 4.22.3, Mongoose 7.8.14, Multer 2.5.0, Sharp 0.35.6, Zod 4.6.7 and matching AWS S3 packages 3.1184.0. Compatible lockfile updates remove the affected transitive versions. The unused Nodemailer dependency is removed after checking callers. The Docker base is Node 22.23.5 on Alpine 3.24; an authorized release must verify the actual host Node/native-library compatibility independently of this Docker fixture.

The staff client pins the reviewed Axios, jsPDF and router patches. Its parent-scoped SockJS/Faye overrides select websocket-driver 0.8.3. Engine.IO client and webpack development server select ws 8.23.0, and jsonpath selects underscore 1.13.8. These exceptions retain their actual parent callers and are exercised by local protocol tests. The old Create React App build graph still has recorded advisories; no audit suppression or react-scripts downgrade is used. That build-system migration is a separate remaining dependency task, not a claim of a clean whole-repository audit.

## Dated audit result

The 4 December installed lockfile audits use `npm audit --omit=dev`. They report dependency/advisory entries, not independently confirmed exploits.

| Package tree | Earlier entries | Patched entries | Remaining critical / high / moderate / low |
| --- | ---: | ---: | --- |
| Server | 44 | 0 | 0 / 0 / 0 / 0 |
| Staff client | 65 | 27 | 0 / 13 / 5 / 9 |

The staff-client residue is in Create React App's build, development and test graph: SVGO/nth-check, old PostCSS loaders, workbox/serialization, development middleware and Jest/jsdom/SockJS chains. Build tooling is declared in this application's production dependency section, so `--omit=dev` does not remove it. This classification does not make the advisories disappear or establish that every path is unreachable. Review a supported build-system replacement separately; do not install npm's suggested `react-scripts@0.0.0` placeholder or suppress the findings.

## Official spreadsheet provenance

Both direct readers use the vendor archive:

`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`

- Version: 0.20.3; archive size: 2,409,319 bytes.
- SHA-256: `8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8`.
- npm integrity: `sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==`.
- The [official archive job](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/actions/runs/47324433979) fetched that literal HTTPS URL, rejected a different final URL, verified its manifest and retained the exact receipt.
- Both lockfiles retain the official URL and independently checked integrity. A clean offline npm install from the verified content cache succeeded for each package tree.

Menu and asset uploads now read through the patched direct package. Styled exports continue to use the existing writer. The import error path does not fall back to that writer's old embedded reader. Synthetic workbook parity covers old, styled and new workbooks, leading-zero IDs, numeric date serials, Dubai-offset strings, original comments and provenance, hidden-sheet state, formulas, raw/formatted values and ArrayBuffer/Buffer input. Optional `cellStyles` or `cellNF` modes can return Date objects; current production readers do not enable those modes.

## Service-date regression found by the required client gate

The expanded gate runs in America/Los_Angeles. It exposed an existing MenuManagement bug: date-only values were converted through UTC midnight and then read as browser-local dates, shifting saved selections and edit-dialog groups to the previous day. The fix uses the existing Dubai business-time helper for source instants and keeps service-day ranges as calendar keys. It preserves original submitted timestamps and deadline policy values, including the inclusive last second of the specified deadline minute.

The original 37-case suite passed in UTC but failed14 cases in Los Angeles. The corrected42-case suite passes in Dubai, UTC and Los Angeles. It covers date-only and explicit-offset inputs through the card, details, editing and same-day catalogue selection, plus spreadsheet DAY offsets across a browser daylight-saving change. The required client gate now has329 passing cases across23 suites, with no failures/skips, before its final hosted run.

## Required validation and limits

[Delivery evidence checks](../../.github/scripts/delivery-evidence-checks.sh) include the actual S3 SDK transport, MCP/Zod/OAuth, history workbook and seed tests, plus the menu/asset UI regressions and parent-specific protocol checks. The photo transport fixture verifies original bytes/hash, stable object and receipt identity, missing-object repair, lost-response recovery, actual XML ACL errors and refusal to replace a permission-denied object. Its network fence allows only loopback. Synthetic credentials and objects never reach a provider.

The existing Mongo transaction, driver-to-server contract, compiled staff-browser and source-identity gates remain required. A Docker image probe separately checks the actual Node/Alpine/native image dependencies. Passing these fixtures does not verify production storage permissions/TLS, the deployed process identity, a legacy timer shutdown, a phone's camera or full-shift energy use. Retain those prerequisites in the Matter Change Register and the existing [API handoff](API_HANDOFF.md).
