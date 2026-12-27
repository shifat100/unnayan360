import { Router } from 'express';
import { authenticate, requireActiveAccount } from '../../middlewares/auth';
import * as showcaseController from './showcase.controller';

const router = Router();

router.get('/', showcaseController.listProjects);
router.get('/:id/visit', showcaseController.visitProject);
router.post('/', authenticate, requireActiveAccount, showcaseController.createProject);
router.post('/:id/check-health', authenticate, showcaseController.checkHealth);

export default router;