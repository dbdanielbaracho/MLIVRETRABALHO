'use strict';
// Pix through the platform (invoice + payout) over real HTTP + PostgreSQL with the
// simulated Asaas API (scripts/fake-asaas-server.cjs). Runs inside
// backend-contract-acceptance-e2e.cjs; the company pays one invoice and the platform
// transfers each professional's share to their Pix key.
const assert=require('node:assert/strict');

async function platformInvoiceJourney({db,call,negative,owner,pro,sub,job,confirm}){
 const token=process.env.ASAAS_WEBHOOK_TOKEN,base=process.env.ASAAS_BASE_URL;
 assert.equal(token,'ci-asaas-webhook-token','Only the synthetic CI webhook token is eligible');
 const fake=new URL(base);assert.equal(fake.hostname,'127.0.0.1','Simulated provider must be loopback');
 const control=(path,body)=>fetch(fake.origin+'/__control/'+path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(5000)}).then(r=>r.json());
 const profilePath='/v1/company/billing-profile',invoices='/v1/company/invoices',hook='/v1/webhooks/asaas',auth={'asaas-access-token':token};

 // Billing profile: owner/admin only, validated, compare-and-set.
 assert.deepEqual(await call(owner,'GET',profilePath),{configured:false,legalName:null,document:null,email:null,revision:0,updatedAt:null});
 await negative(pro,'GET',profilePath,undefined,403);
 await negative(owner,'PUT',profilePath,{legalName:'Bar Backend',document:'43.540.730/0001-99',expectedRevision:0},400);
 await negative(owner,'POST',invoices,undefined,409);
 const profile=await call(owner,'PUT',profilePath,{legalName:'  Bar   Backend Ltda ',document:'43.540.730/0001-98',email:'Financeiro@Exemplo.com',expectedRevision:0},200);
 assert.equal(profile.legalName,'Bar Backend Ltda');assert.equal(profile.document,'43540730000198');assert.equal(profile.email,'financeiro@exemplo.com');assert.equal(profile.revision,1);
 await negative(owner,'PUT',profilePath,{legalName:'Outra',document:'43540730000198',expectedRevision:0},409);
 assert.deepEqual(await call(owner,'GET',profilePath),profile);

 // The completed assignment already paid by direct Pix is never invoiced.
 let overview=await call(owner,'GET',invoices);
 assert.equal(overview.platformPixAvailable,true);assert.equal(overview.current,null);assert.equal(overview.pending.count,0);
 await negative(owner,'POST',invoices,undefined,409);

 // New completed work for a professional without a Pix key yet.
 const jobId=await job(owner,'platform invoice',264),assignment=await confirm(sub,jobId);
 for(const action of ['check-in','start','check-out','complete'])await call(sub,'POST','/v1/assignments/'+assignment+'/'+action,{});
 overview=await call(owner,'GET',invoices);
 assert.equal(overview.pending.count,1);assert.equal(overview.pending.amountCents,2345);assert.equal(overview.pending.items[0].assignmentId,assignment);

 // Provider failure: no charge exists, the invoice is canceled and the work is released.
 await control('fail',{next:'payments'});
 await negative(owner,'POST',invoices,undefined,502);
 const canceled=(await db.query("SELECT i.status,it.released_at FROM company_invoices i JOIN company_invoice_items it ON it.invoice_id=i.id WHERE i.tenant_id=$1 AND it.assignment_id=$2",[owner.tenant,assignment])).rows;
 assert.equal(canceled.length,1);assert.equal(canceled[0].status,'canceled');assert.ok(canceled[0].released_at);
 assert.equal((await call(owner,'GET',invoices)).pending.count,1);

 // PAGAR AGORA: one invoice with the provider's Pix charge; repeated calls return it.
 overview=await call(owner,'POST',invoices,undefined,201);
 const invoice=overview.current;assert.equal(invoice.status,'awaiting_payment');assert.equal(invoice.amountCents,2345);assert.equal(invoice.itemCount,1);
 assert.ok(invoice.pixPayload.startsWith('000201'));assert.ok(invoice.pixQrPngBase64);assert.equal(overview.pending.count,0);
 assert.deepEqual((await call(owner,'POST',invoices,undefined,201)).current,invoice,'Paying again returns the same open invoice');
 const sent=await control('requests');
 const charge=sent.filter(r=>r.path==='/v3/payments').at(-1);assert.equal(charge.body.billingType,'PIX');assert.equal(charge.body.value,23.45);
 assert.equal(sent.filter(r=>r.path==='/v3/customers').length,1,'Customer is created once and reused');
 const paymentId=(await db.query('SELECT provider_payment_id FROM company_invoices WHERE id=$1',[invoice.id])).rows[0].provider_payment_id;assert.match(paymentId,/^pay_/);

 // Direct Pix is refused for invoiced work (one settlement method per assignment).
 await negative(owner,'POST','/v1/company/assignments/'+assignment+'/pix',undefined,409);

 // Webhook: token required, amount must match, idempotent.
 const paidBody={event:'PAYMENT_RECEIVED',payment:{id:paymentId,value:23.45,billingType:'PIX'}};
 await negative(null,'POST',hook,paidBody,403);
 await call(null,'POST',hook,paidBody,403,{'asaas-access-token':'wrong-token'});
 await call(null,'POST',hook,{event:'PAYMENT_RECEIVED',payment:{id:paymentId,value:1}},400,auth);
 assert.deepEqual(await call(null,'POST',hook,paidBody,200,auth),{received:true,handled:true});
 assert.deepEqual(await call(null,'POST',hook,{...paidBody,event:'PAYMENT_CONFIRMED'},200,auth),{received:true,handled:true});
 assert.deepEqual(await call(null,'POST',hook,{event:'PAYMENT_RECEIVED',payment:{id:'pay_unknown',value:1}},200,auth),{received:true,handled:false});
 overview=await call(owner,'GET',invoices);assert.equal(overview.current,null);
 const paidInvoice=overview.history.find(i=>i.id===invoice.id);assert.equal(paidInvoice.status,'paid');assert.ok(paidInvoice.paidAt);
 const captured=(await db.query("SELECT provider,amount_cents FROM payment_events WHERE assignment_id=$1 AND event_type='captured'",[assignment])).rows;
 assert.deepEqual(captured,[{provider:'asaas',amount_cents:2345}]);

 // No key yet: the payout waits; saving the key sends the transfer.
 let payout=(await db.query('SELECT status,provider_transfer_id FROM professional_payouts WHERE assignment_id=$1',[assignment])).rows[0];
 assert.equal(payout.status,'awaiting_key');
 let earning=(await call(sub,'GET','/v1/earnings/mine')).find(e=>e.assignmentId===assignment);assert.equal(earning.payoutStatus,'awaiting_key');assert.equal(earning.status,'payable');
 await call(sub,'PUT','/v1/me/pix-key',{keyType:'phone',pixKey:'(11) 91234-5678',holderName:'Substituto Backend',expectedRevision:0},200);
 for(let i=0;i<50&&!(payout.status==='sent'&&payout.provider_transfer_id);i++){await new Promise(r=>setTimeout(r,100));payout=(await db.query('SELECT status,provider_transfer_id FROM professional_payouts WHERE assignment_id=$1',[assignment])).rows[0];}
 assert.equal(payout.status,'sent');assert.match(payout.provider_transfer_id,/^tra_/);
 const transfer=(await control('requests')).filter(r=>r.path==='/v3/transfers');assert.equal(transfer.length,1);
 assert.equal(transfer[0].body.pixAddressKey,'11912345678');assert.equal(transfer[0].body.pixAddressKeyType,'PHONE');assert.equal(transfer[0].body.value,23.45);
 // A repeated payment notice never sends a second transfer.
 await call(null,'POST',hook,paidBody,200,auth);assert.equal((await control('requests')).filter(r=>r.path==='/v3/transfers').length,1);

 // Transfer confirmed: payout paid, earning paid, recipient recorded in the ledger of events.
 assert.deepEqual(await call(null,'POST',hook,{event:'TRANSFER_DONE',transfer:{id:payout.provider_transfer_id,value:23.45}},200,auth),{received:true,handled:true});
 assert.deepEqual(await call(null,'POST',hook,{event:'TRANSFER_DONE',transfer:{id:payout.provider_transfer_id,value:23.45}},200,auth),{received:true,handled:true});
 assert.deepEqual(await call(null,'POST',hook,{event:'SOMETHING_ELSE'},200,auth),{received:true,handled:false});
 earning=(await call(sub,'GET','/v1/earnings/mine')).find(e=>e.assignmentId===assignment);assert.equal(earning.payoutStatus,'paid');assert.equal(earning.status,'paid');assert.ok(earning.payoutPaidAt);
 const events=(await db.query("SELECT event_type,recipient_professional_id FROM payment_events WHERE assignment_id=$1 AND event_type LIKE 'payout_%' ORDER BY created_at",[assignment])).rows;
 assert.deepEqual(events,[{event_type:'payout_sent',recipient_professional_id:sub.professionalId},{event_type:'payout_paid',recipient_professional_id:sub.professionalId}]);
 console.log('PIX_PLATFORM_INVOICE_HTTP_PG_PASS '+JSON.stringify({billingProfileCompareAndSet:true,providerFailureReleasesWork:true,oneOpenInvoice:true,directPixExcluded:true,webhookTokenAndAmount:true,idempotentCaptureAndTransfer:true,payoutWaitsForKey:true,earningPaidOnTransfer:true,simulatedProvider:true,production:false}));
 return {assignment,invoice:invoice.id};
}

module.exports={platformInvoiceJourney};
