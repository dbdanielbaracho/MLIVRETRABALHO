import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildPixBrCode,crc16Ccitt,emvText,normalizePixKey,pixTxidForAssignment} from './pix-brcode';

test('CRC16-CCITT (0x1021, init 0xFFFF) matches the reference check value',()=>{
  assert.equal(crc16Ccitt('123456789'),'29B1');
});

test('Pix keys are validated and normalized to their DICT form',()=>{
  assert.equal(normalizePixKey('cpf','529.982.247-25'),'52998224725');
  assert.equal(normalizePixKey('cpf','529.982.247-24'),null);
  assert.equal(normalizePixKey('cpf','111.111.111-11'),null);
  assert.equal(normalizePixKey('cnpj','43.540.730/0001-98'),'43540730000198');
  assert.equal(normalizePixKey('cnpj','43.540.730/0001-99'),null);
  assert.equal(normalizePixKey('email',' Fulano@Exemplo.com.BR '),'fulano@exemplo.com.br');
  assert.equal(normalizePixKey('email','sem-arroba'),null);
  assert.equal(normalizePixKey('phone','(11) 98765-4321'),'+5511987654321');
  assert.equal(normalizePixKey('phone','+55 11 98765-4321'),'+5511987654321');
  assert.equal(normalizePixKey('phone','123'),null);
  assert.equal(normalizePixKey('random','123E4567-E89B-12D3-A456-426614174000'),'123e4567-e89b-12d3-a456-426614174000');
  assert.equal(normalizePixKey('random','not-a-uuid'),null);
  assert.equal(normalizePixKey('iban','x'),null);
  assert.equal(normalizePixKey('cpf',42),null);
});

test('EMV text is ASCII upper case and truncated',()=>{
  assert.equal(emvText('João da Conceição Ñandú',25),'JOAO DA CONCEICAO NANDU');
  assert.equal(emvText('São Paulo',15),'SAO PAULO');
  assert.equal(emvText('Aparecida de Goiânia',15),'APARECIDA DE GO');
});

test('BR Code has the EMV structure, the amount and a valid CRC',()=>{
  const code=buildPixBrCode({key:'+5511987654321',holderName:'Maria José',city:'São Paulo',amountCents:15050,txid:'MLT123abc',description:'Turno bar'});
  assert.ok(code.startsWith('000201'));
  assert.ok(code.includes('0014br.gov.bcb.pix0114+5511987654321'));
  assert.ok(code.includes('5204000053039865406150.505802BR5910MARIA JOSE6009SAO PAULO'));
  assert.ok(code.includes('62130509MLT123abc6304'));
  assert.equal(code.slice(-4),crc16Ccitt(code.slice(0,-4)));
});

test('BR Code rejects invalid amount and txid, and drops a description that would overflow field 26',()=>{
  assert.throws(()=>buildPixBrCode({key:'a@b.co',holderName:'X',city:'Y',amountCents:0,txid:'T1'}),/pix_amount_invalid/);
  assert.throws(()=>buildPixBrCode({key:'a@b.co',holderName:'X',city:'Y',amountCents:100,txid:'has-dash'}),/pix_txid_invalid/);
  const longKey='a'.repeat(65)+'@exemplo.com';
  const code=buildPixBrCode({key:longKey,holderName:'X',city:'Y',amountCents:100,txid:'T1',description:'descricao longa demais para caber'});
  assert.ok(!code.includes('DESCRICAO'));
  assert.equal(code.slice(-4),crc16Ccitt(code.slice(0,-4)));
});

test('txid is 25 alphanumerics derived from the assignment id',()=>{
  const txid=pixTxidForAssignment('0f8fad5b-d9cb-469f-a165-70867728950e');
  assert.equal(txid,'MLT0f8fad5bd9cb469fa16570');
  assert.match(txid,/^[A-Za-z0-9]{25}$/);
  assert.throws(()=>pixTxidForAssignment('x'),/pix_txid_source_invalid/);
});
