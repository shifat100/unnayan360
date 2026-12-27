import { Router } from 'express';
import { authenticate, authorizeRoles, requireActiveAccount } from '../../middlewares/auth';
import * as mapController from './map.controller';

const router = Router();

router.get('/', mapController.listIssues);
router.get(
  '/pending',
  authenticate,
  authorizeRoles('MODERATOR', 'ADMIN', 'SUPER_ADMIN'),
  mapController.listPending
);
router.post('/', authenticate, requireActiveAccount, mapController.createIssue);
router.patch(
  '/:id/verify',
  authenticate,
  authorizeRoles('MODERATOR', 'ADMIN', 'SUPER_ADMIN'),
  mapController.verifyIssue
);

export default router;