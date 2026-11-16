import { createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Boundary: local per-account copies of messages observed by the history reader. */
const accountKey = accountId => createHash('sha256').update(accountId).digest('hex');
const latestRows = `SELECT message FROM messages WHERE account = ? AND chat = ?
  ORDER BY CAST(json_extract(message, '$.createTime') AS INTEGER) DESC, server_id DESC LIMIT ?`;

function withoutRuntimeMedia(message) {
  const { imagePreviewUrl, stickerPreviewUrl, stickerLoadId, recalledMessage, ...record } = message;
  if (String(record.type) === '49' && !record.quote) record.content = '';
  return record;
}

export function createChatArchive(directory) {
  const path = join(directory, 'chat-archive.sqlite');
  let database, save, saveQuote, find;

  function open() {
    mkdirSync(directory, { recursive: true });
    database = new DatabaseSync(path, { timeout: 2000 });
    database.exec(`CREATE TABLE IF NOT EXISTS messages (
      account TEXT NOT NULL,
      chat TEXT NOT NULL,
      server_id TEXT NOT NULL,
      message TEXT NOT NULL,
      PRIMARY KEY (account, chat, server_id)
    ) WITHOUT ROWID`);
    save = database.prepare('INSERT OR IGNORE INTO messages VALUES (?, ?, ?, ?)');
    saveQuote = database.prepare(`INSERT INTO messages VALUES (?, ?, ?, ?)
      ON CONFLICT(account, chat, server_id) DO UPDATE SET message = excluded.message
      WHERE json_type(messages.message, '$.quote') IS NULL`);
    find = database.prepare('SELECT message FROM messages WHERE account = ? AND chat = ? AND server_id = ?');
  }

  return {
    latest(accountId, chatId, limit) {
      if (!database && !existsSync(path)) return [];
      const reader = database || new DatabaseSync(path, { readOnly: true });
      try {
        return reader.prepare(latestRows).all(accountKey(accountId), chatId, limit)
          .map(row => withoutRuntimeMedia(JSON.parse(row.message)));
      } finally {
        if (!database) reader.close();
      }
    },
    remember(accountId, chatId, messages, record) {
      if (!messages.length || (!record && !messages.some(message => message.recalled))) return messages;
      if (!database) open();
      const account = accountKey(accountId);
      if (record) {
        database.exec('BEGIN IMMEDIATE');
        try {
          for (const message of messages) {
            if (message.serverId === '0' || message.recalled) continue;
            const insert = message.quote ? saveQuote : save;
            insert.run(account, chatId, message.serverId, JSON.stringify(withoutRuntimeMedia(message)));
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
        return original ? { ...message, recalledMessage: withoutRuntimeMedia(JSON.parse(original.message)) } : message;
      });
    },
    close() { database?.close(); },
  };
}
