import { Router } from 'express';
import { authenticate, authorizeRoles, requireActiveAccount } from '../../middlewares/auth';
import * as modController from './moderation.controller';

const router = Router();

// সাধারণ সক্রিয় ব্যবহারকারীর জন্য
router.post('/reports', authenticate, requireActiveAccount, modController.createReport);
router.post('/appeals', authenticate, requireActiveAccount, modController.createAppeal);

// শুধুমাত্র মডারেটর ও অ্যাডমিনদের জন্য
router.get(
  '/queue',
  authenticate,
  authorizeRoles('MODERATOR', 'ADMIN', 'SUPER_ADMIN'),
  modController.getQueue
);
router.patch(
  '/reports/:reportId/review',
  authenticate,
  authorizeRoles('MODERATOR', 'ADMIN', 'SUPER_ADMIN'),
  modController.reviewReport
);
router.patch(
  '/appeals/:appealId/review',
  authenticate,
  authorizeRoles('ADMIN', 'SUPER_ADMIN'),
  modController.reviewAppeal
);

export default router;