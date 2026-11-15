import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Boundary: local per-account copies of messages observed by the history reader. */
export function createChatArchive(directory) {
  let database, save, find;

  function open() {
    mkdirSync(directory, { recursive: true });
    database = new DatabaseSync(join(directory, 'chat-archive.sqlite'), { timeout: 2000 });
    database.exec(`CREATE TABLE IF NOT EXISTS messages (
      account TEXT NOT NULL,
      chat TEXT NOT NULL,
      server_id TEXT NOT NULL,
      message TEXT NOT NULL,
      PRIMARY KEY (account, chat, server_id)
    ) WITHOUT ROWID`);
    save = database.prepare('INSERT OR IGNORE INTO messages VALUES (?, ?, ?, ?)');
    find = database.prepare('SELECT message FROM messages WHERE account = ? AND chat = ? AND server_id = ?');
  }

  return {
    remember(accountId, chatId, messages, record) {
      if (!messages.length || (!record && !messages.some(message => message.recalled))) return messages;
      if (!database) open();
      const account = createHash('sha256').update(accountId).digest('hex');
      if (record) {
        database.exec('BEGIN IMMEDIATE');
        try {
          for (const message of messages) {
            if (message.serverId !== '0' && !message.recalled) save.run(account, chatId, message.serverId, JSON.stringify(message));
          }
          database.exec('COMMIT');
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
      }
      return messages.map(message => {
        if (!message.recalled) return message;
        const original = find.get(account, chatId, message.recalledServerId || message.serverId);
        return original ? { ...message, recalledMessage: JSON.parse(original.message) } : message;
      });
    },
    close() { database?.close(); },
  };
}
