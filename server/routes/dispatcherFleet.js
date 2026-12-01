import express from 'express';
import { protect, dispatcher } from '../middleware/auth.js';
import { fleetUnavailable } from '../services/fleetDispatch.js';
import { fleetRequestContext } from '../services/fleetDispatchAdapter.js';
import { dispatchFleet, readDispatchOptions } from '../services/fleetDispatchStore.js';

const router = express.Router();

router.use(protect, dispatcher, (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    req.fleetDispatch = fleetRequestContext(req);
    return next();
  } catch (error) {
    if (error.status === 404 || req.headers['sec-fetch-site'] === 'cross-site') return res.sendStatus(error.status);
    return res.status(error.status ?? 503).json({ message: error.status ? error.message : fleetUnavailable().message });
  }
});

router.get('/options', async (req, res) => {
  try {
    return res.json(await readDispatchOptions(req.fleetDispatch.roster));
  } catch {
    return res.status(503).json({ message: fleetUnavailable().message });
  }
});

router.post('/', async (req, res) => {
  try {
    return res.json({ data: await dispatchFleet(req.body ?? {}, req.fleetDispatch) });
  } catch (error) {
    if ([400, 403, 409, 422].includes(error.status)) return res.status(error.status).json({ message: error.message });
    return res.status(503).json({ message: 'Vehicle save could not be confirmed. Retry this same request.' });
  }
});

export default router;
