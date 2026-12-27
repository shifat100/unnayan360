import { Request, Response, NextFunction } from 'express';
import { getClientContext } from '../../middlewares/security';
import { proposeWikiSchema, verifyWikiRevisionSchema } from './wiki.schema';
import * as wikiService from './wiki.service';

export async function listArticles(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await wikiService.listWikiArticles({
      category: req.query.category as string | undefined,
      search: req.query.search as string | undefined,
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
    const revisions = await wikiService.listPendingWikiRevisions();
    res.json({ success: true, data: revisions });
  } catch (err) {
    next(err);
  }
}

export async function getArticle(req: Request, res: Response, next: NextFunction) {
  try {
    const article = await wikiService.getWikiArticle(req.params.slug);
    res.json({ success: true, data: article });
  } catch (err) {
    next(err);
  }
}

export async function proposeRevision(req: Request, res: Response, next: NextFunction) {
  try {
    const data = proposeWikiSchema.parse(req.body);
    const meta = getClientContext(req);
    const result = await wikiService.proposeWikiRevision(req.user!.userId, req.user!.role, data, meta);
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

export async function verifyRevision(req: Request, res: Response, next: NextFunction) {
  try {
    const { decision } = verifyWikiRevisionSchema.parse(req.body);
    const meta = getClientContext(req);
    const result = await wikiService.verifyWikiRevision(
      req.params.revisionId,
      req.user!.userId,
      req.user!.role,
      decision,
      meta
    );
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}