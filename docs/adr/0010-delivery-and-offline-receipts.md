# Delivery, bag custody and offline receipts

Represent assignment, handover and completion as identifiable operations. Treat a rejected scan as its own outcome. Retain offline writes until the receiving service confirms them, and use stable operation identifiers where a retry could repeat a write.

The same device can go offline between a successful server write and its acknowledgement. Keeping a receipt for the operation allows a later retry to recover the result without inventing an additional delivery or bag handover.

[Original source-linked decision record](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0010-delivery-and-offline-receipts.md).
