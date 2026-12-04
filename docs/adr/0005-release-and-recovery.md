# Release and recovery

Publish the client shell only after the immutable HTML and bundle have been served through Nginx. Keep older content-addressed assets available to browsers already running an earlier release. The API package is built from tracked inputs. Release, verification, rollback and report maintenance have distinct entry points.

A successful build alone cannot show which files the public server will return. Preserving the old assets and verifying the new ones before switching the shell makes an interrupted rollout recoverable.

The owner required code-owner review on `main` on 29 October 2026. Check the effective GitHub rules, the live workflow state and the production environment approval before release. The [API handoff](../deployment/API_HANDOFF.md) records the current deployment and pause procedures.

[Original source-linked decision record](https://github.com/sidimohameddaliali2-crypto/matter-admin-app/blob/6315e2879a61223aa5447d4959f865bcb5dc2cc4/docs/adr/0005-release-and-recovery.md).
