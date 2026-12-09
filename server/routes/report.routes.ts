import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma.ts';
import { authenticateToken } from '../middleware/auth.ts';
import { validateBody } from '../middleware/validate.ts';
import { sendSuccess } from '../middleware/envelope.ts';
import { submitReport } from '../services/report.service.ts';

const reportBody = z.object({ reason: z.string().trim().min(3).max(200), details: z.string().trim().max(4000).optional() });
const targetBody = reportBody.extend({ targetType: z.enum(['USER', 'LISTING']), targetId: z.string().min(1).max(128) });
export const conversationReport: RequestHandler[] = [authenticateToken, validateBody(reportBody), async (req, res, next) => {
  try { const result = await submitReport(req.user!.id, { ...req.body, targetType: 'CHAT', targetId: String(req.params.id) }); sendSuccess(res, result, result.duplicate ? 200 : 201); }
  catch (error) { next(error); }
}];
export const reportRouter = Router();
reportRouter.use(authenticateToken);
reportRouter.post('/', validateBody(targetBody), async (req, res, next) => {
  try { const result = await submitReport(req.user!.id, req.body); sendSuccess(res, result, result.duplicate ? 200 : 201); }
  catch (error) { next(error); }
});
reportRouter.get('/', async (req, res, next) => {
  try { const reports = await prisma.moderationReport.findMany({ where: { reporterId: req.user!.id }, select: { id: true, targetType: true, listingId: true, reportedUserId: true, reason: true, details: true, status: true, actionTaken: true, createdAt: true, resolvedAt: true }, orderBy: { createdAt: 'desc' } }); sendSuccess(res, reports); }
  catch (error) { next(error); }
});
