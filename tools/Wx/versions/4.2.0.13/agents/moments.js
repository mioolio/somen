/** Boundary: 4.2.0.13 current-account SnsService network timeline and album reads, with explicit post actions. */
Object.assign(PREFIX, {
 '10b2810':'55 56 57 48 81 ec 90 00 00 00 48 8d ac 24 80 00 00 00',
 '311be30':'55 41 57 41 56 41 55 41 54 56 57 53 48 81 ec e8 09 00 00',
 '3114d90':'55 41 57 41 56 41 55 41 54 56 57 53 48 81 ec 78 07 00 00',
 '310e5a0':'55 41 56 56 57 53 48 81 ec c0 00 00 00 48 8d ac 24 80 00 00 00',
 '3132f60':'55 41 56 56 57 53 48 81 ec 20 02 00 00 48 8d ac 24 80 00 00 00',
 '3134930':'55 41 57 41 56 41 55 41 54 56 57 53 48 81 ec e8 03 00 00',
});

function momentsResultText(header) {
 // Header belongs to this request's Memory.alloc result, which Frida cloaks from range lookup.
 const length=header.add(16).readU64().toNumber(),capacity=header.add(24).readU64().toNumber();
 if(length>16384||capacity<length||capacity>1048576||(capacity<16&&capacity!==15))throw Error('E_MOMENTS_STATUS_STRING');
 const data=capacity<16?header:readable(header.readPointer(),length+1,'moments-status-data');
 if(data.add(length).readU8()!==0)throw Error('E_MOMENTS_STATUS_STRING');
 return data.readUtf8String(length);
}

function momentsVector(vector,label) {
 const begin=vector.readPointer(),end=vector.add(8).readPointer(),bytes=end.sub(begin).toUInt32();
 if(!end.equals(begin.add(bytes))||bytes%16!==0||bytes>4096*16)throw Error('E_MOMENTS_VECTOR');
 if(bytes)readable(begin,bytes,label);
 return Array.from({length:bytes/16},(_,index)=>begin.add(index*16).readPointer());
}

function momentsMedia(item) {
 const content=item.add(0x300).readPointer();
 if(content.isNull())return [];
 readable(content,0x128,'moment-content');
 return momentsVector(content.add(0x118),'moment-media').map(pointer=>{
  const media=readable(pointer,0x180,'moment-media-item'),url=media.add(0xa8).readPointer();
  return {nativeType:media.add(0x28).readU32(),title:text(media.add(0x30),16384,'moment-media-title'),
   url:url.isNull()?'':text(url,16384,'moment-media-url'),width:media.add(0x178).readU32(),height:media.add(0x17c).readU32(),
   _resource:{mediaId:text(media.add(8),256,'moment-media-id')}};
 });
}

function momentsSocial(vector) {
 return momentsVector(vector,'moment-social').map(pointer=>{
  const entry=readable(pointer,0x80,'moment-social-item');
  return {author:text(entry.add(0x10),256,'moment-social-author'),authorName:text(entry.add(0x30),16384,'moment-social-name'),
   text:text(entry.add(0x50),1048576,'moment-social-text'),createdAt:entry.add(0x78).readU32(),type:entry.add(0x74).readU32()};
 });
}

function momentsReadItems(vector,contactId) {
 const pointers=momentsVector(vector,'moments-items');
 const items=[];
 for(const pointer of pointers){
  const item=readable(pointer,0x390,'moment');
  const author=text(item.add(0x190),256,'moment-author')||text(item.add(8),256,'moment-username');
  if(contactId&&author!==contactId)continue;
  const postId=item.readU64().toString();
  items.push({postId,author,createdAt:item.add(0x1b4).readU32(),text:text(item.add(0x1b8),1048576,'moment-text'),
   interactionSupported:item.add(0x380).readPointer().isNull(),media:momentsMedia(item),
   likeCount:item.add(0x48).readU32(),commentCount:item.add(0x68).readU32(),
   likes:momentsSocial(item.add(0x50)),comments:momentsSocial(item.add(0x70))});
 }
 return {items,count:pointers.length};
}

function momentsWithoutFirstPageDigest(service,result,invoke) {
 // The adapter binding pins the installed DLL. After 31186f0 returns,
 // rbp+4f0 holds its owned string copy. 3115d7e uses its size to decide
 // whether to copy the digest into this request. The service field stays intact.
 const site=moduleVerified().base.add(0x3115055);
 const prefix=[0x90,0x48,0x83,0xbd,0x08,0x06,0,0,0,0x0f,0x84,0x1a,0x0d,0,0,0x80,0xbd,0x60,0x07,0,0,0];
 if(!Process.findRangeByAddress(site)?.protection.includes('x'))throw Error('E_PROLOGUE:3115055');
 const actual=new Uint8Array(site.readByteArray(prefix.length));
 if(actual.length!==prefix.length||!actual.every((byte,index)=>byte===prefix[index]))throw Error('E_PROLOGUE:3115055');
 const threadId=Process.getCurrentThreadId();
 let matches=0,digestCleared=false,failure;
 const listener=Interceptor.attach(site,function(){
  if(this.threadId!==threadId)return;
  const frame=this.context.rbp;
  try{
   if(!frame.add(0x6b0).readPointer().equals(result)||!frame.add(0x6a0).readPointer().equals(service)||
      frame.add(0x608).readU64().compare(0)!==0)return;
   if(++matches!==1)return;
   const header=readable(frame.add(0x4f0),32,'moments-request-digest');
   const length=header.add(16).readU64().toNumber(),capacity=header.add(24).readU64().toNumber();
   if(!Number.isSafeInteger(length)||length>16384||capacity<length||capacity>1048576||(capacity<16&&capacity!==15))throw Error('E_MOMENTS_DIGEST_LAYOUT');
   if(!length)return;
   const data=capacity<16?header:readable(header.readPointer(),length+1,'moments-request-digest-data');
   if(!Process.findRangeByAddress(header)?.protection.includes('w')||!Process.findRangeByAddress(data)?.protection.includes('w')||
      data.add(length).readU8()!==0)throw Error('E_MOMENTS_DIGEST_LAYOUT');
   data.writeU8(0);
   header.add(16).writeU64(0);
   digestCleared=true;
  }catch(error){failure=error;}
 });
 try{
  Interceptor.flush();
  invoke();
  if(failure)throw failure;
  if(matches!==1)throw Error('E_MOMENTS_REQUEST_SCOPE');
  return digestCleared;
 }finally{listener.detach();Interceptor.flush();}
}

function momentsPage({contactId,cursor:requestedCursor,networkTimeline}) {
 const cursor=requestedCursor??'0';
 if(!binding||runtimeBlocked)throw Error('E_READ_NOT_READY');
 if(contactId&&(contactId!==binding.self&&!knownContacts.has(contactId)))throw Error('E_MOMENTS_CONTACT');
 if(!contactId&&!networkTimeline)throw Error('E_MOMENTS_NETWORK_UNAVAILABLE');
 if(!/^\d{1,20}$/.test(String(cursor))||BigInt(cursor)>18446744073709551615n)throw Error('E_MOMENTS_CURSOR');
 return queue(()=>{
  verifyAccount();
  const owner=pair(),registry=pair(),service=pair(),result=Memory.alloc(0x38);
  const username=contactId?Memory.alloc(32):null;
  let usernameConstructed=false,resultConstructed=false,firstPageDigestCleared=false,phase='service';
  try{
   fn(0x47220,'pointer',['pointer'])(owner);
   fn(0x384e40,'pointer',['pointer','pointer'])(owner.readPointer(),registry);
   fn(0x10b2810,'pointer',['pointer','pointer'])(registry.readPointer(),service);
   phase=contactId?'album-call':'timeline-call';
   result.writeByteArray(new Uint8Array(0x38));
   if(contactId){
    fn(0x88ad0,'pointer',['pointer','pointer'])(username,Memory.allocUtf8String(contactId));usernameConstructed=true;
    fn(0x311be30,'pointer',['pointer','pointer','uint64','uint64','pointer'])(service.readPointer(),result,uint64(String(cursor)),uint64(0),username);
    resultConstructed=true;
   }else{
    // 44230be and 441f7bd pass zero for the final bool. 3114d90 issues
    // the CGI via 3119080 and builds its result from the response objects.
    const servicePointer=service.readPointer();
    const timeline=fn(0x3114d90,'pointer',['pointer','pointer','uint64','uint64','bool']);
    const invoke=()=>{
     timeline(servicePointer,result,uint64(String(cursor)),uint64(0),0);
     resultConstructed=true;
    };
    if(String(cursor)==='0')firstPageDigestCleared=momentsWithoutFirstPageDigest(servicePointer,result,invoke);
    else invoke();
   }
   phase='result';
   const type=result.readS32(),code=result.add(4).readS32();
   if(type!==0||code!==0)throw Error('E_MOMENTS_CGI:'+type+':'+code);
   const page=result.add(0x28).readPointer();
   if(page.isNull())throw Error('E_MOMENTS_RESPONSE_MISSING');
   phase='posts';
   const {items,count}=momentsReadItems(readable(page,0x50,'moments-page'),contactId);
   phase='identity';verifyAccount();
   const nextCursor=items.at(-1)?.postId;
   return {contactId,items,nativeItemCount:count,localItemCount:0,cursor:String(cursor)==='0'?null:String(cursor),nextCursor:nextCursor&&nextCursor!==String(cursor)?nextCursor:null,hasMore:null,
    nativeStatus:{type,code},source:'wechat-network',firstPageDigestCleared,detailsAvailable:true,automaticMessagesSent:0};
  }catch(error){throw Error('E_MOMENTS_READ:'+phase+':'+String(error.message||error));}
  finally{
   try{
    if(resultConstructed){try{release(result.add(0x28));}finally{fn(0x2010,'void',['pointer'])(result.add(8));}}
   }finally{try{if(usernameConstructed)fn(0x2010,'void',['pointer'])(username);}finally{releaseMany([service,registry,owner]);}}
  }
 });
}

function momentsAction(input,operation) {
 if(!binding||runtimeBlocked)throw Error('E_READ_NOT_READY');
 if(typeof input?.contactId!=='string'||(input.contactId!==binding.self&&!knownContacts.has(input.contactId)))throw Error('E_MOMENTS_CONTACT');
 if(operation==='comment'&&(typeof input.content!=='string'||input.content.length===0))throw Error('E_MOMENT_COMMENT');
 return queue(()=>{
  verifyAccount();
  const owner=pair(),registry=pair(),service=pair(),post=pair(),reply=pair(),errorText=Memory.alloc(32),content=Memory.alloc(0x50);
  let errorConstructed=false,contentConstructed=false,postTransferred=false,nativeEntryCalled=false,phase='service';
  try{
   fn(0x47220,'pointer',['pointer'])(owner);
   fn(0x384e40,'pointer',['pointer','pointer'])(owner.readPointer(),registry);
   fn(0x10b2810,'pointer',['pointer','pointer'])(registry.readPointer(),service);
   phase='post-lookup';
   fn(0x310e5a0,'pointer',['pointer','pointer','uint64'])(service.readPointer(),post,uint64(input.postId));
   const item=readable(post.readPointer(),0x390,'moment-action');
   const author=text(item.add(0x190),256,'moment-author')||text(item.add(8),256,'moment-username');
   if(author!==input.contactId||item.readU64().toString()!==input.postId)throw Error('E_MOMENT_IDENTITY');
   // The UI uses a separate route for this extension. Only its ordinary route is adapted.
   if(!item.add(0x380).readPointer().isNull())throw Error('E_MOMENT_ACTION_UNSUPPORTED');
   fn(0x88ad0,'pointer',['pointer','pointer'])(errorText,Memory.allocUtf8String(''));errorConstructed=true;
   let invoke;
   if(operation==='comment'){
    content.writeByteArray(new Uint8Array(0x50));
    fn(0x88ad0,'pointer',['pointer','pointer'])(content,Memory.allocUtf8String(input.content));contentConstructed=true;
    invoke=fn(0x3134930,'bool',['pointer','pointer','pointer','pointer','pointer']);
   }else invoke=fn(0x3132f60,'bool',['pointer','pointer','pointer']);
   verifyAccount();
   // Both native methods consume the newly returned shared owner by value. No retained raw post pointer.
   postTransferred=true;nativeEntryCalled=true;
   phase='native-action';
   const accepted=Boolean(operation==='comment'?invoke(service.readPointer(),post,content,reply,errorText):invoke(service.readPointer(),post,errorText));
   phase='identity';verifyAccount();
   if(!accepted)runtimeBlocked=true;
   return {requestId:input.requestId,operation,status:accepted?'submitted':'unknown',native:true,nativeEntryCalled,
    nativeAccepted:accepted,deliveryConfirmed:false};
  }catch(error){if(nativeEntryCalled)runtimeBlocked=true;throw Error('E_MOMENTS_ACTION:'+phase+':'+String(error.message||error));}
  finally{
   try{
    if(contentConstructed)fn(0x2010,'void',['pointer'])(content);
   }finally{
    try{if(errorConstructed)fn(0x2010,'void',['pointer'])(errorText);}
    finally{releaseMany([...(postTransferred?[]:[post]),service,registry,owner]);}
   }
  }
 });
}

rpc.exports.moments=input=>readRequest(()=>momentsPage(input));
rpc.exports.likeMoment=input=>readRequest(()=>momentsAction(input,'like'));
rpc.exports.commentMoment=input=>readRequest(()=>momentsAction(input,'comment'));
