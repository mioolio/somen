/** Boundary: read one known conversation through the exact 4.2.0.13 native history ABI.
 * Callback-owned DTOs are copied synchronously for chat history and received stickers. */
// 4.2 offline proof: entry 0x56e5830; result destructor 0x56e6ff0,
// group destructor 0x56e7330 and message destructor 0x56e7200 confirm
// result 0x68, group 0x90, message 0xc0 and XML +0x98 / presence +0xb8.
// The typed input remains 0x60, limit +0x48, include_xml +0x54.
// message::list_messages business ABI; typed input is borrowed until return.
// Callee owns/destroys callback result, so all bounded DTO copies happen inside invoke.
PREFIX['56e5830']='55 41 57 41 56 41 55 41 54 56 57 53 48 81 ec 58 03 00 00 48 8d ac 24 80 00 00 00 0f 29 bd c0 02';
let nextHistory=0;
function flag(p){readable(p,1);const v=p.readU8();if(v!==0&&v!==1)throw Error('E_HISTORY_FLAG');return v===1;}
function vector(p,stride,max,label='vector'){
 readable(p,24,label+'-header');const begin=p.readPointer(),end=p.add(8).readPointer(),cap=p.add(16).readPointer();
 if(begin.isNull()){if(!end.isNull()||!cap.isNull())throw Error('E_HISTORY_VECTOR');return {begin,count:0};}
 if(end.compare(begin)<0||cap.compare(end)<0)throw Error('E_HISTORY_VECTOR');
 const bytes=end.sub(begin).toUInt32();if(!end.equals(begin.add(bytes))||bytes%stride!==0||bytes/stride>max)throw Error('E_HISTORY_VECTOR_LIMIT');
 if(bytes)readable(begin,bytes,label+'-data');return {begin,count:bytes/stride};
}
function historyRecall(source){
 const revoke=/<revokemsg>([\s\S]*?)<\/revokemsg>/.exec(source);
 if(!revoke)return null;
 const recalledServerId=/<newmsgid>\s*([1-9]\d{0,19})\s*<\/newmsgid>/.exec(revoke[1])?.[1];
 return recalledServerId?{recalled:true,recalledServerId}:{recalled:true};
}
function quoteXmlText(value) {
 const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
 return value.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g,(entity,key)=>{
  if(key[0]!=='#')return entities[key];
  const code=key[1]==='x'?parseInt(key.slice(2),16):Number(key.slice(1));
  return code>0&&code<=0x10ffff&&(code<0xd800||code>0xdfff)?String.fromCodePoint(code):entity;
 });
}
function historyQuote(source) {
 const start=source.indexOf('<');
 if(start<0)return null;
 const xml=source.slice(start),stack=[];
 // The .13 app-message decoder at b04090 reads appmsg/title, type and refermsg.
 // Collect only their direct text fields. Skip tags inside CDATA and never export the XML.
 const fields={'appmsg/type':'','appmsg/title':'','appmsg/refermsg/type':'','appmsg/refermsg/displayname':'','appmsg/refermsg/content':''};
 const token=/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([\w:.-]+)\s*>|<([\w:.-]+)(?=\s|\/?>)(?:[^<>'"/]|"[^"<>]*"|'[^'<>]*'|\/(?!>))*(\/?)>|([^<]+)/gy;
 let part,consumed=0,referenced=false,rootSeen=false;
 while((part=token.exec(xml))){
  consumed=token.lastIndex;
  const [,cdata,closing,opening,selfClosing,characters]=part;
  if(opening&&!stack.length){
   if(rootSeen||(opening!=='msg'&&opening!=='appmsg'))return null;
   rootSeen=true;
  }
  if(opening&&!selfClosing)stack.push(opening);
  const path=stack.length<=4?(stack[0]==='msg'?stack.slice(1):stack).join('/'):'';
  if(opening&&path==='appmsg/refermsg')referenced=true;
  if(closing&&stack.pop()!==closing)return null;
  if(Object.hasOwn(fields,path)&&(cdata!==undefined||characters!==undefined))fields[path]+=cdata??quoteXmlText(characters);
 }
 if(consumed!==xml.length||stack.length||!referenced||fields['appmsg/type'].trim()!=='57')return null;
 const content=fields['appmsg/title'];
 if(!content.trim())return null;
 const type=fields['appmsg/refermsg/type'].trim(),author=fields['appmsg/refermsg/displayname'].trim();
 const media={3:'图片',34:'语音',43:'视频',47:'表情包',48:'位置',49:'分享'};
 // Only type 1 is plain text. Other reference bodies can contain URLs, resources and keys.
 const reference=(type==='1'&&fields['appmsg/refermsg/content'].trim())||`[${Object.hasOwn(media,type)?media[type]:'消息'}]`;
 return {content,quote:{author,content:reference}};
}
function decodeHistory(value,input){
 readable(value,0x68,'result');
 if(!flag(value))throw Error(flag(value.add(0x28))?'E_HISTORY_NATIVE_FAILED:'+text(value.add(8),4096):'E_HISTORY_NATIVE_FAILED');
 const self=text(value.add(0x30),256,'result-self');if(self!==binding.self)throw Error('E_HISTORY_ACCOUNT_SCOPE');
 const groups=vector(value.add(0x50),0x90,1,'groups'),messages=[];
 let contentBytes=0;
 for(let g=0;g<groups.count;g++){
  const group=groups.begin.add(g*0x90),chatId=text(group,256,'group-chat');
  if(chatId!==input.to)throw Error('E_HISTORY_CHAT_SCOPE');
  const rows=vector(group.add(0x78),0xc0,input.limit,'messages');
  for(let i=0;i<rows.count;i++){
   const p=rows.begin.add(i*0xc0),serverId=p.readU64().toString(),type=p.add(8).readU64().toString(),createTime=p.add(0x20).readU64().toString();
   if(!/^\d{1,20}$/.test(serverId)||!/^\d{1,10}$/.test(type)||!/^\d{1,10}$/.test(createTime))throw Error('E_HISTORY_INTEGER');
   if(input.stickersOnly && type!=='47')continue;
   const senderUsername=text(p.add(0x50),256,'sender');
   const row={serverId,type,createTime,senderUsername};
   if(!input.stickersOnly){
    row.content=flag(p.add(0x48))?text(p.add(0x28),262144,'content'):'';
    if(type==='3'){
     const source=flag(p.add(0xb8))?text(p.add(0x98),262144,'image-source'):'';
     Object.assign(row,chatImageDigests(source)||chatImageDigests(row.content));
     row.content='';
    }
    if(type==='47'){
     const source=flag(p.add(0xb8))?text(p.add(0x98),262144,'sticker-source'):'';
     row.stickerMd5=chatStickerMd5(source)||chatStickerMd5(row.content);
     row.stickerGame=chatStickerGame(source)||chatStickerGame(row.content);
     row.content='';
    }
    if(flag(p.add(0x18)))row.subType=p.add(0x10).readU64().toString();
    if(type==='49'){
     let reply;
     if(!row.subType||row.subType==='0'||row.subType==='57'){
      reply=historyQuote(row.content);
      if(!reply&&flag(p.add(0xb8))){
       const xml=p.add(0x98);
       if(xml.add(16).readU64().toNumber()<=262144)reply=historyQuote(text(xml,262144,'quote-source'));
      }
     }
     row.content=reply?.content??'';
     if(reply){row.subType='57';row.quote=reply.quote;}
    }
    if(type==='10002'){
     const sourceRecall=flag(p.add(0xb8))?historyRecall(text(p.add(0x98),262144,'recall-source')):null;
     const contentRecall=historyRecall(row.content);
     if(contentRecall)row.content='';
     Object.assign(row,contentRecall,sourceRecall);
    }
    if(flag(p.add(0x90)))row.senderName=text(p.add(0x70),16384,'sender-name');
    contentBytes+=(row.content.length+(row.senderName?.length??0)+(row.quote?.author.length??0)+(row.quote?.content.length??0))*4;
    if(contentBytes>3*1024*1024)throw Error('E_HISTORY_BYTE_LIMIT');
   }
   messages.push(row);
  }
 }
 return {pid:Process.id,generation:binding.generation,bindingRevision,self,chatId:input.to,source:'reverse-native',messages,schemaValidated:true,automaticMessagesSent:0};
}
function nativeHistory(input,isCancelled){
 const id=String(++nextHistory),typed=Memory.alloc(0x60),chat=Memory.alloc(32),correlation=Memory.alloc(32),handle=Memory.alloc(8),object=Memory.alloc(24);
 typed.writeByteArray(new Uint8Array(0x60));object.writeByteArray(new Uint8Array(24));
 const keep={typed,chat,correlation,handle,object,code:[],constructed:0,entered:false,completed:false};historyCallbacks.set(id,keep);
 const result=new Promise((resolve,reject)=>{keep.resolve=resolve;keep.reject=reject;});
 function finish(error,value){if(keep.completed)return;keep.completed=true;clearTimeout(keep.timer);if(error)keep.reject(error);else keep.resolve(value);}
 const invoke=new NativeCallback((_self,value)=>{if(keep.completed)return;if(keep.callbackSeen){keep.error=Error('E_HISTORY_DUPLICATE_CALLBACK');return;}keep.callbackSeen=true;try{keep.value=decodeHistory(value,input);}catch(error){keep.error=error;}},'void',['pointer','pointer'],'win64');
 const destroy=new NativeCallback(()=>{keep.destroyed=true;setTimeout(()=>historyCallbacks.delete(id),1000);},'void',['pointer'],'win64');
 keep.code.push(invoke,destroy);object.writeS32(1);object.add(8).writePointer(invoke);object.add(16).writePointer(destroy);handle.writePointer(object);
 const ctor=fn(0x88ad0,'pointer',['pointer','pointer']),dtor=fn(0x2010,'void',['pointer']);
 try{
  const query=fn(0x56e5830,'void',['pointer','pointer','pointer','pointer']);
  ctor(chat,Memory.allocUtf8String(input.to));keep.constructed=1;
  ctor(correlation,Memory.allocUtf8String('wxcc-read-'+id));keep.constructed=2;
  typed.writePointer(chat);typed.add(8).writePointer(chat.add(32));typed.add(16).writePointer(chat.add(32));
  // The date-filtered branch at 0x56e5ec2 reads end_time (inclusive create_time upper bound).
  if(input.endTime!==undefined){typed.add(0x20).writeU32(input.endTime);typed.add(0x24).writeU8(1);}
  typed.add(0x48).writeS32(input.limit);typed.add(0x54).writeU8(1);typed.add(0x58).writeU8(1);
  // Memory.alloc() regions can be cloaked from Process.findRangeByAddress.
  // This 32-byte header is our own pinned allocation; only an external heap buffer needs range checks.
  const n=chat.add(16).readU64().toNumber(),capacity=chat.add(24).readU64().toNumber();
  if(n!==unescape(encodeURIComponent(input.to)).length||!Number.isSafeInteger(capacity)||capacity<n||capacity>1048576||(capacity<16&&capacity!==15))throw Error('E_HISTORY_INPUT_LAYOUT');
  const data=capacity<16?chat:readable(chat.readPointer(),n+1,'input-chat-data');
  if(data.add(n).readU8()!==0||data.readUtf8String(n)!==input.to)throw Error('E_HISTORY_STRING_ROUNDTRIP');
  if(isCancelled())throw Error('E_TASK_CANCELLED');
  verifyAccount();
  if(isCancelled())throw Error('E_TASK_CANCELLED');
  keep.timer=setTimeout(()=>{runtimeBlocked=true;finish(Error('E_HISTORY_TIMEOUT_UNKNOWN'));},12000);
  withStickerAddHistoryCapture(input,typed,()=>withChatImageHistoryCapture(input,typed,()=>{
   keep.entered=true;query(ptr(0),typed,correlation,handle);
  }));
 }catch(error){if(keep.entered)runtimeBlocked=true;keep.error=error;}
 finally{
  const cleanups=[];if(keep.constructed>=2)cleanups.push(()=>dtor(correlation));if(keep.constructed>=1)cleanups.push(()=>dtor(chat));
  // Native entry consumes the intrusive owner on success and error; never release twice after entry.
  if(!keep.entered)cleanups.push(()=>{if(!handle.readPointer().isNull()){fn(0x10dcd0,'void',['pointer'])(handle);handle.writePointer(ptr(0));}});
  for(const cleanup of cleanups){try{cleanup();}catch(error){runtimeBlocked=true;keep.error??=error;}}
 }
 if(!keep.callbackSeen&&!keep.error){runtimeBlocked=true;keep.error=Error('E_HISTORY_CALLBACK_UNKNOWN');}
 if(!keep.error&&input.imagePathBatch?.size){
  clearTimeout(keep.timer);
  try{rememberChatImagePaths(input.imagePathBatch,keep.value,isCancelled);}
  catch{/* A cache miss or unsupported path still allows the normal history response. */}
 }
 if(!keep.error&&input.imageCapture){
  clearTimeout(keep.timer);
  try{keep.value=resolveChatImageCapture(input,isCancelled);}
  catch(error){keep.error=error;}
 }
 finish(keep.error,keep.value);
 return result;
}
async function history(input){
 if(!binding||runtimeBlocked)throw Error('E_READ_NOT_READY');
 if(!input||typeof input.to!=='string'||!Number.isInteger(input.limit)||input.limit<1||input.limit>200||
    (!knownContacts.has(input.to)&&input.to!==binding.self))throw Error('E_HISTORY_TARGET');
 if(input.endTime!==undefined&&(!Number.isInteger(input.endTime)||input.endTime<0||input.endTime>0xffffffff))throw Error('E_HISTORY_TIME');
 const pending=await queue(isCancelled=>({promise:historyWithChatImagePaths(input,isCancelled)}));
 const result=await pending.promise;if(runtimeBlocked)throw Error('E_READ_NOT_READY');
 await queue(()=>{
  verifyAccount();
  if(!result.messages.some(row=>row.stickerMd5))return;
  const root=currentAccountEmoticonRoot(), directories=stickerPreviewDirectories(root);
  result.stickerCacheRoot=currentAccountStickerCacheRoot();
  for(const row of result.messages)if(row.stickerMd5)row.stickerPaths=chatStickerPaths(row.stickerMd5,root,directories);
 });
 historyValidated=true;return result;
}

rpc.exports.chatHistory = input => readRequest(() => history({ to: input?.contactId, limit: input?.limit, endTime: input?.endTime }));
