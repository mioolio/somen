/** Boundary: independent 4.2.0.13 ABI; native validation recorded in native-validation.md. */
/** Boundary: closed send RPC surface for the active recipient. */
rpc.exports={inspect,prepare,sendText,prepareImage,sendImage,sendSticker,requestStatus(id){const result=requests.get(id);return result?{requestId:id,status:result.status,createdAt:result.createdAt,...(result.completedAt?{completedAt:result.completedAt}:{}),...(result.receipt?{receipt:result.receipt}:{})}:null;}};
