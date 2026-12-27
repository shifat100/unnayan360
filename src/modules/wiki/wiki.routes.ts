import { Router } from 'express';
import { authenticate, authorizeRoles, requireActiveAccount } from '../../middlewares/auth';
import * as wikiController from './wiki.controller';

const router = Router();

router.get('/', wikiController.listArticles);
router.get(
  '/revisions/pending',
  authenticate,
  authorizeRoles('MODERATOR', 'ADMIN', 'SUPER_ADMIN'),
  wikiController.listPending
);
router.get('/:slug', wikiController.getArticle);
router.post('/propose', authenticate, requireActiveAccount, wikiController.proposeRevision);
router.patch(
  '/revisions/:revisionId/verify',
  authenticate,
  authorizeRoles('MODERATOR', 'ADMIN', 'SUPER_ADMIN'),
  wikiController.verifyRevision
);

export default router;