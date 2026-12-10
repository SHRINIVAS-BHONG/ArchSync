import { Router } from 'express';
import { authGuard } from '../../middleware/authGuard.js';
import { createSlidingWindowRateLimiter } from '../../middleware/rateLimiter.js';
import { simulationController } from './simulation.controller.js';

const router = Router();

const simulationLimiter = createSlidingWindowRateLimiter({
  prefix: 'rl:sim',
  windowMs: 60_000,
  maxRequests: 90,
  keyGenerator: (req) => req.user?.id || req.ip,
});

router.use(authGuard);

router.post('/run', simulationLimiter, simulationController.run);
router.get('/pool-stats', simulationController.poolStats);

export const simulationRoutes = router;
