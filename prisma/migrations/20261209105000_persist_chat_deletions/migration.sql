-- Keep per-user deletions across sessions/devices while preserving the other participant's history and explicit Undo.
ALTER TABLE "Conversation" ADD COLUMN "deletedFor" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ChatMessage" ADD COLUMN "deletedFor" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
