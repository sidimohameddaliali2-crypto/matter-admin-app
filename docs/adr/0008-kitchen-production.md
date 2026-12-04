# Kitchen quantities and printed production data

Use the same effective meal selection for the kitchen list, counting view and printed labels. Resolve portion weights before applying component-level adjustments. Keep missing selections visible for the affected day and preserve the other dates in the same service period.

Customers can have different portions and component exclusions for otherwise identical meals. Deriving counts independently would let a label disagree with the kitchen list.

On 9 October 2026 the owner required date-specific Matter delivery eligibility for customer kitchen paper and customer-list exports. Withhold customer exports when the dated roster cannot be verified. A saved selection without an active delivery stays out of the export and remains saved. Partner-only papers use the separate [dated partner order feed](../../server/services/partnerKitchenOrders.js).

[Original source-linked decision record](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0008-kitchen-production.md).
