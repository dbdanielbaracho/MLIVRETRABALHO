'use strict';
// Simulated Asaas v3 API for CI only (loopback). Implements the four calls used by
// apps/api/src/asaas-client.ts and a /__control endpoint for the acceptance journey:
//   GET  /__control/requests        -> recorded requests (without the access token)
//   POST /__control/fail {next:'payments'|'customers'|'transfers'} -> next such call returns 500
// Usage: FAKE_ASAAS_PORT=3099 FAKE_ASAAS_KEY=ci-asaas-key node scripts/fake-asaas-server.cjs
const http=require('node:http');
const {randomUUID}=require('node:crypto');

function start({port=Number(process.env.FAKE_ASAAS_PORT||3099),key=process.env.FAKE_ASAAS_KEY||'ci-asaas-key'}={}){
 const requests=[],fail=new Set();
 const send=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));};
 const server=http.createServer((req,res)=>{
  let raw='';req.setEncoding('utf8');req.on('data',c=>{raw+=c;if(raw.length>1e6)req.destroy();});
  req.on('end',()=>{
   const url=new URL(req.url,'http://127.0.0.1');let body={};
   try{body=raw?JSON.parse(raw):{};}catch{return send(res,400,{errors:[{code:'invalid_json'}]});}
   if(url.pathname==='/__control/requests')return send(res,200,requests);
   if(url.pathname==='/__control/fail'&&req.method==='POST'){fail.add(String(body.next));return send(res,200,{ok:true});}
   if(req.headers.access_token!==key)return send(res,401,{errors:[{code:'invalid_access_token'}]});
   requests.push({method:req.method,path:url.pathname,body});
   const resource=url.pathname.replace(/^\/v3/,'').split('/')[1];
   if(fail.delete(resource))return send(res,500,{errors:[{code:'simulated_failure'}]});
   if(req.method==='POST'&&url.pathname==='/v3/customers'){
    if(!body.name||!/^(\d{11}|\d{14})$/.test(body.cpfCnpj??''))return send(res,400,{errors:[{code:'invalid_customer'}]});
    return send(res,200,{object:'customer',id:'cus_'+randomUUID().replace(/-/g,'').slice(0,12)});
   }
   if(req.method==='POST'&&url.pathname==='/v3/payments'){
    if(body.billingType!=='PIX'||!(body.value>0)||!body.customer||!/^\d{4}-\d{2}-\d{2}$/.test(body.dueDate??''))return send(res,400,{errors:[{code:'invalid_payment'}]});
    return send(res,200,{object:'payment',id:'pay_'+randomUUID().replace(/-/g,'').slice(0,12),status:'PENDING',value:body.value,billingType:'PIX'});
   }
   const qr=/^\/v3\/payments\/(pay_[0-9a-f]+)\/pixQrCode$/.exec(url.pathname);
   if(req.method==='GET'&&qr)return send(res,200,{encodedImage:Buffer.from('fake-png-'+qr[1]).toString('base64'),payload:'00020101021226820014br.gov.bcb.pix2560fake.asaas.test/qr/'+qr[1]+'5204000053039865802BR6304ABCD',expirationDate:'2099-12-31 23:59:59'});
   if(req.method==='POST'&&url.pathname==='/v3/transfers'){
    if(!(body.value>0)||!body.pixAddressKey||!['CPF','CNPJ','EMAIL','PHONE','EVP'].includes(body.pixAddressKeyType))return send(res,400,{errors:[{code:'invalid_transfer'}]});
    return send(res,200,{object:'transfer',id:'tra_'+randomUUID().replace(/-/g,'').slice(0,12),status:'PENDING',value:body.value});
   }
   return send(res,404,{errors:[{code:'not_found'}]});
  });
 });
 return new Promise(resolve=>server.listen(port,'127.0.0.1',()=>resolve(server)));
}

if(require.main===module)start().then(()=>console.log('FAKE_ASAAS_LISTENING'));
module.exports={start};
