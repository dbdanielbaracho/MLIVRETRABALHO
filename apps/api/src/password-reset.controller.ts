import {BadRequestException,Body,Controller,HttpCode,Injectable,Post,ServiceUnavailableException} from '@nestjs/common';
import {createHash,randomBytes,randomInt,scryptSync,timingSafeEqual} from 'node:crypto';
import {DatabaseService} from './database.service';
import {Mailer,passwordResetMail} from './mailer';

// "Esqueci minha senha": a 6-digit code by e-mail, then a new password.
// The request answers the same way whether the e-mail exists or not (no account
// enumeration). Codes are salted hashes, expire in 15 minutes, allow 5 attempts,
// are single use, and at most 3 are issued per identity per hour. A successful reset
// ends every session of the identity and clears its sign-in lock.
export const RESET_CODE_MINUTES=15;
const RESET_MAX_ATTEMPTS=5;
const RESET_MAX_PER_HOUR=3;
const MAX_EMAIL_LENGTH=320;
const MIN_PASSWORD=8,MAX_PASSWORD=128;

const normalizedEmail=(v:string)=>v.trim().toLowerCase();
export function resetEmailInput(value:unknown):string|null{
 if(typeof value!=='string')return null;const v=normalizedEmail(value);
 return v.length>=3&&v.length<=MAX_EMAIL_LENGTH&&/^[^\s@]+@[^\s@]+$/.test(v)?v:null;
}
export function resetConfirmInput(body:unknown):{email:string;code:string;newPassword:string}|null{
 if(!body||typeof body!=='object'||Array.isArray(body))return null;const b=body as Record<string,unknown>;
 if(Object.keys(b).some(k=>!['email','code','newPassword'].includes(k)))return null;
 const email=resetEmailInput(b.email);if(!email)return null;
 if(typeof b.code!=='string'||!/^\d{6}$/.test(b.code.trim()))return null;
 if(typeof b.newPassword!=='string'||b.newPassword.length<MIN_PASSWORD||b.newPassword.length>MAX_PASSWORD)return null;
 return {email,code:b.code.trim(),newPassword:b.newPassword};
}
export const codeHash=(salt:string,code:string)=>createHash('sha256').update(salt+':'+code).digest('hex');
const sameHash=(a:string,b:string)=>a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const encodePassword=(password:string)=>{const salt=randomBytes(16);const hash=scryptSync(password,salt,64);return 'scrypt$'+salt.toString('hex')+'$'+hash.toString('hex');};

@Injectable()
export class PasswordResetMailer{readonly mailer=new Mailer();}

@Controller('auth/password-reset')
export class PasswordResetController{
 constructor(private readonly db:DatabaseService,private readonly mail:PasswordResetMailer){}

 @Post('request') @HttpCode(202)
 async request(@Body() body:unknown){
  const email=body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).every(k=>k==='email')?resetEmailInput((body as {email?:unknown}).email):null;
  if(!email)throw new BadRequestException('invalid_email');
  if(!this.mail.mailer.configured)throw new ServiceUnavailableException('password_reset_unavailable');
  const identity=(await this.db.query<{id:string}>('SELECT id FROM identities WHERE email=$1 AND deactivated_at IS NULL',[email])).rows[0];
  if(!identity){codeHash(randomBytes(16).toString('hex'),'000000');return {accepted:true};}
  const code=String(randomInt(0,1000000)).padStart(6,'0'),salt=randomBytes(16).toString('hex');
  const issued=await this.db.transaction(async db=>{
   await db.query('SELECT id FROM identities WHERE id=$1 FOR UPDATE',[identity.id]);
   const recent=(await db.query<{n:number}>("SELECT count(*)::int AS n FROM password_reset_codes WHERE identity_id=$1 AND created_at>now()-interval '1 hour'",[identity.id])).rows[0]?.n??0;
   if(recent>=RESET_MAX_PER_HOUR)return null;
   await db.query('UPDATE password_reset_codes SET used_at=now() WHERE identity_id=$1 AND used_at IS NULL',[identity.id]);
   return (await db.query<{id:string}>(`INSERT INTO password_reset_codes(identity_id,code_salt,code_hash,expires_at) VALUES($1,$2,$3,now()+($4::int*interval '1 minute')) RETURNING id`,[identity.id,salt,codeHash(salt,code),RESET_CODE_MINUTES])).rows[0]?.id??null;
  });
  if(issued){
   try{await this.mail.mailer.send({...passwordResetMail(email,code,RESET_CODE_MINUTES),idempotencyKey:'password-reset/'+issued});}
   catch(error){
    // The code was never delivered: retire it so it cannot be guessed; the answer stays the same.
    await this.db.query('UPDATE password_reset_codes SET used_at=now() WHERE id=$1',[issued]);
    console.error(JSON.stringify({event:'password_reset_mail_failed',code:(error as {code?:string})?.code??'unknown',status:(error as {status?:number})?.status??null}));
   }
  }
  return {accepted:true};
 }

 @Post('confirm') @HttpCode(200)
 async confirm(@Body() body:unknown){
  const input=resetConfirmInput(body);if(!input)throw new BadRequestException('invalid_reset');
  const identity=(await this.db.query<{id:string}>('SELECT id FROM identities WHERE email=$1 AND deactivated_at IS NULL',[input.email])).rows[0];
  if(!identity){codeHash(randomBytes(16).toString('hex'),input.code);throw new BadRequestException('invalid_or_expired_code');}
  const ok=await this.db.transaction(async db=>{
   const row=(await db.query<{id:string;salt:string;hash:string;attempts:number}>(`SELECT id,code_salt AS salt,code_hash AS hash,attempts FROM password_reset_codes
    WHERE identity_id=$1 AND used_at IS NULL AND expires_at>now() ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,[identity.id])).rows[0];
   if(!row)return false;
   if(!sameHash(codeHash(row.salt,input.code),row.hash)){
    const attempts=row.attempts+1;
    await db.query('UPDATE password_reset_codes SET attempts=$2::int,used_at=CASE WHEN $2::int>=$3::int THEN now() ELSE NULL END WHERE id=$1',[row.id,attempts,RESET_MAX_ATTEMPTS]);
    return false;
   }
   await db.query('UPDATE password_reset_codes SET used_at=now() WHERE identity_id=$1 AND used_at IS NULL',[identity.id]);
   await db.query('UPDATE identities SET password_hash=$2 WHERE id=$1',[identity.id,encodePassword(input.newPassword)]);
   await db.query('DELETE FROM sessions WHERE identity_id=$1',[identity.id]);
   await db.query('DELETE FROM auth_signin_limits WHERE identity_id=$1',[identity.id]);
   return true;
  });
  if(!ok)throw new BadRequestException('invalid_or_expired_code');
  return {reset:true};
 }
}
