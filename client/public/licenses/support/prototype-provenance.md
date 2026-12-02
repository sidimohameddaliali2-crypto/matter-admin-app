# Frappe source reuse

This prototype includes adapted source code from Frappe Helpdesk. It is an interactive frontend with placeholder data, not a deployed Frappe backend or a live Gallabox or Matter Admin integration.

## Upstream source

- Repository: https://github.com/frappe/helpdesk
- Release: `v16.2.2`
- Commit: `68d00645de26fa28fdb2e511785be7c1bc0e6a71`
- Source component: [SetupPreviewDesk.vue](https://github.com/frappe/helpdesk/blob/68d00645de26fa28fdb2e511785be7c1bc0e6a71/desk/src/pages/setup/SetupPreviewDesk.vue)
- License: GNU Affero General Public License version 3, preserved in `LICENSE` and `vendor/frappe-helpdesk/LICENSE`.
- Original authors: Frappe Technologies and Frappe Helpdesk contributors.
- Adaptation date: 2 December 2026.

Complete, unmodified source snapshots are preserved under `vendor/frappe-helpdesk/`, including `desk/src/pages/setup/SetupPreviewDesk.vue` and the four portal/shared files listed below. A manifest records the source commit, original path and SHA-256 checksum for every snapshot. This is actual source reuse, not a claim that the prototype is the full Frappe Helpdesk application.

## Adapted components

| Prototype component | Upstream source reused | Changes |
|---|---|---|
| `FrappeTicketList.vue` | List, header, cells, assignee Avatar, deadline Badge, status dot and priority presentation | Receives tickets through props; emits `open(ticket_id)`; adds the Matter `user_id` and customer name; uses six columns; removes setup stores, sample imports, animations and selection mode; enables native keyboard activation; uses responsive columns. |
| `FrappeMessage.vue` | The `PreviewMessage` render structure, Avatar, bordered header and paragraph body | Converted to an SFC; receives plain text props; removes remote avatars and decorative reply actions; adds clear internal-note labeling; uses 14px metadata and 16px message text. |
| `PriorityBars.vue` | The `BARS` coordinates, SVG viewBox and faded-bar calculation | Converted from the original `h()` render function to an equivalent Vue template; adds `aria-hidden` because priority is also written as text. |
| `src/vendor/portal/PortalArticleList.vue` | `studio/helpdesk/components/knowledge_base/PortalArticleList.vue` | Local button/select events replace the server router, PortalLink and prefetch behavior; article text and excerpts come from fixtures. |
| `src/vendor/portal/PortalStatusPill.vue` | `studio/helpdesk/components/ticket/PortalStatusPill.vue` | Keeps the status-dot structure and changes the shared-helper import to the local copy. |
| `src/vendor/portal/PortalCollapse.vue` | `studio/helpdesk/components/ui/PortalCollapse.vue` | Reuses the expanding-section component in the local customer portal. |
| `src/vendor/portal/ticketStatus.ts` | `shared/src/ticketStatus.ts` | Reuses the explicit status-color class mapping. |

These components do not fetch, transmit, or modify customer data. Any local state change belongs to the containing prototype. An internal-note label is a presentation convention in this demo; production privacy requires server-side authorization and filtering.

## Frappe UI dependency

The components use the separate MIT-licensed `frappe-ui` package, pinned by the application to `1.0.0-rc.1`. The ticket list uses `frappe-ui/list` and the shared theme uses the library's semantic Tailwind tokens. Frappe UI and Frappe Helpdesk have separate licenses; the UI library's MIT license does not replace the Helpdesk AGPL license. The installed package's `license.md` is copied verbatim to `public/frappe-ui-LICENSE.txt`. The full Helpdesk license is also served at `public/LICENSE.txt`.

## Component contracts

`FrappeTicketList` accepts a `tickets` array. Each item includes `ticket_id`, `subject`, `user_id`, `user_name`, `status`, `priority`, `assignee_name`, `due_label`, `updated_label`, and `channel`. Optional display fields may be blank. The component emits `open` with the ticket ID. Parent views own filtering, sorting and navigation.

`FrappeMessage` accepts `author`, `when`, `text`, `internal` (default false), and `role`. Text is interpolated as plain text, not rendered as HTML. Names generate local avatar initials, so no customer avatar URL is requested.

`PriorityBars` accepts `faded`, the number of tallest bars to fade. The existing Frappe mapping is High 0, Medium 1, Low 2. Urgent uses the original separate exclamation glyph in the ticket list.

## Source availability

Keep the source, upstream notices and full license with any distributed or hosted copy of this adapted prototype. The containing application should provide a source-and-license link that makes the modified source available to its users. Preserve this document when changing the adapted components and describe any further material changes.

## Verification scope

Source commit and original-file checksums are verified by the manifest. The containing application is responsible for build and browser checks, including opening requests by pointer and keyboard, responsive layout, and internal-note visibility in customer views. No production integration is exercised by these components.
