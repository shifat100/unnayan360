import { Request, Response, NextFunction } from 'express';
import { env } from '../../config/env';
import { getClientContext } from '../../middlewares/security';
import { castVoteSchema, createPollSchema } from './polls.schema';
import * as pollsService from './polls.service';

export async function createPoll(req: Request, res: Response, next: NextFunction) {
  try {
    const data = createPollSchema.parse(req.body);
    const meta = getClientContext(req);
    const poll = await pollsService.createPoll(req.user!.userId, req.user!.role, data, meta);
    res.status(201).json({ success: true, data: poll });
  } catch (err) {
    next(err);
  }
}

export async function listPolls(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await pollsService.listActivePolls({
      search: req.query.search as string | undefined,
      pollType: req.query.pollType as string | undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 10,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getPoll(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await pollsService.getPollWithResults(req.params.shareCode);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function vote(req: Request, res: Response, next: NextFunction) {
  try {
    const payload = castVoteSchema.parse(req.body);
    const meta = {
      ...getClientContext(req),
      acceptLanguage: req.headers['accept-language'] || '',
    };
    const cookieKey = `bdp_voted_${req.params.shareCode}`;
    const anonCookieToken = req.cookies?.[cookieKey];

    const result = await pollsService.castVote(
      req.params.shareCode,
      req.user?.userId,
      anonCookieToken,
      payload,
      meta
    );

    if (!req.user) {
      res.cookie(cookieKey, req.params.shareCode, {
        httpOnly: true,
        secure: env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });
    }

    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

export async function exportCsv(req: Request, res: Response, next: NextFunction) {
  try {
    const csv = await pollsService.exportPollCsv(
      req.params.shareCode,
      req.user!.userId,
      req.user!.role
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="poll-${req.params.shareCode}.csv"`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
}