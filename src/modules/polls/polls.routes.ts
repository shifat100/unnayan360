import { Router } from 'express';
import { authenticate, optionalAuthenticate, requireActiveAccount } from '../../middlewares/auth';
import { authRateLimiter } from '../../middlewares/security';
import * as pollsController from './polls.controller';

const router = Router();

router.get('/', pollsController.listPolls);
router.post('/', authenticate, requireActiveAccount, pollsController.createPoll);
router.get('/:shareCode', pollsController.getPoll);
router.get('/:shareCode/export-csv', authenticate, pollsController.exportCsv);
router.post('/:shareCode/vote', authRateLimiter, optionalAuthenticate, pollsController.vote);

export default router;