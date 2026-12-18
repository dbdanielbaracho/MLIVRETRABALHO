import test from 'node:test';
import assert from 'node:assert/strict';
import {readPixSettlement,pixErrorMessage,formatCents} from './pix-settlement.ts';

const base={assignmentId:'0f8fad5b-d9cb-469f-a165-70867728950e',amountCents:2345,keyType:'email',pixKey:'maria@exemplo.com',holderName:'Maria',txid:'MLT0f8fad5bd9cb469fa16570',brcode:'000201...',createdAt:'2026-12-18T12:00:00.000Z',companyPaidAt:null,professionalConfirmedAt:null,status:'issued'};

test('settlement reader accepts consistent states only',()=>{
  assert.ok(readPixSettlement(base));
  assert.ok(readPixSettlement({...base,companyPaidAt:'2026-12-18T13:00:00Z',status:'company_paid'}));
  assert.ok(readPixSettlement({...base,keyType:null,pixKey:null,holderName:null,brcode:null}));
  for(const x of [null,[],{...base,status:'company_paid'},{...base,amountCents:-1},{...base,createdAt:'x'},{...base,pixKey:1}])assert.equal(readPixSettlement(x),null);
});

test('errors are explained in Portuguese without raw server text',()=>{
  assert.match(pixErrorMessage(409,'professional_pix_key_missing'),/chave Pix/);
  assert.match(pixErrorMessage(403,undefined),/proprietário/);
  assert.equal(pixErrorMessage(500,'stack'),'Não foi possível concluir a operação (HTTP 500). Atualize antes de tentar de novo.');
  assert.equal(formatCents(2345),'R$ 23,45');
});
