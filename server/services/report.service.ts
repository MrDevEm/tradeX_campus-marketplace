import type { Prisma, ReportTargetType } from '@prisma/client';
import { prisma } from '../db/prisma.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { broadcastToUser, broadcastMarketplaceEvent } from '../realtime/gateway.ts';

const reportUserSelect = { id: true, fullName: true, email: true, status: true, studentProfile: true } satisfies Prisma.UserSelect;
export const reportInclude = {
  reporter: { select: { id: true, fullName: true, email: true } },
  reportedUser: { select: reportUserSelect },
  listing: { select: { id: true, title: true, status: true, sellerId: true, seller: { select: reportUserSelect } } },
} satisfies Prisma.ModerationReportInclude;

type Report = Prisma.ModerationReportGetPayload<{ include: typeof reportInclude }>;
export function formatReport(report: Report) {
  const reportedUser = report.reportedUser || (report.targetType === 'LISTING' ? report.listing?.seller : null);
  return { ...report, reportedUser, reportedUserId: reportedUser?.id || null, reporterName: report.reporter.fullName,
    targetId: report.targetType === 'USER' ? report.reportedUserId : report.listingId,
    targetTitle: report.targetType === 'USER' ? report.reportedUser?.fullName : report.listing?.title || report.reportedUser?.fullName || 'Report',
    timestamp: report.createdAt.toISOString() };
}

export async function notifyReportChange(reportId?: string, reporterId?: string) {
  // Personal authenticated channels keep reports and staff identities off public feeds.
  try {
    const staff = await prisma.user.findMany({ where: { role: { in: ['ADMIN', 'SUPERADMIN'] }, status: { not: 'SUSPENDED' } }, select: { id: true } });
    for (const id of new Set([...staff.map(user => user.id), ...(reporterId ? [reporterId] : [])])) {
      broadcastToUser(id, 'report-changed', { reportId });
    }
  } catch { console.warn('[Reports] Real-time delivery unavailable; persisted reports remain available through the API.'); }
}

export async function submitReport(reporterId: string, input: { targetType: ReportTargetType; targetId: string; reason: string; details?: string }) {
  const result = await prisma.$transaction(async tx => {
    let listingId: string | null = null;
    let reportedUserId: string;
    if (input.targetType === 'CHAT') {
      const conv = await tx.conversation.findUnique({ where: { id: input.targetId } });
      if (!conv) throw new AppError('Conversation not found.', 404);
      if (conv.buyerId !== reporterId && conv.sellerId !== reporterId) throw new AppError('You cannot report this conversation.', 403);
      listingId = conv.listingId;
      reportedUserId = conv.buyerId === reporterId ? conv.sellerId : conv.buyerId;
    } else if (input.targetType === 'LISTING') {
      const listing = await tx.listing.findUnique({ where: { id: input.targetId } });
      if (!listing) throw new AppError('Listing not found.', 404);
      listingId = listing.id;
      reportedUserId = listing.sellerId;
    } else {
      const user = await tx.user.findUnique({ where: { id: input.targetId }, select: { id: true } });
      if (!user) throw new AppError('User not found.', 404);
      reportedUserId = user.id;
    }
    if (reportedUserId === reporterId) throw new AppError('You cannot report yourself or your own listing.', 400);
    // PostgreSQL serializes concurrent submissions for this reporter and target, across servers.
    const key = JSON.stringify([reporterId, input.targetType, listingId, reportedUserId]);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text`;
    const target = { reporterId, targetType: input.targetType, listingId, reportedUserId };
    const existing = await tx.moderationReport.findFirst({ where: { ...target, ...(input.targetType === 'LISTING' ? { reportedUserId: undefined, OR: [{ reportedUserId }, { reportedUserId: null }] } : {}), status: 'OPEN' } });
    if (existing) return { report: existing, duplicate: true };
    const report = await tx.moderationReport.create({ data: { ...target, reason: input.reason, details: input.details || '' } });
    return { report, duplicate: false };
  });
  if (!result.duplicate) await notifyReportChange(result.report.id, reporterId);
  return { id: result.report.id, status: result.report.status, createdAt: result.report.createdAt, duplicate: result.duplicate };
}

export async function resolveReport(id: string, actor: { id: string; fullName: string }, action: 'REMOVE_LISTING' | 'WARN_USER' | 'SUSPEND_USER' | 'DISMISS', notes?: string) {
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "ModerationReport" WHERE "id" = ${id} FOR UPDATE`;
    const report = await tx.moderationReport.findUnique({ where: { id }, include: reportInclude });
    if (!report) throw new AppError('Report not found.', 404);
    if (report.status !== 'OPEN') return { report, changed: false };
    if (action === 'REMOVE_LISTING') {
      if (!report.listingId) throw new AppError('This report has no listing to remove.', 400);
      await tx.listing.update({ where: { id: report.listingId }, data: { status: 'REMOVED' } });
    }
    const reportedUserId = report.reportedUserId || (report.targetType === 'LISTING' ? report.listing?.sellerId : null);
    if (action === 'SUSPEND_USER') {
      if (!reportedUserId) throw new AppError('This report has no user to suspend.', 400);
      await tx.user.update({ where: { id: reportedUserId! }, data: { status: 'SUSPENDED' } });
      await tx.listing.updateMany({ where: { sellerId: reportedUserId!, status: 'ACTIVE' }, data: { status: 'REMOVED' } });
    }
    const updated = await tx.moderationReport.update({ where: { id }, data: { ...(reportedUserId ? { reportedUserId } : {}), status: action === 'DISMISS' ? 'DISMISSED' : 'RESOLVED', actionTaken: action, resolutionNote: notes || null, resolvedBy: actor.id, resolvedAt: new Date() }, include: reportInclude });
    await tx.auditLog.create({ data: { actorId: actor.id, actorName: actor.fullName, action: `REPORT_${action}`, targetType: report.targetType, targetName: report.listing?.title || report.reportedUser?.fullName || 'Report', notes: notes || `Report ${action.toLowerCase()} executed.` } });
    return { report: updated, changed: true };
  });
  if (result.changed) {
    if (action === 'REMOVE_LISTING' && result.report.listingId) broadcastMarketplaceEvent('listing-deleted', { id: result.report.listingId });
    if (action === 'SUSPEND_USER' && result.report.reportedUserId) {
      const listings = await prisma.listing.findMany({ where: { sellerId: result.report.reportedUserId, status: 'REMOVED' }, select: { id: true } });
      listings.forEach(listing => broadcastMarketplaceEvent('listing-deleted', { id: listing.id }));
    }
    await notifyReportChange(id, result.report.reporterId);
  }
  return formatReport(result.report);
}
