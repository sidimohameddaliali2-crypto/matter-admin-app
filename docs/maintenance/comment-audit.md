# Source comment audit

## Final disposition

Of the 10,048 original comment tokens, 9,554 were removed. The [final ledger](comment-audit-final.csv.gz) records a category and disposition for each original byte range. The [first-pass ledger](comment-audit-b05f33cd.csv.gz) preserves the original classifications. Adjacent line comments that expressed one decision were reviewed together, which changed some individual classifications. Use the original revision to resolve the byte ranges.

The remaining 494 tokens occupy 740 comment-only lines. They comprise 284 in pinned vendor sources, 25 in shipped migrations, 182 annotations or members of annotation blocks used by tools, and three third-party attribution notices. The ratchet also applies to these files. Changes to upstream releases, migration history or tooling have their own verification requirements.

The cleanup removed **9,989 physical comment-only source lines** across the two passes and the intervening provisioning repair. That figure compares 10,729 original lines with 740 retained lines. It excludes inline removals and additions to documentation, CI and tooling.

The original decision excerpts are preserved at the audited revision. The shorter records contain the rationale that remains useful to maintainers.

- [Release and recovery](../adr/0005-release-and-recovery.md) ([original](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0005-release-and-recovery.md))
- [Driver audit evidence and resource limits](../adr/0006-driver-audit-evidence.md) ([original](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0006-driver-audit-evidence.md))
- [Routing, handoffs and location evidence](../adr/0007-routing-and-location.md) ([original](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0007-routing-and-location.md))
- [Kitchen quantities and printed production data](../adr/0008-kitchen-production.md) ([original](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0008-kitchen-production.md))
- [Meal selection, subscriptions and partner orders](../adr/0009-meal-selection-and-orders.md) ([original](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0009-meal-selection-and-orders.md))
- [Delivery, bag custody and offline receipts](../adr/0010-delivery-and-offline-receipts.md) ([original](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0010-delivery-and-offline-receipts.md))
- [Staff access, support and communications](../adr/0011-staff-and-support.md) ([original](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0011-staff-and-support.md))
- [Imports, record identity and reconciliation](../adr/0012-imports-and-record-identity.md) ([original](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0012-imports-and-record-identity.md))
- [Application and data contracts](../adr/0013-application-and-data-contracts.md) ([original](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0013-application-and-data-contracts.md))

The ledger links all 21 excuse comments to the relevant implementation issues. [The provisioning change](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/pull/300) removed the last such comment and the credential defaults from both staff setup commands. Review of previously provisioned accounts belongs to [issue 298](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/issues/298).

## Original audit and first pass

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

Decisions migrated in this pass cover [API environment loading](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0001-api-environment-loading.md), [Dubai report dates](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0002-report-date-boundaries.md), [driver map location sources](../adr/0003-driver-map-location-sources.md), and [customer-event receipts](../adr/0004-customer-event-receipts.md). Implementation issues are linked by number in the ledger. The [comment ratchet workflow](../../.github/workflows/comment-lint.yml) runs the inventory and comparison. [Repository contract tests](../../.github/workflows/repository-contracts.yml) check startup order and Dubai date boundaries.
