import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { authRateLimiter } from '../../middlewares/security';
import * as authController from './auth.controller';

const router = Router();

router.get('/terms', authController.getTerms);
router.post('/google', authRateLimiter, authController.googleSignIn);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);

router.get('/me', authenticate, authController.getMe);
router.delete('/me', authenticate, authController.deleteMe);
router.post('/onboarding', authenticate, authController.completeOnboarding);

export default router;