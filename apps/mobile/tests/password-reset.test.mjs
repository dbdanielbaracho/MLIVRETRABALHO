import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyResetCode,confirmResetCode,newPasswordProblem,requestResetCode,resetCodeValid} from '../lib/password-reset.ts';

const reply=status=>async()=>({status,ok:status>=200&&status<300});
test('request answers map to screen states',async()=>{
  assert.equal(await requestResetCode(reply(202)),'sent');assert.equal(await requestResetCode(reply(400)),'invalid_email');
  assert.equal(await requestResetCode(reply(503)),'unavailable');assert.equal(await requestResetCode(reply(500)),'failed');
  assert.equal(await requestResetCode(async()=>{throw Error('offline')}),'failed');
});
test('code check comes before the new password',async()=>{
  assert.equal(await verifyResetCode(reply(200)),'verified');assert.equal(await verifyResetCode(reply(400)),'invalid_code');
  assert.equal(await verifyResetCode(reply(500)),'failed');assert.equal(await verifyResetCode(async()=>{throw Error('offline')}),'failed');
});
test('confirm answers map to screen states',async()=>{
  assert.equal(await confirmResetCode(reply(200)),'done');assert.equal(await confirmResetCode(reply(400)),'expired');assert.equal(await confirmResetCode(reply(502)),'failed');
});
test('code and new password are checked before sending',()=>{
  assert.equal(resetCodeValid(' 012345 '),true);for(const bad of ['12345','abcdef','1234567'])assert.equal(resetCodeValid(bad),false);
  assert.equal(newPasswordProblem('curta','curta')?.includes('8 caracteres'),true);
  assert.equal(newPasswordProblem('senha-nova-1','senha-nova-2'),'As senhas não conferem.');
  assert.equal(newPasswordProblem('senha-nova-1','senha-nova-1'),null);
});
