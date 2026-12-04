# Routing, handoffs and location evidence

Keep the planned delivery destination, the location reported by a handset, and the vehicle tracker observation separate. Interpret the scheduled time as the end of the customer window. Model a resupply as a meeting between two vehicles with compatible timing and capacity.

A plausible map pin is insufficient evidence of a completed stop. A van delivering a refill also consumes time and capacity. See [the earlier location decision](0003-driver-map-location-sources.md) for the map display rules.

On 12 October 2026 the owner disabled automatic Google geocoding. Automatic resolution can reuse an existing delivery pin, a pin extracted from its Maps link or a saved customer pin for that exact address. An address guess can place a stop on a plausible but wrong street. Leave an unpinned stop unresolved for the dispatcher and reserve Google geocoding for the [explicit dispatcher action](../../server/routes/deliveries.js).

[Original source-linked decision record](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0007-routing-and-location.md).
