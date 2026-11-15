/** 边界：按进程生命周期合并 Windows 故障证据，保留实际故障时间。 */
export function diagnosticTimeline(records) {
  const crashes = new Map();
  const events = [];
  for (const record of records) {
    if (record.type !== 'workspace.crash.event' || !record.pid || !record.startedAt) {
      events.push(record);
      continue;
    }
    const key = `${record.pid}:${record.startedAt}`;
    if (!crashes.has(key)) crashes.set(key, { record, windowsEvents: new Set() });
    const crash = crashes.get(key);
    if (record.eventId === 1000 && crash.record.eventId !== 1000) crash.record = record;
    crash.windowsEvents.add(record.eventId);
  }
  for (const { record, windowsEvents } of crashes.values()) {
    events.push({ ...record, windowsEvents: [...windowsEvents].sort().join(' / ') });
  }
  return events.sort((a, b) => Date.parse(b.time || b.at) - Date.parse(a.time || a.at));
}
