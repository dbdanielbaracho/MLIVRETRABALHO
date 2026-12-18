'use strict';
// Pix direct settlement (phase 1) over real HTTP + PostgreSQL. Runs inside
// backend-contract-acceptance-e2e.cjs after the assignment is completed.
const assert=require('node:assert/strict');

function crc16(payload){let crc=0xffff;for(const byte of Buffer.from(payload,'utf8')){crc^=byte<<8;for(let i=0;i<8;i++)crc=(crc&0x8000)?((crc<<1)^0x1021)&0xffff:(crc<<1)&0xffff;}return crc.toString(16).toUpperCase().padStart(4,'0');}

async function pixJourney({db,call,negative,pro,owner,foreign,assignment,amountCents}){
 const keyPath='/v1/me/pix-key',issue='/v1/company/assignments/'+assignment+'/pix',paid=issue+'/paid',confirm='/v1/earnings/'+assignment+'/pix/confirm';
 const proInTenant={...pro,tenant:owner.tenant};
 const ledgerBefore=(await db.query('SELECT to_jsonb(e) row FROM earnings_ledger e WHERE assignment_id=$1',[assignment])).rows;
 const eventsBefore=(await db.query('SELECT count(*)::int n FROM payment_events WHERE assignment_id=$1',[assignment])).rows[0].n;

 // Payout key: owner-only, validated, compare-and-set.
 assert.deepEqual(await call(pro,'GET',keyPath),{configured:false,keyType:null,pixKey:null,holderName:null,revision:0,updatedAt:null});
 await negative(owner,'POST',issue,undefined,409);
 await negative(pro,'PUT',keyPath,{keyType:'cpf',pixKey:'111.111.111-11',holderName:'Pro',expectedRevision:0},400);
 const saved=await call(pro,'PUT',keyPath,{keyType:'email',pixKey:' Pro.Backend@Exemplo.COM ',holderName:'  Profissional   Backend ',expectedRevision:0},200);
 assert.equal(saved.configured,true);assert.equal(saved.pixKey,'pro.backend@exemplo.com');assert.equal(saved.holderName,'Profissional Backend');assert.equal(saved.revision,1);
 await negative(pro,'PUT',keyPath,{keyType:'email',pixKey:'outra@exemplo.com',holderName:'X',expectedRevision:0},409);
 assert.deepEqual(await call(pro,'GET',keyPath),saved);

 // Nothing issued yet: reads and confirmations fail without side effects.
 await negative(owner,'GET',issue,undefined,404);
 await negative(proInTenant,'POST',confirm,undefined,404);
 // Another company cannot see or issue for this assignment (RLS): 404, not a leak.
 await negative(foreign,'POST',issue,undefined,404);
 // A professional cannot act as the paying company.
 await negative(proInTenant,'POST',issue,undefined,403);

 // Issue: BR Code with the professional's key, the completed amount and a valid CRC.
 const issued=await call(owner,'POST',issue,undefined,201);
 assert.equal(issued.assignmentId,assignment);assert.equal(issued.amountCents,amountCents);assert.equal(issued.status,'issued');
 assert.equal(issued.keyType,'email');assert.equal(issued.pixKey,'pro.backend@exemplo.com');assert.match(issued.txid,/^MLT[0-9a-f]{22}$/);
 assert.ok(issued.brcode.startsWith('000201'));assert.ok(issued.brcode.includes('0014br.gov.bcb.pix0123pro.backend@exemplo.com'));
 assert.ok(issued.brcode.includes('54'+String((amountCents/100).toFixed(2).length).padStart(2,'0')+(amountCents/100).toFixed(2)));
 assert.ok(issued.brcode.includes('0525'+issued.txid));assert.equal(issued.brcode.slice(-4),crc16(issued.brcode.slice(0,-4)));
 assert.deepEqual(await call(owner,'POST',issue,undefined,201),issued,'Issuing again returns the same settlement');
 assert.deepEqual(await call(owner,'GET',issue),issued);
 // Changing the key later does not rewrite an issued code.
 await call(pro,'PUT',keyPath,{keyType:'phone',pixKey:'(11) 98765-4321',holderName:'Profissional Backend',expectedRevision:1},200);
 assert.equal((await call(owner,'GET',issue)).pixKey,'pro.backend@exemplo.com');

 // Confirmation requires the company declaration first.
 await negative(proInTenant,'POST',confirm,undefined,409);
 let earning=(await call(pro,'GET','/v1/earnings/mine')).find(e=>e.assignmentId===assignment);assert.equal(earning.pixStatus,'issued');

 const declared=await call(owner,'POST',paid,undefined,201);assert.equal(declared.status,'company_paid');assert.ok(declared.companyPaidAt);
 assert.deepEqual(await call(owner,'POST',paid,undefined,201),declared,'Declaring again keeps the first timestamp');
 await negative(owner,'POST',confirm,undefined,403);

 const confirmed=await call(proInTenant,'POST',confirm,undefined,201);assert.equal(confirmed.status,'confirmed');assert.ok(confirmed.professionalConfirmedAt);
 assert.deepEqual(await call(proInTenant,'POST',confirm,undefined,201),confirmed);
 earning=(await call(pro,'GET','/v1/earnings/mine')).find(e=>e.assignmentId===assignment);assert.equal(earning.pixStatus,'confirmed');assert.ok(earning.pixConfirmedAt);

 // Financial facts stay external: the ledger and provider events are untouched.
 assert.deepEqual((await db.query('SELECT to_jsonb(e) row FROM earnings_ledger e WHERE assignment_id=$1',[assignment])).rows,ledgerBefore);
 assert.equal((await db.query('SELECT count(*)::int n FROM payment_events WHERE assignment_id=$1',[assignment])).rows[0].n,eventsBefore);
 // Settlement records are immutable once declared/confirmed, even for direct SQL.
 await assert.rejects(db.query('UPDATE assignment_pix_settlements SET amount_cents=amount_cents+1 WHERE assignment_id=$1',[assignment]),e=>e.message.includes('pix_settlement_immutable'));
 await assert.rejects(db.query('UPDATE assignment_pix_settlements SET company_paid_at=now() WHERE assignment_id=$1',[assignment]),e=>e.message.includes('pix_settlement_paid_immutable'));
 // The tenant runtime cannot read identity-owned payout keys.
 await db.query('BEGIN');
 try{await db.query('SET LOCAL ROLE app_runtime');await db.query("SELECT set_config('app.tenant_id',$1,true)",[owner.tenant]);await assert.rejects(db.query('SELECT * FROM professional_pix_keys'),e=>e.code==='42501');}
 finally{await db.query('ROLLBACK');}
 const security=(await db.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='assignment_pix_settlements'::regclass")).rows[0];assert.deepEqual(security,{relrowsecurity:true,relforcerowsecurity:true});
 console.log('PIX_DIRECT_SETTLEMENT_HTTP_PG_PASS '+JSON.stringify({ownerOnlyKey:true,keyCAS:true,foreignTenantDenied:true,professionalCannotIssue:true,brcodeCRC:true,idempotentIssue:true,keySnapshot:true,declareBeforeConfirm:true,ledgerUntouched:true,immutable:true,runtimeKeyDenied:true}));
 return confirmed;
}
module.exports={pixJourney};
