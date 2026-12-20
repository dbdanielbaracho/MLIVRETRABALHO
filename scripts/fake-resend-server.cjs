'use strict';
// Simulated Resend API for CI only (loopback): POST /emails as used by apps/api/src/mailer.ts.
//   GET  /__control/emails             -> recorded e-mails (to, subject, text, idempotency key)
//   POST /__control/fail {next:true}   -> the next send answers 500
// Usage: FAKE_RESEND_PORT=3097 FAKE_RESEND_KEY=ci-resend-key node scripts/fake-resend-server.cjs
const http=require('node:http');
const {randomUUID}=require('node:crypto');

function start({port=Number(process.env.FAKE_RESEND_PORT||3097),key=process.env.FAKE_RESEND_KEY||'ci-resend-key'}={}){
 const emails=[],seen=new Map();let failNext=false;
 const send=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));};
 const server=http.createServer((req,res)=>{
  let raw='';req.setEncoding('utf8');req.on('data',c=>{raw+=c;if(raw.length>1e6)req.destroy();});
  req.on('end',()=>{
   let body={};try{body=raw?JSON.parse(raw):{};}catch{return send(res,400,{message:'invalid_json'});}
   if(req.url==='/__control/emails')return send(res,200,emails);
   if(req.url==='/__control/fail'&&req.method==='POST'){failNext=!!body.next;return send(res,200,{ok:true});}
   if(req.headers.authorization!=='Bearer '+key)return send(res,401,{message:'invalid_api_key'});
   if(req.method!=='POST'||req.url!=='/emails')return send(res,404,{message:'not_found'});
   if(failNext){failNext=false;return send(res,500,{message:'simulated_failure'});}
   if(typeof body.from!=='string'||!Array.isArray(body.to)||body.to.length!==1||typeof body.subject!=='string'||typeof body.html!=='string')return send(res,422,{message:'validation_error'});
   const idem=req.headers['idempotency-key'];
   if(idem&&seen.has(idem))return send(res,200,{id:seen.get(idem)});
   const id=randomUUID();if(idem)seen.set(idem,id);
   emails.push({id,to:body.to[0],from:body.from,subject:body.subject,text:body.text,idempotencyKey:idem??null});
   return send(res,200,{id});
  });
 });
 return new Promise(resolve=>server.listen(port,'127.0.0.1',()=>resolve(server)));
}
if(require.main===module)start().then(()=>console.log('FAKE_RESEND_LISTENING'));
module.exports={start};
