import { Router } from 'express';
import { authGuard } from '../../middleware/authGuard.js';
import { createSlidingWindowRateLimiter } from '../../middleware/rateLimiter.js';
import { aiController } from './ai.controller.js';

const router = Router();

const aiLimiter = createSlidingWindowRateLimiter({
  prefix: 'rl:ai',
  windowMs: 60_000,
  maxRequests: 45,
  keyGenerator: (req) => req.user?.id || req.ip,
});

router.use(authGuard);

router.post('/architect', aiLimiter, aiController.architectStream);
router.post('/remediate', aiLimiter, aiController.remediate);

export const aiRoutes = router;
