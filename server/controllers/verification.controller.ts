import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../db/prisma.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { sendSuccess } from '../middleware/envelope.ts';

export const verificationController = {
  async uploadId(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }

      const { idDocument, idDocumentDataUrl, fullName, studentId, department, academicYear, telegramUsername } = req.body;
      const documentUrl = idDocument || idDocumentDataUrl;

      // Update student profile if metadata provided
      if (studentId || department || academicYear || telegramUsername) {
        await prisma.studentProfile.upsert({
          where: { userId: req.user.id },
          create: {
            userId: req.user.id,
            studentId: studentId || `ID-${Date.now().toString().slice(-6)}`,
            department: department || 'General Studies',
            academicYear: academicYear || 'Current Student',
            ...(telegramUsername ? { telegramUsername: telegramUsername.replace(/^@/, '').trim() } : {}),
          },
          update: {
            ...(studentId ? { studentId } : {}),
            ...(department ? { department } : {}),
            ...(academicYear ? { academicYear } : {}),
            ...(telegramUsername ? { telegramUsername: telegramUsername.replace(/^@/, '').trim() } : {}),
          },
        });
      }

      // Profile-only completion (no manual ID photo) auto-approves the student immediately
      // since Google Auth students no longer require manual admin approval.
      const nextStatus = documentUrl ? 'PENDING_APPROVAL' : 'APPROVED';
      const isAutoApproved = nextStatus === 'APPROVED';

      // Create verification request record
      const verification = await prisma.verificationRequest.create({
        data: {
          userId: req.user.id,
          idDocumentUrl: documentUrl || 'PROFILE_SUBMITTED',
          status: nextStatus,
        },
      });

      // Update user profile & status
      await prisma.user.update({
        where: { id: req.user.id },
        data: {
          ...(fullName ? { fullName } : {}),
          status: nextStatus,
          studentIdVerified: isAutoApproved,
          rejectionReason: null,
        },
      });

      return sendSuccess(
        res,
        {
          id: verification.id,
          userId: verification.userId,
          status: nextStatus,
          badge: isAutoApproved ? 'Verified Student' : 'Pending Review',
          emailConfirmed: true,
          idDocumentUploaded: Boolean(documentUrl),
          rejectionReason: null,
          feeTier: '0% Student Tier',
          submittedAt: verification.submittedAt,
          idDocumentUrl: verification.idDocumentUrl,
          message: documentUrl
            ? 'Student ID uploaded successfully. Awaiting campus admin approval.'
            : 'Student profile completed and verified.',
        },
        201
      );
    } catch (err) {
      next(err);
    }
  },

  async getStatus(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }

      const latestRequest = await prisma.verificationRequest.findFirst({
        where: { userId: req.user.id },
        orderBy: { submittedAt: 'desc' },
      });

      const user = await prisma.user.findUnique({
        where: { id: req.user.id },
        include: { studentProfile: true },
      });

      return sendSuccess(res, {
        status: user?.status || 'PENDING_EMAIL_VERIFICATION',
        studentIdVerified: user?.studentIdVerified || false,
        rejectionReason: user?.rejectionReason || latestRequest?.rejectionReason || null,
        studentProfile: user?.studentProfile || null,
        latestRequest: latestRequest
          ? {
              id: latestRequest.id,
              status: latestRequest.status,
              submittedAt: latestRequest.submittedAt,
              reviewedAt: latestRequest.reviewedAt,
              rejectionReason: latestRequest.rejectionReason,
            }
          : null,
      });
    } catch (err) {
      next(err);
    }
  },
};
