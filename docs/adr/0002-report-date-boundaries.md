# Interpret date-only report filters in Dubai time

Recorded from the implementation at `b05f33cd`.

A staff member filtering a report by a calendar date expects the full Dubai service day. Treat a date-only start as the beginning of that local day and include the full date-only end day. An ISO timestamp with a time identifies an instant. Use the shared date-range resolver so a change to the server's operating-system timezone cannot move deliveries across the selected boundaries.

The [report handler](../../server/routes/reports.js) uses the [business-date resolver](../../server/utils/businessDate.js).
