# Imports, record identity and reconciliation

Keep an upstream identifier on the local projection so subsequent imports can reconcile against the same source. Preserve ambiguity when records cannot be linked reliably. Read every page where the upstream collection can exceed the provider page size.

Names, addresses and contact details can change or be shared. A partial result set or an ambiguous match can otherwise turn an existing subscription into a duplicate or attach its history to another record.

[Original source-linked decision record](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0012-imports-and-record-identity.md).
