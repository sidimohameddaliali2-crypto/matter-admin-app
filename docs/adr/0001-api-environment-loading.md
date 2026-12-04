# Load the API environment before its consumers

Recorded from the implementation at `b05f33cd`.

Several route and service modules read environment variables during ES module evaluation. A dotenv call in the entry point's own body would run after its imports. The first import in `server/server.js` therefore loads `server/loadEnv.js` for its side effect.

The loader reads the shared or local configuration directory, applies the base environment, then applies machine-specific overrides from the ignored local file. This lets development machines select their Python executable independently. For a managed release, the loader reapplies its assigned port, release identity, runtime role and control socket. A machine override must not bind a staged API process to the serving port.

The implementation lives in [the loader](../../server/loadEnv.js) and [the API entry point](../../server/server.js). The managed-port case has a [fixture test](../../server/services/apiRuntimeEnv.test.js).
