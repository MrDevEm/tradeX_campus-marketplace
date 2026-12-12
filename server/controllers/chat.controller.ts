import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../db/prisma.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { sendSuccess } from '../middleware/envelope.ts';
import { deleteChatHistory, restoreChatHistory } from '../services/chatDeletion.service.ts';
import { broadcastToConversation, broadcastToUser } from '../realtime/gateway.ts';

type SellerContext = { sellerId: string; listing: { publicSellerName: string | null } };
function publicChatRecord<T extends { deletedFor: string[]; sender?: { id: string; fullName: string } }>(message: T, context?: SellerContext) {
  const { deletedFor: _deletedFor, ...result } = message;
  if (result.sender && context?.listing.publicSellerName && result.sender.id === context.sellerId) {
    result.sender = { ...result.sender, fullName: context.listing.publicSellerName };
  }
  return result;
}

function publicConversation<T extends SellerContext & { deletedFor: string[]; seller: { fullName: string; studentProfile: unknown } }>(conversation: T) {
  const result = publicChatRecord(conversation);
  if (conversation.listing.publicSellerName) {
    result.seller = { ...result.seller, fullName: conversation.listing.publicSellerName, studentProfile: null };
  }
  return result;
}

function historyHandler(action: 'delete-message' | 'clear' | 'delete-conversation' | 'restore' | 'restore-conversation') {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.user) throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      const conversationId = String(req.params.id);
      const result = action === 'restore' || action === 'restore-conversation'
        ? await restoreChatHistory(req.user.id, conversationId, req.body.messageIds, action === 'restore-conversation')
        : await deleteChatHistory(req.user.id, conversationId, action === 'delete-message' ? String(req.params.messageId) : undefined, action === 'delete-conversation');
      // Broadcast only after commit, to every device belonging to the deleting user.
      broadcastToUser(req.user.id, 'chat-history-changed', { ...result, userId: req.user.id });
      return sendSuccess(res, result);
    } catch (error) { next(error); }
  };
}

export const chatController = {
  deleteMessage: historyHandler('delete-message'),
  clearMessages: historyHandler('clear'),
  deleteConversation: historyHandler('delete-conversation'),
  restoreMessages: historyHandler('restore'),
  restoreConversation: historyHandler('restore-conversation'),
  async markRead(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new AppError('Please sign in to read messages.', 401, 'UNAUTHORIZED');
      const id = String(req.params.id);
      const conversation = await prisma.conversation.findUnique({ where: { id } });
      if (!conversation || ![conversation.buyerId, conversation.sellerId].includes(req.user.id)) {
        throw new AppError('Conversation not found.', 404, 'NOT_FOUND');
      }
      const changed = await prisma.chatMessage.updateMany({
        where: { conversationId: id, senderId: { not: req.user.id }, read: false, NOT: { deletedFor: { has: req.user.id } } },
        data: { read: true },
      });
      if (changed.count) {
        const readMessages = await prisma.chatMessage.findMany({
          where: { conversationId: id, senderId: { not: req.user.id }, read: true, NOT: { deletedFor: { has: req.user.id } } },
          select: { id: true },
        });
        broadcastToConversation(id, 'conversation-read', { conversationId: id, messageIds: readMessages.map(message => message.id) });
      }
      return sendSuccess(res, { conversationId: id });
    } catch (error) { next(error); }
  },

  async getConversations(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }

      const conversations = await prisma.conversation.findMany({
        where: {
          OR: [{ buyerId: req.user.id }, { sellerId: req.user.id }],
          NOT: { deletedFor: { has: req.user.id } },
        },
        include: {
          listing: {
            select: {
              id: true,
              title: true,
              publicSellerName: true,
              sellerId: true,
              price: true,
              type: true,
              images: true,
              status: true,
            },
          },
          buyer: {
            select: {
              id: true,
              fullName: true,
              studentProfile: true,
            },
          },
          seller: {
            select: {
              id: true,
              fullName: true,
              studentProfile: true,
            },
          },
          messages: {
            where: { NOT: { deletedFor: { has: req.user.id } } },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
        orderBy: { lastMessageAt: 'desc' },
      });

      // Deduplicate/merge any legacy conversations between the same two users
      const seenByOtherParty = new Map<string, (typeof conversations)[number]>();
      const duplicatesByPrimary = new Map<string, { primary: (typeof conversations)[number]; dupIds: string[]; anyPinned: boolean }>();

      for (const conv of conversations) {
        const isBuyer = conv.buyerId === req.user.id;
        const otherPartyId = isBuyer ? conv.sellerId : conv.buyerId;
        const isPinned = isBuyer ? conv.pinnedByBuyer : conv.pinnedBySeller;
        const existingPrimary = seenByOtherParty.get(otherPartyId);

        if (!existingPrimary) {
          seenByOtherParty.set(otherPartyId, conv);
        } else {
          let entry = duplicatesByPrimary.get(existingPrimary.id);
          if (!entry) {
            const primaryPinned = existingPrimary.buyerId === req.user.id
              ? existingPrimary.pinnedByBuyer
              : existingPrimary.pinnedBySeller;
            entry = { primary: existingPrimary, dupIds: [], anyPinned: primaryPinned };
            duplicatesByPrimary.set(existingPrimary.id, entry);
          }
          entry.dupIds.push(conv.id);
          if (isPinned) entry.anyPinned = true;
        }
      }

      if (duplicatesByPrimary.size > 0) {
        await prisma.$transaction(async (tx) => {
          for (const { primary, dupIds, anyPinned } of duplicatesByPrimary.values()) {
            await tx.chatMessage.updateMany({
              where: { conversationId: { in: dupIds } },
              data: { conversationId: primary.id },
            });

            if (anyPinned) {
              const isPrimaryBuyer = primary.buyerId === req.user!.id;
              if (isPrimaryBuyer && !primary.pinnedByBuyer) {
                await tx.conversation.update({
                  where: { id: primary.id },
                  data: { pinnedByBuyer: true },
                });
                primary.pinnedByBuyer = true;
              } else if (!isPrimaryBuyer && !primary.pinnedBySeller) {
                await tx.conversation.update({
                  where: { id: primary.id },
                  data: { pinnedBySeller: true },
                });
                primary.pinnedBySeller = true;
              }
            }

            await tx.conversation.deleteMany({
              where: { id: { in: dupIds } },
            });
          }
        });
      }

      const uniqueConversations = Array.from(seenByOtherParty.values());

      const formatted = await Promise.all(
        uniqueConversations.map(async (conv) => {
          const isBuyer = conv.buyerId === req.user?.id;
          const otherParty = isBuyer ? conv.seller : conv.buyer;
          const unreadCount = await prisma.chatMessage.count({
            where: {
              conversationId: conv.id,
              senderId: { not: req.user?.id },
              read: false,
              NOT: { deletedFor: { has: req.user!.id } },
            },
          });

          return {
            id: conv.id,
            listingId: conv.listingId,
            listing: conv.listing,
            lastMessageAt: conv.lastMessageAt,
            pinned: isBuyer ? conv.pinnedByBuyer : conv.pinnedBySeller,
            unreadCount,
            lastMessage: conv.messages[0] ? publicChatRecord(conv.messages[0]) : null,
            participant: {
              id: otherParty.id,
              fullName: isBuyer ? conv.listing.publicSellerName || otherParty.fullName : otherParty.fullName,
              department: isBuyer && conv.listing.publicSellerName ? 'Campus seller' : otherParty.studentProfile?.department || 'Student',
              avatarUrl: isBuyer && conv.listing.publicSellerName ? null : otherParty.studentProfile?.avatarUrl || null,
              telegramUsername: isBuyer ? (otherParty.studentProfile as { telegramUsername?: string } | null)?.telegramUsername || null : null,
            },
          };
        })
      );

      return sendSuccess(res, formatted, 200, { total: formatted.length });
    } catch (err) {
      next(err);
    }
  },

  async createOrGetConversation(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }

      const { listingId } = req.body;
      const listing = await prisma.listing.findUnique({
        where: { id: String(listingId) },
      });

      if (!listing) {
        throw new AppError('Listing not found.', 404, 'NOT_FOUND');
      }

      if (listing.sellerId === req.user.id) {
        throw new AppError('You cannot initiate a chat for your own listing.', 400, 'CANNOT_CHAT_OWN_LISTING');
      }

      const existingConversation = await prisma.conversation.findFirst({
        where: {
          OR: [
            { buyerId: req.user.id, sellerId: listing.sellerId },
            { buyerId: listing.sellerId, sellerId: req.user.id },
          ],
        },
        orderBy: { lastMessageAt: 'desc' },
        include: {
          listing: { select: { id: true, title: true, price: true, type: true, images: true, status: true, sellerId: true, publicSellerName: true } },
          seller: {
            select: { id: true, fullName: true, studentProfile: true },
          },
        },
      });

      if (existingConversation) {
        await prisma.$executeRaw`UPDATE "Conversation" SET "deletedFor" = array_remove("deletedFor", ${req.user.id}) WHERE "id" = ${existingConversation.id}`;
        return sendSuccess(res, publicConversation(existingConversation), 200);
      }

      if (listing.status !== 'ACTIVE') {
        throw new AppError(
          'This listing is no longer available for new inquiries.',
          400,
          'LISTING_UNAVAILABLE'
        );
      }

      const conversation = await prisma.conversation.create({
        data: {
          listingId: String(listingId),
          buyerId: req.user.id,
          sellerId: listing.sellerId,
        },
        include: {
          listing: { select: { id: true, title: true, price: true, type: true, images: true, status: true, sellerId: true, publicSellerName: true } },
          seller: {
            select: { id: true, fullName: true, studentProfile: true },
          },
        },
      });

      return sendSuccess(res, publicConversation(conversation), 201);
    } catch (err) {
      next(err);
    }
  },

  async getMessages(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }

      const { id } = req.params;
      const conversation = await prisma.conversation.findUnique({
        where: { id: String(id) },
        include: { listing: { select: { publicSellerName: true } } },
      });

      if (!conversation) {
        throw new AppError('Conversation not found.', 404, 'NOT_FOUND');
      }

      if (conversation.buyerId !== req.user.id && conversation.sellerId !== req.user.id) {
        throw new AppError('Access to this conversation is forbidden.', 403, 'FORBIDDEN');
      }

      // Mark unread messages sent by the other party as read
      const readResult = await prisma.chatMessage.updateMany({
        where: {
          conversationId: String(id),
          senderId: { not: req.user.id },
          read: false,
          NOT: { deletedFor: { has: req.user.id } },
        },
        data: { read: true },
      });

      if (readResult.count) {
        const readMessages = await prisma.chatMessage.findMany({
          where: { conversationId: String(id), senderId: { not: req.user.id }, read: true, NOT: { deletedFor: { has: req.user.id } } },
          select: { id: true },
        });
        broadcastToConversation(String(id), 'conversation-read', { conversationId: String(id), messageIds: readMessages.map(message => message.id) });
      }

      const messages = await prisma.chatMessage.findMany({
        where: { conversationId: String(id), NOT: { deletedFor: { has: req.user.id } } },
        include: {
          sender: {
            select: { id: true, fullName: true },
          },
          meetupSpot: true,
        },
        orderBy: { createdAt: 'asc' },
      });

      return sendSuccess(res, messages.map(message => publicChatRecord(message, conversation)), 200, { total: messages.length });
    } catch (err) {
      next(err);
    }
  },

  async sendMessage(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      }

      const { id } = req.params;
      const { text, img, isMeetupProposal, meetupSpotId, idempotencyKey: bodyIdempotencyKey } = req.body;
      const rawIdempotencyKey = (req.header('Idempotency-Key') || bodyIdempotencyKey || '').trim();
      const idempotencyKey = rawIdempotencyKey ? rawIdempotencyKey.slice(0, 128) : null;

      const conversation = await prisma.conversation.findUnique({
        where: { id: String(id) },
        include: { listing: { select: { publicSellerName: true } } },
      });

      if (!conversation) {
        throw new AppError('Conversation not found.', 404, 'NOT_FOUND');
      }

      if (conversation.buyerId !== req.user.id && conversation.sellerId !== req.user.id) {
        throw new AppError('Access to this conversation is forbidden.', 403, 'FORBIDDEN');
      }

      if (idempotencyKey) {
        const existingMessage = await prisma.chatMessage.findUnique({
          where: {
            conversationId_senderId_idempotencyKey: {
              conversationId: String(id),
              senderId: req.user.id,
              idempotencyKey,
            },
          },
          include: {
            sender: { select: { id: true, fullName: true } },
            meetupSpot: true,
          },
        });
        if (existingMessage) {
          if (existingMessage.deletedFor.includes(req.user.id)) {
            throw new AppError('This message was deleted. Please send a new message.', 409, 'MESSAGE_DELETED');
          }
          return sendSuccess(res, publicChatRecord(existingMessage, conversation), 200);
        }
      }

      let message;
      try {
        message = await prisma.chatMessage.create({
          data: {
            conversationId: String(id),
            senderId: req.user.id,
            text: String(text),
            ...(img ? { mediaUrl: String(img) } : {}),
            isMeetupProposal: Boolean(isMeetupProposal),
            meetupSpotId: meetupSpotId ? String(meetupSpotId) : null,
            ...(idempotencyKey ? { idempotencyKey } : {}),
          },
          include: {
            sender: { select: { id: true, fullName: true } },
            meetupSpot: true,
          },
        });
      } catch (createErr) {
        const errCode = (createErr as { code?: string })?.code;
        if (idempotencyKey && errCode === 'P2002') {
          const existingMessage = await prisma.chatMessage.findUnique({
            where: {
              conversationId_senderId_idempotencyKey: {
                conversationId: String(id),
                senderId: req.user.id,
                idempotencyKey,
              },
            },
            include: {
              sender: { select: { id: true, fullName: true } },
              meetupSpot: true,
            },
          });
          if (existingMessage) {
            if (existingMessage.deletedFor.includes(req.user.id)) {
              throw new AppError('This message was deleted. Please send a new message.', 409, 'MESSAGE_DELETED');
            }
            return sendSuccess(res, publicChatRecord(existingMessage, conversation), 200);
          }
        }
        throw createErr;
      }

      // Update conversation lastMessageAt
      await prisma.conversation.update({
        where: { id: String(id) },
        data: { lastMessageAt: new Date(), deletedFor: [] },
      });

      const senderName = conversation.sellerId === req.user.id
        ? conversation.listing.publicSellerName || req.user.fullName
        : req.user.fullName;
      // Notify the recipient
      const recipientId = conversation.buyerId === req.user.id ? conversation.sellerId : conversation.buyerId;
      const notif = await prisma.campusNotification.create({
        data: {
          userId: recipientId,
          type: 'CHAT',
          title: `New message from ${senderName}`,
          message: text.slice(0, 100),
          entityId: String(id),
        },
      });

      // Real-time WebSocket broadcasts
      const messagePayload = {
        id: message.id,
        conversationId: String(id),
        senderId: req.user.id,
        senderName,
        text: message.text,
        mediaUrl: message.mediaUrl,
        isMeetupProposal: message.isMeetupProposal,
        meetupSpot: message.meetupSpot,
        createdAt: message.createdAt,
      };
      broadcastToConversation(String(id), 'new-message', messagePayload);
      broadcastToUser(recipientId, 'new-message', messagePayload);

      broadcastToUser(recipientId, 'new-notification', {
        id: notif.id,
        type: 'CHAT',
        title: notif.title,
        message: notif.message,
        entityId: String(id),
        createdAt: notif.createdAt,
      });

      return sendSuccess(res, publicChatRecord(message, conversation), 201);
    } catch (err) {
      next(err);
    }
  },

  async editMessage(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
      const conversationId = String(req.params.id);
      const messageId = String(req.params.messageId);
      const text = String(req.body.text || '').trim();
      const message = await prisma.chatMessage.findFirst({
        where: { id: messageId, conversationId, senderId: req.user.id, NOT: { deletedFor: { has: req.user.id } } },
        include: { sender: { select: { id: true, fullName: true } }, meetupSpot: true, conversation: { include: { listing: { select: { publicSellerName: true } } } } },
      });
      if (!message) throw new AppError('Message not found or cannot be edited.', 404, 'NOT_FOUND');
      const updated = await prisma.chatMessage.update({
        where: { id: messageId },
        data: { text, edited: true, editedAt: new Date() },
        include: { sender: { select: { id: true, fullName: true } }, meetupSpot: true, conversation: { include: { listing: { select: { publicSellerName: true } } } } },
      });
      const payload = {
        id: updated.id,
        conversationId,
        senderId: updated.senderId,
        text: updated.text,
        mediaUrl: updated.mediaUrl,
        edited: updated.edited,
        editedAt: updated.editedAt,
        isMeetupProposal: updated.isMeetupProposal,
        meetupSpot: updated.meetupSpot,
      };
      broadcastToConversation(conversationId, 'message-edited', payload);
      return sendSuccess(res, publicChatRecord(updated, { sellerId: updated.conversation.sellerId, listing: updated.conversation.listing }), 200);
    } catch (error) { next(error); }
  },

  async getMeetupSpots(req: Request, res: Response, next: NextFunction) {
    try {
      let spots: unknown[] = [];
      try {
        spots = await prisma.campusMeetupSpot.findMany();
      } catch {
        // Fallback to static campus safe exchange zones if DB is offline
      }

      if (!spots || spots.length === 0) {
        spots = [
          {
            id: 'spot-lib',
            name: 'Main Library Plaza (North Entrance)',
            description: 'Well-lit central campus area with security presence and CCTV coverage.',
            safetyRating: 'Verified Safe Zone • High Foot Traffic',
            landmark: 'Opposite Academic Quadrangle',
          },
          {
            id: 'spot-union',
            name: 'Student Union Lounge (Ground Floor)',
            description: 'Open indoor student area with daylight hours and campus Wi-Fi.',
            safetyRating: 'Verified Safe Zone • Daytime Access',
            landmark: 'Ground Floor Atrium',
          },
          {
            id: 'spot-gate1',
            name: 'Campus Gate 1 Security Checkpoint',
            description: 'University security staff present 24/7; safest exchange spot for high-value items.',
            safetyRating: 'Highest Security • 24/7 Monitored',
            landmark: 'Main Campus Guard Pavilion',
          },
          {
            id: 'spot-cafe',
            name: 'Central Campus Cafeteria Entrance',
            description: 'Active student gathering point during lunchtime and late afternoon.',
            safetyRating: 'Verified Safe Zone • Peak Hours',
            landmark: 'Near Student Services Building',
          },
        ];
      }

      return sendSuccess(res, spots, 200, { total: spots.length });
    } catch (err) {
      next(err);
    }
  },
};
