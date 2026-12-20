import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Mailer,MailerError,passwordResetMail} from './mailer';
import {codeHash,resetConfirmInput,resetEmailInput,resetVerifyInput} from './password-reset.controller';

const json=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});

test('mailer sends through Resend with bearer key, sender and idempotency key',async()=>{
  const calls:{url:string;init:RequestInit}[]=[];
  const fake=(async(url:string,init:RequestInit)=>{calls.push({url,init});return json(200,{id:'em_1'});}) as unknown as typeof fetch;
  const mailer=new Mailer('re_key','MLIVRETRABALHO <nao-responda@exemplo.com>','https://mail.test/',fake);
  assert.equal(await mailer.send({to:'a@b.co',subject:'s',text:'t',html:'<p>h</p>',idempotencyKey:'password-reset/1'}),'em_1');
  assert.equal(calls[0]!.url,'https://mail.test/emails');
  const headers=calls[0]!.init.headers as Record<string,string>;
  assert.equal(headers.authorization,'Bearer re_key');assert.equal(headers['idempotency-key'],'password-reset/1');
  const body=JSON.parse(String(calls[0]!.init.body));assert.deepEqual(body.to,['a@b.co']);assert.equal(body.from,'MLIVRETRABALHO <nao-responda@exemplo.com>');
});

test('mailer fails closed without configuration and on provider errors',async()=>{
  assert.equal(new Mailer(undefined,'x').configured,false);assert.equal(new Mailer('k',undefined).configured,false);
  await assert.rejects(new Mailer(undefined,undefined).send({to:'a@b.co',subject:'s',text:'t',html:'h',idempotencyKey:'k'}),(e:unknown)=>e instanceof MailerError&&e.code==='mail_not_configured');
  const failing=(async()=>json(422,{message:'invalid'})) as unknown as typeof fetch;
  await assert.rejects(new Mailer('k','f','https://m',failing).send({to:'a@b.co',subject:'s',text:'t',html:'h',idempotencyKey:'k'}),(e:unknown)=>e instanceof MailerError&&e.status===422);
});

test('reset e-mail carries the code and validity in Portuguese',()=>{
  const m=passwordResetMail('a@b.co','042137',15);
  assert.match(m.subject,/042137/);assert.match(m.text,/vale por 15 minutos/);assert.match(m.html,/042137/);assert.match(m.text,/ignore este e-mail/);
});

test('reset inputs are validated and normalized',()=>{
  assert.equal(resetEmailInput('  Pessoa@Exemplo.COM '),'pessoa@exemplo.com');
  for(const bad of ['','semarroba',' a @b.co',42,null])assert.equal(resetEmailInput(bad),null);
  assert.deepEqual(resetConfirmInput({email:'A@b.co',code:' 012345 ',newPassword:'nova-senha-1'}),{email:'a@b.co',code:'012345',newPassword:'nova-senha-1'});
  for(const bad of [{email:'a@b.co',code:'12345',newPassword:'nova-senha-1'},{email:'a@b.co',code:'abcdef',newPassword:'nova-senha-1'},{email:'a@b.co',code:'123456',newPassword:'curta'},{email:'a@b.co',code:'123456',newPassword:'nova-senha-1',extra:1},null,[]])
    assert.equal(resetConfirmInput(bad),null,JSON.stringify(bad));
  assert.deepEqual(resetVerifyInput({email:'A@b.co',code:'012345'}),{email:'a@b.co',code:'012345'});
  for(const bad of [{email:'a@b.co',code:'1234'},{email:'a@b.co',code:'123456',newPassword:'nova-senha-1'},{code:'123456'},null])assert.equal(resetVerifyInput(bad),null,JSON.stringify(bad));
  assert.equal(codeHash('s','123456').length,64);assert.notEqual(codeHash('s1','123456'),codeHash('s2','123456'));
});
