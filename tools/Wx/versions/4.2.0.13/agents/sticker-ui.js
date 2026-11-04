/** Boundary: 4.2.0.13 Qt-thread scheduling and existing native sticker models.
 * Cache-owned Wrap pairs stay internal; callers re-read them on the GUI thread.
 * Qt callback code remains owned by this resident script through client exit. */
Object.assign(PREFIX, { '2b6740': '55 41 56 56 57 53 48 83 ec 70 48 8d 6c 24 70 48 c7 45 f8 fe ff ff ff 48' });
const stickerQtOwners = new Set();
function stickerReadable(pointer, length, label = 'sticker') {
 if (pointer.isNull() || !Number.isSafeInteger(length) || length < 1 || length > 4 * 1024 * 1024) throw Error('E_STICKER_READ:' + label);
 const region = Process.findRangeByAddress(pointer);
 if (!region || !region.protection.includes('r') || pointer.add(length).compare(region.base.add(region.size)) > 0) throw Error('E_STICKER_REGION:' + label);
 return pointer;
}
function stickerPointer(address) { return stickerReadable(address, 8, 'sticker-pointer').readPointer(); }
function stickerType(object, base, rva) { return !object.isNull() && stickerPointer(object).equals(base.add(rva)); }
function stickerQString(address, expectedLength) {
 const header = stickerReadable(stickerPointer(address), 24, 'sticker-qstring');
 const length = header.add(4).readS32();
 if (expectedLength !== undefined && length !== expectedLength) return null;
 if (length < 0 || length > 256) throw Error('E_STICKER_QSTRING');
 return length ? stickerReadable(header.add(header.add(16).readS64().toNumber()), length * 2, 'sticker-qstring-data').readUtf16String(length) : '';
}
function stickerFavoritePairs() {
 const base = moduleVerified().base, pairs = [];
 const holder = stickerPointer(base.add(0xbd10b10));
 if (holder.isNull()) return pairs;
 const cell = stickerReadable(stickerPointer(holder.add(16)), 24, 'sticker-root');
 let context = cell.readPointer();
 if (!stickerType(context, base, 0x94ca098)) {
  const control = cell.add(8).readPointer();
  context = !control.isNull() && stickerReadable(control, 8, 'sticker-context-owner').add(4).readS32() > 0 ? cell.add(16).readPointer() : ptr(0);
 }
 if (!stickerType(context, base, 0x94ca098)) return pairs;
 const hash = stickerReadable(stickerPointer(context.add(16)), 40, 'sticker-context-map');
 const size = hash.add(20).readS32(), bucketCount = hash.add(32).readS32(), buckets = hash.add(8).readPointer();
 if (size < 0 || size > 4096 || bucketCount < 0 || bucketCount > 65536) throw Error('E_STICKER_CONTEXT_MAP');
 const hashNodes = new Set();
 for (let bucket = 0; bucket < bucketCount; bucket++) {
  let node = stickerPointer(buckets.add(bucket * 8));
  while (!node.isNull() && !node.equals(hash) && !hashNodes.has(node.toString())) {
   hashNodes.add(node.toString());
   if (hashNodes.size > size) throw Error('E_STICKER_CONTEXT_CHANGED');
   const component = stickerPointer(node.add(24));
   if (stickerType(component, base, 0x9194df8)) {
    const service = stickerPointer(component.add(0xb8));
    if (stickerType(service, base, 0x9194d18)) {
     const store = stickerPointer(service.add(16));
     if (stickerType(store, base, 0x94f0bb8)) {
      const map = stickerPointer(store.add(24)), nodes = new Set(), stack = [stickerPointer(map.add(16))];
      while (stack.length) {
       const entry = stack.pop();
       if (entry.isNull() || entry.equals(map) || nodes.has(entry.toString())) continue;
       nodes.add(entry.toString());
       if (nodes.size > 4096) throw Error('E_STICKER_GROUP_MAP');
       if (stickerQString(entry.add(24), 20) === 'xWechat-Fav-Emoticon') {
        const list = stickerReadable(stickerPointer(entry.add(32)), 16, 'sticker-list');
        const begin = list.add(8).readS32(), end = list.add(12).readS32();
        if (begin < 0 || end < begin || end - begin > 4096) throw Error('E_STICKER_LIST');
        for (let index = begin; index < end; index++) {
         const pair = stickerReadable(stickerPointer(list.add(16 + index * 8)), 16, 'sticker-wrap-pair');
         const wrap = pair.readPointer(), owner = pair.add(8).readPointer();
         if (!wrap.isNull() && !owner.isNull() && stickerReadable(owner, 12, 'sticker-wrap-owner').add(8).readS32() > 0) pairs.push(pair);
        }
        if (!stickerPointer(entry.add(32)).equals(list) || list.add(8).readS32() !== begin || list.add(12).readS32() !== end) throw Error('E_STICKER_LIST_CHANGED');
       }
       stack.push(stickerPointer(entry.add(8)), stickerPointer(entry.add(16)));
      }
     }
    }
   }
   node = stickerPointer(node);
  }
 }
 return pairs;
}
function stickerWrap(key) {
 return stickerFavoritePairs().find(pair => stickerQString(pair.readPointer(), 20) === 'xWechat-Fav-Emoticon' && stickerQString(pair.readPointer().add(8)) === key) || null;
}
function stickerCatalogItems() {
 return stickerFavoritePairs().flatMap(pair => {
  const wrap = stickerReadable(pair.readPointer(), 32, 'sticker-wrap');
  if (stickerQString(wrap, 20) !== 'xWechat-Fav-Emoticon') return [];
  const key = stickerQString(wrap.add(8)), model = wrap.add(16).readPointer(), owner = wrap.add(24).readPointer();
  if (!key || model.isNull() || owner.isNull() || stickerReadable(owner, 12, 'sticker-model-owner').add(8).readS32() <= 0) return [];
  const identifier = text(model.add(16), 256, 'sticker-identifier') || '';
  const identifiers = [key.toLowerCase(), identifier.toLowerCase()];
  const defaultId = identifiers.includes('dice_emoticon_md5') || identifiers.includes('08f223fa83f1ca34e143d1e580252c7c') ? 'dice'
   : identifiers.includes('jsb_emoticon_md5') || identifiers.includes('9bd1281af3a31710a45b84d736363691') ? 'rock-paper-scissors' : null;
  const title = defaultId === 'dice' ? '骰子' : defaultId === 'rock-paper-scissors' ? '剪刀石头布' : '收藏表情';
  return [{ key, ...(/^[a-f0-9]{32}$/i.test(identifier) ? { md5: identifier.toLowerCase() } : {}), kind: 'sticker', title,
   groupId: defaultId ? 'default-games' : 'favorites', ...(defaultId ? { defaultId } : {}) }];
 });
}

function stickerRootContext() {
 const base = moduleVerified().base, holder = stickerPointer(base.add(0xbd10b10));
 const cell = stickerPointer(holder.add(0x10));
 let context = stickerPointer(cell);
 if (!stickerType(context, base, 0x94ca098)) context = stickerPointer(cell.add(0x10));
 if (!stickerType(context, base, 0x94ca098)) throw Error('E_STICKER_QT_CONTEXT');
 return context;
}
function stickerVerifyAccount() {
 const owner = pair();
 try {
  fn(0x47220, 'pointer', ['pointer'])(owner);
  const account = owner.readPointer(), base = moduleVerified().base;
  if (!binding || !stickerType(account, base, 0x90d7fe8) || account.toString() !== binding.account || text(account.add(0x48)) !== binding.self) throw Error('E_ACCOUNT_CHANGED');
 } finally { release(owner); }
}
function stickerInputView() {
 const base = moduleVerified().base, window = stickerPointer(stickerRootContext().add(0x28));
 if (!stickerType(window, base, 0x919b988)) throw Error('E_STICKER_WINDOW');
 const pending = [window], visited = new Set();
 while (pending.length) {
  const object = pending.shift();
  if (object.isNull() || visited.has(object.toString())) continue;
  visited.add(object.toString());
  if (visited.size > 4096) throw Error('E_STICKER_WIDGET_TREE');
  if (stickerType(object, base, 0x946a688)) {
   const input = stickerPointer(object.add(0x288));
   if (stickerType(input, base, 0x9463b88)) return input;
  }
  const data = stickerPointer(object.add(8)), list = stickerPointer(data.add(0x18));
  const begin = list.add(8).readS32(), end = list.add(12).readS32();
  if (begin < 0 || end < begin || end - begin > 4096) throw Error('E_STICKER_WIDGET_LIST');
  for (let index = begin; index < end; index++) pending.push(stickerPointer(list.add(0x10 + index * 8)));
 }
 throw Error('E_STICKER_CHAT_UNAVAILABLE');
}
function stickerOnGui(action) {
 const context = stickerRootContext(), captured = binding;
 return new Promise((resolve, reject) => {
  const owner = { slot: Memory.alloc(16), ran: false };
  owner.slot.writeByteArray(new Uint8Array(16)); owner.slot.writeS32(1);
  owner.callback = new NativeCallback((operation, slot, receiver, args, result) => {
   try {
    if (operation === 1) {
     owner.ran = true;
     if (binding !== captured || !receiver.equals(context)) throw Error('E_ACCOUNT_CHANGED');
     stickerVerifyAccount();
     resolve(action());
    } else if (operation === 0 && !owner.ran) reject(Error('E_STICKER_QT_CANCELLED'));
    else if (operation === 2 && !result.isNull()) result.writeU8(0);
   } catch (error) { reject(error); }
  }, 'void', ['int', 'pointer', 'pointer', 'pointer', 'pointer'], 'win64');
  stickerQtOwners.add(owner); owner.slot.add(8).writePointer(owner.callback);
  if (!fn(0x2b6740, 'bool', ['pointer', 'pointer', 'int', 'pointer'])(context, owner.slot, 2, ptr(0))) reject(Error('E_STICKER_QT_REJECTED'));
 });
}
