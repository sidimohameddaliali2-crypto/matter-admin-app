# Application and data contracts

Preserve business-date boundaries across storage and display. Capture the actor and persisted outcome when describing an action. Keep the distinction between a displayed operation and a confirmed write when recording activity.

Several entry points render the same data. An HTTP response alone cannot establish who made a change or which data was saved.

The [reports handler](../../server/routes/reports.js) uses the [shared date-range resolver](../../server/utils/businessDate.js). Date-only filters include the full Dubai service day, and timestamp filters identify exact instants.

[Original source-linked decision record](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0013-application-and-data-contracts.md).
