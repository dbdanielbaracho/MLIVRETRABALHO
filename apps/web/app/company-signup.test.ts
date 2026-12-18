import {test} from 'node:test';
import assert from 'node:assert/strict';
import {companySignupBody,companySignupError} from './company-signup.ts';

const valid={email:' dono@empresa.com.br ',password:'segura123',confirmPassword:'segura123',workspaceName:'  Bar   do Zé '};

test('valid input builds the exact company signup body',()=>{
  assert.deepEqual(companySignupBody(valid),{ok:true,body:{email:'dono@empresa.com.br',password:'segura123',accountType:'company',workspaceName:'Bar do Zé'}});
});

test('rejects missing company name, bad e-mail, short or mismatched password',()=>{
  assert.equal(companySignupBody({...valid,workspaceName:'   '}).ok,false);
  assert.equal(companySignupBody({...valid,workspaceName:'x'.repeat(121)}).ok,false);
  assert.equal(companySignupBody({...valid,email:'sem-arroba'}).ok,false);
  assert.equal(companySignupBody({...valid,password:'curta',confirmPassword:'curta'}).ok,false);
  assert.deepEqual(companySignupBody({...valid,confirmPassword:'outra123'}),{ok:false,error:'As senhas não conferem.'});
  assert.equal(companySignupBody({email:null,password:undefined,confirmPassword:1,workspaceName:{}}).ok,false);
});

test('maps API errors to Portuguese messages without exposing raw errors',()=>{
  assert.match(companySignupError(401,'email_in_use'),/já tem conta/);
  assert.match(companySignupError(401,'invalid_signup'),/mínimo de 8/);
  assert.match(companySignupError(400,'workspace_name_required'),/nome da empresa/);
  assert.match(companySignupError(429,undefined),/Muitas tentativas/);
  assert.equal(companySignupError(500,'stack trace'),'Não foi possível criar a conta (HTTP 500). Tente novamente.');
});
