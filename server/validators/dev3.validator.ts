import { z } from 'zod';

export const uploadIdSchema = z
  .object({
    idDocument: z.string().optional(),
    idDocumentDataUrl: z.string().optional(),
    fullName: z.string().trim().min(2, 'Full name is required').optional(),
    studentId: z.string().trim().optional(),
    department: z.string().trim().optional(),
    academicYear: z.string().trim().optional(),
    telegramUsername: z.string().trim().regex(/^[a-zA-Z0-9_]{5,32}$/, 'Telegram usernames must be 5–32 characters and contain only letters, numbers, or underscores.').optional(),
  })
  .refine((data) => Boolean(data.idDocument || data.idDocumentDataUrl || (data.department && data.academicYear)), {
    message: 'Student profile details or ID document are required',
    path: ['department'],
  });

export const createConversationSchema = z.object({
  listingId: z.string().uuid('Valid listing ID is required').or(z.string().min(1)),
});

export const sendMessageSchema = z.object({
  text: z.string().min(1, 'Message text cannot be empty'),
  img: z.string().trim().max(2_000_000).optional(),
  isMeetupProposal: z.boolean().optional(),
  meetupSpotId: z.string().optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

export const editMessageSchema = z.object({
  text: z.string().trim().min(1, 'Message text cannot be empty').max(10000),
});

export const reviewVerificationSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT']),
  rejectionReason: z.string().optional(),
  notes: z.string().optional(),
});

export const updateStudentStatusSchema = z.object({
  status: z.enum(['APPROVED', 'SUSPENDED', 'REJECTED']),
  reason: z.string().optional(),
});

export const moderationActionSchema = z.object({
  action: z.enum(['REMOVE_LISTING', 'WARN_USER', 'SUSPEND_USER', 'DISMISS']),
  resolutionNote: z.string().optional(),
});

export const restoreChatHistorySchema = z.object({
  messageIds: z.array(z.string().min(1).max(128)).max(100000),
});
