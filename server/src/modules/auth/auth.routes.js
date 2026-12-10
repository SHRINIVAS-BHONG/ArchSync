import { Router } from 'express';
import { authController } from './auth.controller.js';
import { authGuard } from '../../middleware/authGuard.js';
import { createSlidingWindowRateLimiter } from '../../middleware/rateLimiter.js';

const router = Router();

const authLimiter = createSlidingWindowRateLimiter({
  prefix: 'rl:auth',
  windowMs: 60_000,
  maxRequests: 30,
  keyGenerator: (req) => req.ip || 'anon',
});

router.post('/register', authLimiter, authController.register);
router.post('/login', authLimiter, authController.login);
router.post('/demo', authLimiter, authController.demo);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);
router.get('/me', authGuard, authController.me);

export const authRoutes = router;
