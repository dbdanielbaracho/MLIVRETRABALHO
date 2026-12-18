import test from 'node:test';
import assert from 'node:assert/strict';
import {billingProfileDraft,formatDocument,invoicesRequest,money,readBillingProfile,readInvoices,validDocument} from './invoices.ts';

const ID='11111111-2222-4333-8444-555555555555',WORK='66666666-7777-4888-8999-000000000000',at='2026-12-18T12:00:00.000Z';
const open={id:ID,number:2,status:'awaiting_payment',amountCents:2345,pixPayload:'000201abc',pixQrPngBase64:'iVBOR',pixExpiresAt:at,createdAt:at,paidAt:null,itemCount:1};
const body={platformPixAvailable:true,current:open,pending:{count:1,amountCents:2345,items:[{assignmentId:WORK,amountCents:2345,title:'Garçom',professionalName:'João'}]},history:[{...open,number:1,status:'paid',paidAt:at}]};
const reply=(status:number,data:unknown)=>async()=>({ok:status>=200&&status<300,status,json:async()=>data});

test('invoices payload is validated strictly',()=>{
 assert.deepEqual(readInvoices(body),body);
 assert.equal(readInvoices({...body,current:{...open,status:'paid',paidAt:at}}),null,'current must be open');
 assert.equal(readInvoices({...body,history:[open]}),null,'history holds paid invoices only');
 assert.equal(readInvoices({...body,pending:{...body.pending,amountCents:1}}),null,'pending total must match its items');
 assert.equal(readInvoices({...body,current:{...open,id:'x'}}),null);
 assert.equal(readInvoices({...body,platformPixAvailable:'yes'}),null);
});

test('invoices request maps API outcomes to screen states',async()=>{
 const now=()=>true;
 assert.deepEqual(await invoicesRequest(reply(201,body),now),{status:'ready',data:body});
 assert.deepEqual(await invoicesRequest(reply(409,{message:'billing_profile_required'}),now),{status:'profile_required'});
 assert.deepEqual(await invoicesRequest(reply(409,{message:'nothing_to_invoice'}),now),{status:'nothing_to_invoice'});
 assert.deepEqual(await invoicesRequest(reply(503,{message:'platform_pix_unavailable'}),now),{status:'unavailable'});
 assert.deepEqual(await invoicesRequest(reply(502,{message:'payment_provider_unavailable'}),now),{status:'provider_failed'});
 assert.deepEqual(await invoicesRequest(reply(403,{}),now),{status:'forbidden'});
 assert.deepEqual(await invoicesRequest(reply(401,{}),now),{status:'session'});
 assert.deepEqual(await invoicesRequest(reply(200,{...body,history:'x'}),now),{status:'unknown'});
 assert.deepEqual(await invoicesRequest(async()=>{throw Error('offline')},now),{status:'unknown'});
 let current=true;assert.deepEqual(await invoicesRequest(async()=>{current=false;return {ok:true,status:200,json:async()=>body as unknown}},()=>current),{status:'unknown'},'late responses are discarded');
});

test('billing profile accepts only valid CPF/CNPJ and normalizes input',()=>{
 assert.equal(validDocument('43.540.730/0001-98'),'43540730000198');
 assert.equal(validDocument('529.982.247-25'),'52998224725');
 for(const bad of ['43.540.730/0001-99','111.111.111-11','123','00000000000000'])assert.equal(validDocument(bad),null,bad);
 assert.deepEqual(billingProfileDraft('  HSIT   Ltda ','43.540.730/0001-98',' financeiro@hsit.com.br ',0),{legalName:'HSIT Ltda',document:'43540730000198',email:'financeiro@hsit.com.br',expectedRevision:0});
 assert.equal(billingProfileDraft('','43540730000198','',0),null);
 assert.equal(billingProfileDraft('HSIT','43540730000198','sem-arroba',0),null);
 assert.equal(billingProfileDraft('HSIT','43540730000198','',-1),null);
 assert.equal(formatDocument('43540730000198'),'43.540.730/0001-98');assert.equal(formatDocument('52998224725'),'529.982.247-25');
 assert.deepEqual(readBillingProfile({configured:false,legalName:null,document:null,email:null,revision:0,updatedAt:null})?.configured,false);
 assert.equal(readBillingProfile({configured:true,legalName:'X',document:'123',email:null,revision:1,updatedAt:at}),null);
});

test('money uses Brazilian format with thousands separator',()=>{
 assert.equal(money(485000),'R$ 4.850,00');assert.equal(money(2345),'R$ 23,45');assert.equal(money(123456789),'R$ 1.234.567,89');
});
