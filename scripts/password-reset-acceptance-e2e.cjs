'use strict';
// "Esqueci minha senha" over real HTTP + PostgreSQL with the simulated Resend API
// (scripts/fake-resend-server.cjs). Runs inside backend-contract-acceptance-e2e.cjs with
// a dedicated identity, so no other journey loses its session.
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');

async function passwordResetJourney({db,call,negative}){
 const base=process.env.RESEND_BASE_URL;assert.ok(base&&new URL(base).hostname==='127.0.0.1','Simulated mail provider must be loopback');
 const mails=async()=>(await fetch(new URL('/__control/emails',base),{signal:AbortSignal.timeout(5000)})).json();
 const failNext=()=>fetch(new URL('/__control/fail',base),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({next:true}),signal:AbortSignal.timeout(5000)});
 const email=`reset-${randomUUID()}@example.test`,oldPassword='senha-antiga-123',newPassword='senha-nova-456';
 await call(null,'POST','/v1/auth/signup',{email,password:oldPassword},201);
 const before=await call(null,'POST','/v1/auth/signin',{email,password:oldPassword},201);
 const actor={token:before.accessToken};
 const codeFor=async()=>{const list=(await mails()).filter(m=>m.to===email);const last=list.at(-1);assert.ok(last,'reset e-mail sent');const code=/\b(\d{6})\b/.exec(last.text)?.[1];assert.ok(code);return {code,count:list.length};};

 // Same answer for unknown accounts, and no e-mail is sent to them.
 const unknown=`ninguem-${randomUUID()}@example.test`;
 assert.deepEqual(await call(null,'POST','/v1/auth/password-reset/request',{email:unknown},202),{accepted:true});
 assert.equal((await mails()).filter(m=>m.to===unknown).length,0);
 await negative(null,'POST','/v1/auth/password-reset/request',{email:'sem-arroba'},400);

 // Provider failure: same answer, and the undelivered code is retired.
 await failNext();
 assert.deepEqual(await call(null,'POST','/v1/auth/password-reset/request',{email},202),{accepted:true});
 assert.equal((await db.query("SELECT count(*)::int AS n FROM password_reset_codes c JOIN identities i ON i.id=c.identity_id WHERE i.email=$1 AND c.used_at IS NULL",[email])).rows[0].n,0);

 // Real request: a code arrives by e-mail; only its salted hash is stored.
 await call(null,'POST','/v1/auth/password-reset/request',{email},202);
 const first=await codeFor();
 const stored=(await db.query("SELECT code_hash FROM password_reset_codes c JOIN identities i ON i.id=c.identity_id WHERE i.email=$1 AND c.used_at IS NULL",[email])).rows;
 assert.equal(stored.length,1);assert.notEqual(stored[0].code_hash,first.code);assert.equal(stored[0].code_hash.length,64);

 // Wrong code and wrong shapes are refused; the account and its session still work.
 const wrong=first.code==='000000'?'111111':'000000';
 await negative(null,'POST','/v1/auth/password-reset/confirm',{email,code:wrong,newPassword},400);
 await negative(null,'POST','/v1/auth/password-reset/confirm',{email:unknown,code:first.code,newPassword},400);
 await negative(null,'POST','/v1/auth/password-reset/confirm',{email,code:first.code,newPassword:'curta'},400);
 await call(actor,'GET','/v1/me',undefined,200);

 // Step 2 of the screen: the code is checked before any new password is asked.
 // A wrong code is refused (and counts as an attempt); the right one is accepted without being used up.
 await negative(null,'POST','/v1/auth/password-reset/verify',{email,code:wrong},400);
 await negative(null,'POST','/v1/auth/password-reset/verify',{email:unknown,code:first.code},400);
 await negative(null,'POST','/v1/auth/password-reset/verify',{email,code:first.code,newPassword},400);
 assert.deepEqual(await call(null,'POST','/v1/auth/password-reset/verify',{email,code:first.code},200),{valid:true});
 assert.equal((await db.query("SELECT attempts FROM password_reset_codes c JOIN identities i ON i.id=c.identity_id WHERE i.email=$1 AND c.used_at IS NULL",[email])).rows[0].attempts,2);
 await call(actor,'GET','/v1/me',undefined,200);

 // Confirm: new password works, old password and old sessions do not, the code is single use.
 assert.deepEqual(await call(null,'POST','/v1/auth/password-reset/confirm',{email,code:first.code,newPassword},200),{reset:true});
 await negative(actor,'GET','/v1/me',undefined,401);
 await negative(null,'POST','/v1/auth/signin',{email,password:oldPassword},401);
 await call(null,'POST','/v1/auth/signin',{email,password:newPassword},201);
 await negative(null,'POST','/v1/auth/password-reset/confirm',{email,code:first.code,newPassword:'outra-senha-789'},400);

 // At most 3 codes per hour (the retired undelivered one counts): the next requests send nothing.
 const sentBefore=(await mails()).filter(m=>m.to===email).length;
 await call(null,'POST','/v1/auth/password-reset/request',{email},202);
 await call(null,'POST','/v1/auth/password-reset/request',{email},202);
 assert.equal((await mails()).filter(m=>m.to===email).length,sentBefore+1,'Only one more code fits in the hourly limit');

 // Five wrong attempts retire the code.
 const second=await codeFor();
 for(let i=0;i<5;i++)await negative(null,'POST',i%2?'/v1/auth/password-reset/verify':'/v1/auth/password-reset/confirm',i%2?{email,code:second.code==='999999'?'888888':'999999'}:{email,code:second.code==='999999'?'888888':'999999',newPassword:'mais-uma-senha'},400);
 await negative(null,'POST','/v1/auth/password-reset/verify',{email,code:second.code},400);
 await negative(null,'POST','/v1/auth/password-reset/confirm',{email,code:second.code,newPassword:'mais-uma-senha'},400);
 await call(null,'POST','/v1/auth/signin',{email,password:newPassword},201);
 console.log('PASSWORD_RESET_HTTP_PG_PASS '+JSON.stringify({noEnumeration:true,codeCheckedBeforePassword:true,providerFailureRetiresCode:true,hashedCodes:true,singleUse:true,sessionsRevoked:true,hourlyLimit:true,attemptLimit:true,simulatedProvider:true,production:false}));
}
module.exports={passwordResetJourney};
