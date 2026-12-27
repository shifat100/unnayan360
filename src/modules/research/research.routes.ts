import { Router } from 'express';
import { authenticate, authorizeRoles, requireActiveAccount } from '../../middlewares/auth';
import * as researchController from './research.controller';

const router = Router();

router.get('/', researchController.listPosts);
router.get(
  '/pending',
  authenticate,
  authorizeRoles('MODERATOR', 'ADMIN', 'SUPER_ADMIN'),
  researchController.listPending
);
router.get('/:id', researchController.getPost);
router.get('/:id/versions', researchController.getVersions);

router.post('/', authenticate, requireActiveAccount, researchController.createPost);
router.patch(
  '/:id/verify',
  authenticate,
  authorizeRoles('MODERATOR', 'ADMIN', 'SUPER_ADMIN'),
  researchController.verifyPost
);
router.put('/:id', authenticate, requireActiveAccount, researchController.updatePost);
router.post('/:id/comments', authenticate, requireActiveAccount, researchController.addComment);

export default router;