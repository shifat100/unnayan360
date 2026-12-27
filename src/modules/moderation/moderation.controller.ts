import { Request, Response, NextFunction } from 'express';
import { getClientContext } from '../../middlewares/security';
import {
  createAppealSchema,
  createReportSchema,
  reviewAppealSchema,
  reviewReportSchema,
} from './moderation.schema';
import * as modService from './moderation.service';

export async function createReport(req: Request, res: Response, next: NextFunction) {
  try {
    const data = createReportSchema.parse(req.body);
    const meta = getClientContext(req);
    const result = await modService.submitReport(req.user!.userId, req.user!.role, data, meta);
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

export async function getQueue(req: Request, res: Response, next: NextFunction) {
  try {
    const queue = await modService.getModerationQueue(req.query.status as string | undefined);
    res.json({ success: true, data: queue });
  } catch (err) {
    next(err);
  }
}

export async function reviewReport(req: Request, res: Response, next: NextFunction) {
  try {
    const data = reviewReportSchema.parse(req.body);
    const meta = getClientContext(req);
    const result = await modService.reviewReport(
      req.params.reportId,
      req.user!.userId,
      req.user!.role,
      data,
      meta
    );
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

export async function createAppeal(req: Request, res: Response, next: NextFunction) {
  try {
    const data = createAppealSchema.parse(req.body);
    const meta = getClientContext(req);
    const appeal = await modService.submitAppeal(req.user!.userId, req.user!.role, data, meta);
    res.status(201).json({ success: true, data: appeal });
  } catch (err) {
    next(err);
  }
}

export async function reviewAppeal(req: Request, res: Response, next: NextFunction) {
  try {
    const data = reviewAppealSchema.parse(req.body);
    const meta = getClientContext(req);
    const result = await modService.reviewAppeal(
      req.params.appealId,
      req.user!.userId,
      req.user!.role,
      data,
      meta
    );
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}