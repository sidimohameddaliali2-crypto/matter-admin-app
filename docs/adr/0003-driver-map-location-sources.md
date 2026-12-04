# Keep address, handset and vehicle positions separate

The numbered delivery pin answers where the customer is scheduled to receive the order. A completion recorded by the driver's phone and a position reported by the vehicle tracker answer different questions. Combining them would let an observation change the apparent delivery destination.

On 24 September 2026 the owner requested a separate Truckoom vehicle pin. On 10 October the owner requested that the driver's completion position and the address remain separate. The [2GIS driver route map](../../client/src/components/DriverRouteMap2GIS.jsx) implements these choices.
