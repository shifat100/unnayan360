import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { getClientContext } from '../../middlewares/security';
import { createCommentSchema, createPostSchema, updatePostSchema } from './research.schema';
import * as researchService from './research.service';

export async function createPost(req: Request, res: Response, next: NextFunction) {
  try {
    const data = createPostSchema.parse(req.body);
    const meta = getClientContext(req);
    const result = await researchService.createPost(req.user!.userId, req.user!.role, data, meta);
    res.status(201).json({ success: true, data: result.post, message: result.message });
  } catch (err) {
    next(err);
  }
}

export async function listPending(_req: Request, res: Response, next: NextFunction) {
  try {
    const posts = await researchService.listPendingPosts();
    res.json({ success: true, data: posts });
  } catch (err) {
    next(err);
  }
}

export async function verifyPost(req: Request, res: Response, next: NextFunction) {
  try {
    const { decision } = z.object({ decision: z.enum(['APPROVED', 'REJECTED']) }).parse(req.body);
    const meta = getClientContext(req);
    const result = await researchService.verifyResearchPost(
      req.params.id,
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

export async function listPosts(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await researchService.listPosts({
      category: req.query.category as string | undefined,
      search: req.query.search as string | undefined,
      sort: req.query.sort === 'top' ? 'top' : 'latest',
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 10,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getPost(req: Request, res: Response, next: NextFunction) {
  try {
    const post = await researchService.getPostById(req.params.id);
    res.json({ success: true, data: post });
  } catch (err) {
    next(err);
  }
}

export async function updatePost(req: Request, res: Response, next: NextFunction) {
  try {
    const data = updatePostSchema.parse(req.body);
    const meta = getClientContext(req);
    const post = await researchService.updatePost(
      req.params.id,
      req.user!.userId,
      req.user!.role,
      data,
      meta
    );
    res.json({ success: true, data: post });
  } catch (err) {
    next(err);
  }
}

export async function getVersions(req: Request, res: Response, next: NextFunction) {
  try {
    const versions = await researchService.getPostVersionHistory(req.params.id);
    res.json({ success: true, data: versions });
  } catch (err) {
    next(err);
  }
}

export async function addComment(req: Request, res: Response, next: NextFunction) {
  try {
    const data = createCommentSchema.parse(req.body);
    const meta = getClientContext(req);
    const comment = await researchService.addComment(
      req.params.id,
      req.user!.userId,
      req.user!.role,
      data,
      meta
    );
    res.status(201).json({ success: true, data: comment });
  } catch (err) {
    next(err);
  }
}