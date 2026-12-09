import { expect, it } from 'vitest';
import { chatRouter } from '../../server/routes/chat.routes';
it('registers a persistent, authenticated conversation report endpoint', () => {
  const route = chatRouter.stack.find(layer => layer.route?.path === '/:id/report' && layer.route.methods.post);
  expect(route, 'Missing report POST route').toBeDefined();
  expect(route!.route.stack[0].handle.name).toBe('authenticateToken');
});
