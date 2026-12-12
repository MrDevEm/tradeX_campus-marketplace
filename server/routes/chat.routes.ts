import { conversationReport } from './report.routes.ts';
import { Router } from 'express';
import { chatController } from '../controllers/chat.controller.ts';
import { authenticateToken } from '../middleware/auth.ts';
import { validateBody } from '../middleware/validate.ts';
import { createConversationSchema, editMessageSchema, sendMessageSchema, restoreChatHistorySchema } from '../validators/dev3.validator.ts';

export const chatRouter = Router();

// Root paths when mounted at /api/conversations
chatRouter.get(
  '/',
  authenticateToken,
  chatController.getConversations
);

chatRouter.post(
  '/',
  authenticateToken,
  validateBody(createConversationSchema),
  chatController.createOrGetConversation
);

chatRouter.get(
  '/:id/messages',
  authenticateToken,
  chatController.getMessages
);

chatRouter.post(
  '/:id/messages',
  authenticateToken,
  validateBody(sendMessageSchema),
  chatController.sendMessage
);

chatRouter.patch(
  '/:id/messages/:messageId',
  authenticateToken,
  validateBody(editMessageSchema),
  chatController.editMessage
);

// Aliases when mounted at /api/chat
chatRouter.get(
  '/conversations',
  authenticateToken,
  chatController.getConversations
);

chatRouter.post(
  '/conversations',
  authenticateToken,
  validateBody(createConversationSchema),
  chatController.createOrGetConversation
);

chatRouter.get(
  '/conversations/:id/messages',
  authenticateToken,
  chatController.getMessages
);

chatRouter.post(
  '/conversations/:id/messages',
  authenticateToken,
  validateBody(sendMessageSchema),
  chatController.sendMessage
);

chatRouter.patch(
  '/conversations/:id/messages/:messageId',
  authenticateToken,
  validateBody(editMessageSchema),
  chatController.editMessage
);

chatRouter.get(
  '/meetup-spots',
  chatController.getMeetupSpots
);

// The same persistence handlers serve both /api/conversations and /api/chat/conversations.
for (const prefix of ['', '/conversations']) {
  chatRouter.post(`${prefix}/:id/read`, authenticateToken, chatController.markRead);
  chatRouter.delete(`${prefix}/:id/messages/:messageId`, authenticateToken, chatController.deleteMessage);
  chatRouter.delete(`${prefix}/:id/messages`, authenticateToken, chatController.clearMessages);
  chatRouter.delete(`${prefix}/:id`, authenticateToken, chatController.deleteConversation);
  chatRouter.post(`${prefix}/:id/messages/restore`, authenticateToken, validateBody(restoreChatHistorySchema), chatController.restoreMessages);
  chatRouter.post(`${prefix}/:id/restore`, authenticateToken, validateBody(restoreChatHistorySchema), chatController.restoreConversation);
}

chatRouter.post('/:id/report', ...conversationReport);
chatRouter.post('/conversations/:id/report', ...conversationReport);
