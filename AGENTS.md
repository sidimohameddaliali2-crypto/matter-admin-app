# Repository guidance

Use synthetic fixtures for local checks. Obtain owner authorization before deployment, dispatch or live data changes.

- Treat a merge to `main` as a production release when automatic deployment is enabled. Check the current workflow state, preserve any owner-requested pause, and follow the [API handoff](docs/deployment/API_HANDOFF.md).
- For delivery assignment, proof, bag completion, history, or Driver Reports changes, follow the [delivery evidence maintenance map](docs/driver-audits/maintenance-map.md).
- For Customer Service behavior changes, follow the [review-pack maintenance guide](docs/customer-service/review-pack-maintenance.md).
