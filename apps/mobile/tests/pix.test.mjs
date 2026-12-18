import test from 'node:test';
import assert from 'node:assert/strict';
import {pixKeyDraft,readPixKey,writePixKey,readPixSettlement,pixSettlementRequest,pixStatusLabel} from '../lib/pix.ts';

const response=(status,body)=>({ok:status>=200&&status<300,status,json:async()=>body});
const savedKey={configured:true,keyType:'email',pixKey:'maria@exemplo.com',holderName:'Maria',revision:1,updatedAt:'2026-12-18T12:00:00.000Z'};
const settlement={assignmentId:'0f8fad5b-d9cb-469f-a165-70867728950e',amountCents:2345,keyType:'email',pixKey:'maria@exemplo.com',holderName:'Maria',txid:'MLT0f8fad5bd9cb469fa16570',brcode:'00020126...6304ABCD',createdAt:'2026-12-18T12:00:00.000Z',companyPaidAt:null,professionalConfirmedAt:null,status:'issued'};

test('draft validates each key type before sending',()=>{
 assert.deepEqual(pixKeyDraft('email',' maria@exemplo.com ','  Maria   Silva ',0),{keyType:'email',pixKey:'maria@exemplo.com',holderName:'Maria Silva',expectedRevision:0});
 assert.ok(pixKeyDraft('cpf','529.982.247-25','Maria',1));
 assert.ok(pixKeyDraft('phone','(11) 98765-4321','Maria',0));
 for(const [type,key] of [['cpf','123'],['cnpj','123'],['email','sem-arroba'],['phone','12'],['random','x'],['iban','x']])assert.equal(pixKeyDraft(type,key,'Maria',0),null,type);
 assert.equal(pixKeyDraft('email','a@b.co','',0),null);
 assert.equal(pixKeyDraft('email','a@b.co','Maria',-1),null);
});

test('key reader distinguishes empty from saved and rejects malformed acknowledgements',()=>{
 assert.ok(readPixKey({configured:false,keyType:null,pixKey:null,holderName:null,revision:0,updatedAt:null}));
 assert.ok(readPixKey(savedKey));
 for(const x of [null,[],{},{...savedKey,revision:0},{...savedKey,keyType:'iban'},{...savedKey,pixKey:''},{...savedKey,updatedAt:'x'},{configured:false,keyType:'email',pixKey:null,holderName:null,revision:0,updatedAt:null}])assert.equal(readPixKey(x),null);
});

test('key write maps statuses and confirms the acknowledged revision',async()=>{
 const input={keyType:'email',pixKey:'maria@exemplo.com',holderName:'Maria',expectedRevision:0};
 assert.deepEqual(await writePixKey(async()=>response(200,savedKey),input,()=>true),{status:'saved',data:savedKey});
 assert.equal((await writePixKey(async()=>response(200,{...savedKey,revision:5}),input,()=>true)).status,'unknown');
 assert.equal((await writePixKey(async()=>response(409,{}),input,()=>true)).status,'conflict');
 assert.equal((await writePixKey(async()=>response(401,{}),input,()=>true)).status,'session');
 assert.equal((await writePixKey(async()=>response(400,{message:'pix_key_input_invalid'}),input,()=>true)).status,'rejected');
 assert.equal((await writePixKey(async()=>response(400,{message:'professional_profile_required'}),input,()=>true)).status,'profile');
 assert.equal((await writePixKey(async()=>{throw Error('network');},input,()=>true)).status,'unknown');
 assert.equal((await writePixKey(async()=>response(200,savedKey),input,()=>false)).status,'unknown');
});

test('settlement reader requires a status consistent with the timestamps',()=>{
 assert.ok(readPixSettlement(settlement));
 assert.ok(readPixSettlement({...settlement,companyPaidAt:'2026-12-18T13:00:00Z',status:'company_paid'}));
 assert.ok(readPixSettlement({...settlement,companyPaidAt:'2026-12-18T13:00:00Z',professionalConfirmedAt:'2026-12-18T14:00:00Z',status:'confirmed'}));
 assert.ok(readPixSettlement({...settlement,keyType:null,pixKey:null,holderName:null,brcode:null}),'anonymized snapshot is still a valid record');
 for(const x of [null,{...settlement,status:'confirmed'},{...settlement,amountCents:0},{...settlement,companyPaidAt:'2026-12-18T13:00:00Z'},{...settlement,keyType:'iban'}])assert.equal(readPixSettlement(x),null);
});

test('settlement requests map business errors to explicit states',async()=>{
 assert.equal((await pixSettlementRequest(async()=>response(201,settlement),()=>true)).status,'ready');
 assert.equal((await pixSettlementRequest(async()=>response(409,{message:'professional_pix_key_missing'}),()=>true)).status,'key_missing');
 assert.equal((await pixSettlementRequest(async()=>response(409,{message:'assignment_not_completed'}),()=>true)).status,'not_completed');
 assert.equal((await pixSettlementRequest(async()=>response(409,{message:'pix_not_declared_paid'}),()=>true)).status,'not_paid');
 assert.equal((await pixSettlementRequest(async()=>response(403,{}),()=>true)).status,'forbidden');
 assert.equal((await pixSettlementRequest(async()=>response(404,{}),()=>true)).status,'not_found');
 assert.equal((await pixSettlementRequest(async()=>response(201,{...settlement,status:'confirmed'}),()=>true)).status,'unknown');
 assert.equal((await pixSettlementRequest(async()=>response(201,settlement),()=>false)).status,'unknown');
});

test('status labels are explicit and unknown statuses show nothing',()=>{
 assert.match(pixStatusLabel('company_paid'),/confirme/);
 assert.equal(pixStatusLabel('whatever'),'');
 assert.equal(pixStatusLabel(undefined),'');
});
