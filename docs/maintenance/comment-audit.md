# Source comment audit

The [audit ledger](comment-audit-b05f33cd.csv.gz) identifies every comment found at `b05f33cdcdb3dcfd7e8e89e97c4f3e7b39444adb`. Each CSV row gives the base path, line, UTF-8 byte range, classification, disposition and review basis. To read it locally, run `gzip -dc docs/maintenance/comment-audit-b05f33cd.csv.gz > /tmp/matter-comment-audit.csv`. Use the original revision when following a location. The lint rule compares against the Git merge base and does not use this historical ledger as an allowlist.

| Classification | At the audited revision | Removed from source in the first pass |
| --- | ---: | ---: |
| Tautology | 2,592 | 633 |
| Stale | 40 | 40 |
| Excuse | 21 | 20 |
| Decision Record | 7,395 | 45 |
| Total | 10,048 | 738 |

The review covered 1,622 tracked source and configuration files, including tests, vendored code, migrations, the saved JSX source in `temp.txt`, and shell comments inside workflow run blocks. The inventory counts individual syntax tokens. A decision described on five successive JavaScript line comments occupies five ledger rows. Strings, generated markup inside strings, documentation, data files and interpreter shebangs fall outside that count.

The original comments occupied **10,729 physical lines that could disappear** if every comment and comment-only JSX container were removed. Inline comments leave their code lines in place. Keeping the annotations, source attributions and tracked repair identified in this audit lowers the original estimate to **10,294 lines**, before accounting for new ADRs and tooling. This pass removed 731 physical lines from existing source files.

Each removed comment was checked in context. The ledger labels 6,112 retained classifications as pattern-assisted. Recheck those against their implementation before editing. The 181 retained annotations include route descriptions consumed by the traceability generator and typed documentation. Three rows preserve attribution. One comment remains on the same line as a sensitive literal pending [the provisioning repair](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/issues/298).

Decisions migrated in this pass cover [API environment loading](../adr/0001-api-environment-loading.md), [Dubai report dates](../adr/0002-report-date-boundaries.md), [driver map location sources](../adr/0003-driver-map-location-sources.md), and [customer-event receipts](../adr/0004-customer-event-receipts.md). Implementation issues are linked by number in the ledger. Use the [delete-comment skill](../../.agents/skills/delete-comment/SKILL.md) for the next batch.
