import { describe, expect, it } from 'vitest';
import { chatRouter } from '../../server/routes/chat.routes';

describe('Persistent chat deletion routes', () => {
  it.each(['/:id/messages/:messageId', '/:id/messages', '/:id', '/conversations/:id/messages/:messageId', '/conversations/:id/messages', '/conversations/:id'])(
    'registers an authenticated DELETE handler for %s', path => {
      const layer = chatRouter.stack.find(layer => layer.route?.path === path && layer.route?.methods.delete);
      expect(layer, `Missing DELETE ${path}`).toBeDefined();
      expect(layer!.route.stack[0].handle.name).toBe('authenticateToken');
    }
  );
});
