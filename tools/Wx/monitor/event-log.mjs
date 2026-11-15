import { appendFile, mkdir, readFile, rename, stat, unlink } from 'node:fs/promises';
import { appendFileSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { diagnosticRecord, isErrorEvent } from './log-fields.mjs';

/**
 * Boundary: bounded local JSONL diagnostics, serialized rotation and emergency synchronous exit records.
 * Callers pass only fixed event names and the allowlisted metadata; raw data is never serialized.
 */
export function createEventLog({ directory, maxBytes = 1024 * 1024, maxFiles = 5, now = Date.now } = {}) {
  if (!directory) throw new TypeError('A local diagnostic directory is required.');
  const limit = Math.max(256, Math.min(Number(maxBytes) || 1024 * 1024, 16 * 1024 * 1024));
  const files = Math.max(1, Math.min(Math.trunc(Number(maxFiles) || 5), 10));
  const path = index => join(directory, index ? `monitor.${index}.jsonl` : 'monitor.jsonl');
  let queue = Promise.resolve();
  let status = { available: true, code: null };
  let closed = false;
  async function rotate(bytes) {
    let size = 0;
    try { size = (await stat(path(0))).size; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!size || size + bytes <= limit) return;
    await unlink(path(files - 1)).catch(error => { if (error.code !== 'ENOENT') throw error; });
    for (let index = files - 2; index >= 0; index--) {
      await rename(path(index), path(index + 1)).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  }
  function record(type, details = {}) {
    if (closed) return Promise.resolve(false);
    if (!isErrorEvent(type, details)) return Promise.resolve(true);
    let line;
    try { line = `${JSON.stringify(diagnosticRecord(type, details, now))}\n`; }
    catch { return Promise.resolve(false); }
    const operation = queue.then(async () => {
      await mkdir(directory, { recursive: true });
      await rotate(Buffer.byteLength(line));
      await appendFile(path(0), line, { encoding: 'utf8', mode: 0o600 });
      status = { available: true, code: null };
      return true;
    }).catch(error => { status = { available: false, code: error.code || 'LOG_WRITE_FAILED' }; return false; });
    queue = operation;
    return operation;
  }
  function recordSync(type, details = {}) {
    if (closed) return false;
    if (!isErrorEvent(type, details)) return true;
    try {
      const line = `${JSON.stringify(diagnosticRecord(type, details, now))}\n`;
      mkdirSync(directory, { recursive: true });
      let size = 0;
      try { size = statSync(path(0)).size; } catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (size && size + Buffer.byteLength(line) > limit) {
        try { unlinkSync(path(files - 1)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        for (let index = files - 2; index >= 0; index--) {
          try { renameSync(path(index), path(index + 1)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
      }
      appendFileSync(path(0), line, { encoding: 'utf8', mode: 0o600 });
      return true;
    } catch (error) { status = { available: false, code: error.code || 'LOG_WRITE_FAILED' }; return false; }
  }
  async function readRecent(limit = 200, filter = () => true) {
    await queue;
    const records = [];
    for (let index = files - 1; index >= 0; index--) {
      let contents;
      try { contents = await readFile(path(index), 'utf8'); }
      catch (error) {
        if (error.code === 'ENOENT') continue;
        throw Object.assign(new Error('诊断记录暂不可读取。'), { code: 'DIAGNOSTICS_READ_FAILED' });
      }
      for (const line of contents.split('\n')) {
        if (!line.trim()) continue;
        try {
          const record = JSON.parse(line);
          if (isErrorEvent(record.type, record) && filter(record)) records.push({ ...record, level: 'error' });
        } catch { /* An interrupted final write is not a complete record. */ }
      }
    }
    return records.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(-limit);
  }
  return {
    record, recordSync, readRecent,
    getStatus: () => ({ ...status }),
    flush: () => queue,
    async dispose() { closed = true; await queue; },
  };
}
