import { Request, Response, NextFunction } from 'express';
import { env } from '../../config/env';
import { getClientContext } from '../../middlewares/security';
import { createProjectSchema } from './showcase.schema';
import * as showcaseService from './showcase.service';

export async function createProject(req: Request, res: Response, next: NextFunction) {
  try {
    const data = createProjectSchema.parse(req.body);
    const meta = getClientContext(req);
    const project = await showcaseService.createDigitalProject(
      req.user!.userId,
      req.user!.role,
      data,
      meta
    );
    res.status(201).json({ success: true, data: project });
  } catch (err) {
    next(err);
  }
}

export async function listProjects(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await showcaseService.listDigitalProjects({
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

export async function visitProject(req: Request, res: Response, next: NextFunction) {
  try {
    const cookieKey = `bdp_proj_${req.params.id}`;
    const isUniqueVisitor = !req.cookies?.[cookieKey];
    const targetUrl = await showcaseService.trackAndGetRedirectUrl(req.params.id, isUniqueVisitor);

    if (isUniqueVisitor) {
      res.cookie(cookieKey, '1', {
        httpOnly: true,
        secure: env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 24 * 60 * 60 * 1000,
      });
    }

    if (req.query.mode === 'json') {
      res.json({ success: true, redirectUrl: targetUrl });
      return;
    }

    res.redirect(302, targetUrl);
  } catch (err) {
    next(err);
  }
}

export async function checkHealth(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await showcaseService.checkProjectLinkHealth(
      req.params.id,
      req.user!.userId,
      req.user!.role
    );
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}