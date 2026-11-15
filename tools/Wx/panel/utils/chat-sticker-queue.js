/** 边界：串行调度自动表情包补载，开始时由消息组件重新确认可见性。 */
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
  return new Promise((resolve, reject) => {
    waiting.push({ run, resolve, reject });
    advance();
  });
}
