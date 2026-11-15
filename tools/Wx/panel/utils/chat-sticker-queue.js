/** 边界：串行处理可见消息的自动表情包补载，手动操作不进入此队列。 */
const waiting = [];
let active = false;

function advance() {
  if (active || !waiting.length) return;
  const { run, resolve, reject } = waiting.shift();
  active = true;
  void Promise.resolve().then(run).then(resolve, reject).finally(() => {
    active = false;
    advance();
  });
}

export function queueAutomaticChatSticker(run) {
  if (waiting.length >= 3) return Promise.resolve(false);
  return new Promise((resolve, reject) => {
    waiting.push({ run, resolve, reject });
    advance();
  });
}
