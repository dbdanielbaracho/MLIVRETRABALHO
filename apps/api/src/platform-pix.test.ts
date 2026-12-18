import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AsaasClient,AsaasError,asaasPixKey,asaasWebhookTokenValid,reaisToCents} from './asaas-client';
import {billingProfileInput,invoiceDueDate} from './platform-pix.controller';

const json=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});

test('Asaas client sends the API key, converts cents to reais and reads ids',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const fake=(async(url:string,init:RequestInit)=>{calls.push({url,init});
    if(url.endsWith('/customers'))return json(200,{id:'cus_1'});
    if(url.endsWith('/payments'))return json(200,{id:'pay_1',status:'PENDING'});
    if(url.endsWith('/payments/pay_1/pixQrCode'))return json(200,{payload:'000201...',encodedImage:'iVBOR',expirationDate:'2027-12-19 23:59:59'});
    if(url.endsWith('/transfers'))return json(200,{object:'transfer',id:'tra_1'});
    return json(404,{});}) as unknown as typeof fetch;
  const client=new AsaasClient('key_123','https://sandbox.test/v3/',fake);
  assert.equal(await client.createCustomer({name:'Bar do Zé',cpfCnpj:'43540730000198',email:null,externalReference:'t1'}),'cus_1');
  assert.equal(await client.createPixPayment({customer:'cus_1',amountCents:2345,dueDate:'2026-12-19',description:'d',externalReference:'t1:i1'}),'pay_1');
  assert.deepEqual(await client.pixQrCode('pay_1'),{payload:'000201...',encodedImage:'iVBOR',expirationDate:'2027-12-19 23:59:59'});
  assert.equal(await client.transferPix({amountCents:2345,key:{pixAddressKey:'11987654321',pixAddressKeyType:'PHONE'},description:'r',externalReference:'t1:a1'}),'tra_1');
  assert.equal(calls[0]!.url,'https://sandbox.test/v3/customers');
  assert.equal((calls[0]!.init.headers as Record<string,string>).access_token,'key_123');
  const payment=JSON.parse(String(calls[1]!.init.body));assert.equal(payment.billingType,'PIX');assert.equal(payment.value,23.45);
  assert.equal(JSON.parse(String(calls[3]!.init.body)).pixAddressKeyType,'PHONE');
});

test('Asaas client fails closed without key, on HTTP errors and on invalid bodies',async()=>{
  await assert.rejects(new AsaasClient(undefined,'https://x/v3').createCustomer({name:'a',cpfCnpj:'1',externalReference:'t'}),(e:unknown)=>e instanceof AsaasError&&e.code==='asaas_not_configured');
  const failing=(async()=>json(400,{errors:[{code:'invalid'}]})) as unknown as typeof fetch;
  await assert.rejects(new AsaasClient('k','https://x/v3',failing).createPixPayment({customer:'c',amountCents:1,dueDate:'d',description:'d',externalReference:'r'}),(e:unknown)=>e instanceof AsaasError&&e.code==='asaas_request_failed'&&e.status===400);
  const noId=(async()=>json(200,{})) as unknown as typeof fetch;
  await assert.rejects(new AsaasClient('k','https://x/v3',noId).transferPix({amountCents:1,key:{pixAddressKey:'a@b.co',pixAddressKeyType:'EMAIL'},description:'d',externalReference:'r'}),(e:unknown)=>e instanceof AsaasError&&e.code==='asaas_response_invalid');
});

test('Pix keys are mapped to Asaas key types',()=>{
  assert.deepEqual(asaasPixKey('cpf','52998224725'),{pixAddressKey:'52998224725',pixAddressKeyType:'CPF'});
  assert.deepEqual(asaasPixKey('phone','+5511987654321'),{pixAddressKey:'11987654321',pixAddressKeyType:'PHONE'});
  assert.deepEqual(asaasPixKey('random','123e4567-e89b-12d3-a456-426614174000'),{pixAddressKey:'123e4567-e89b-12d3-a456-426614174000',pixAddressKeyType:'EVP'});
  assert.equal(asaasPixKey('phone','11987654321'),null);
  assert.equal(asaasPixKey('iban','x'),null);
});

test('webhook token is compared exactly and fails closed when unset',()=>{
  assert.equal(asaasWebhookTokenValid('secret-token','secret-token'),true);
  assert.equal(asaasWebhookTokenValid('secret-tokeN','secret-token'),false);
  assert.equal(asaasWebhookTokenValid(undefined,'secret-token'),false);
  assert.equal(asaasWebhookTokenValid('anything',undefined),false);
  assert.equal(reaisToCents(23.45),2345);assert.ok(Number.isNaN(reaisToCents('23.45')));
});

test('billing profile validates CNPJ/CPF check digits and normalizes fields',()=>{
  assert.deepEqual(billingProfileInput({legalName:'  HSIT   Ltda ',document:'43.540.730/0001-98',email:'Financeiro@HSIT.com.br',expectedRevision:0}),
    {legalName:'HSIT Ltda',document:'43540730000198',email:'financeiro@hsit.com.br',expectedRevision:0});
  assert.equal(billingProfileInput({legalName:'Maria',document:'529.982.247-25',expectedRevision:2})?.document,'52998224725');
  for(const body of [null,{},{legalName:'',document:'43540730000198',expectedRevision:0},{legalName:'X',document:'43540730000199',expectedRevision:0},
    {legalName:'X',document:'123',expectedRevision:0},{legalName:'X',document:'43540730000198',email:'bad',expectedRevision:0},
    {legalName:'X',document:'43540730000198',expectedRevision:-1},{legalName:'X',document:'43540730000198',expectedRevision:0,tenantId:'other'}])
    assert.equal(billingProfileInput(body),null,JSON.stringify(body));
});

test('invoice due date is the next day in São Paulo',()=>{
  assert.equal(invoiceDueDate(new Date('2026-12-18T12:00:00Z')),'2026-12-19');
  assert.equal(invoiceDueDate(new Date('2026-12-19T02:30:00Z')),'2026-12-19');
});
