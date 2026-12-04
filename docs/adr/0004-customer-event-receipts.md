# Record customer events before reconciling deliveries

The customer-event integration captures notifications for later review. The intake handler stores an event, its supplied customer reference and the received payload. It returns the receipt ID. Applying a pause, address change or other operational change requires a separate reconciliation step. A receipt alone cannot establish that a delivery changed.

The original comment names administrators as the intended review audience. At the audited revision the list handler uses the shared staff authentication middleware. Its route declaration establishes authentication only. Keep the intended audience distinct from the permissions proved by that declaration.

See the [receipt handlers](../../server/routes/webhooks.js), [delivery reconciliation issue](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/issues/12), and [sender verification issue](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/issues/291).
