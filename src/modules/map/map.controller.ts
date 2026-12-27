import { Request, Response, NextFunction } from 'express';
import { IssueProgressStatus } from '@prisma/client';
import { getClientContext } from '../../middlewares/security';
import { createMapIssueSchema, updateIssueStatusSchema } from './map.schema';
import * as mapService from './map.service';

export async function createIssue(req: Request, res: Response, next: NextFunction) {
  try {
    const data = createMapIssueSchema.parse(req.body);
    const meta = getClientContext(req);
    const result = await mapService.createMapIssue(req.user!.userId, req.user!.role, data, meta);
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

export async function listIssues(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await mapService.listMapIssues({
      division: req.query.division as string | undefined,
      district: req.query.district as string | undefined,
      upazila: req.query.upazila as string | undefined,
      progressStatus: req.query.progressStatus as IssueProgressStatus | undefined,
      category: req.query.category as string | undefined,
      search: req.query.search as string | undefined,
      sort: req.query.sort === 'top' ? 'top' : 'latest',
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 12,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listPending(_req: Request, res: Response, next: NextFunction) {
  try {
    const issues = await mapService.listPendingMapIssues();
    res.json({ success: true, data: issues });
  } catch (err) {
    next(err);
  }
}

export async function verifyIssue(req: Request, res: Response, next: NextFunction) {
  try {
    const data = updateIssueStatusSchema.parse(req.body);
    const meta = getClientContext(req);
    const updated = await mapService.verifyAndUpdateIssue(
      req.params.id,
      req.user!.userId,
      req.user!.role,
      data,
      meta
    );
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}