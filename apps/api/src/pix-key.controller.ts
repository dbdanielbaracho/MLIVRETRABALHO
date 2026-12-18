import {BadRequestException,Body,ConflictException,Controller,Get,Headers,Put,UnauthorizedException} from '@nestjs/common';
import {AuthService} from './auth.service';
import {DatabaseService} from './database.service';
import {normalizePixKey,type PixKeyType} from './pix-brcode';
import {PlatformPixService} from './platform-pix.controller';

export type PixKeyInput={keyType:PixKeyType;pixKey:string;holderName:string;expectedRevision:number};

export function pixKeyInput(value:unknown):PixKeyInput|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const b=value as Record<string,unknown>;
 if(Object.keys(b).some(k=>!['keyType','pixKey','holderName','expectedRevision'].includes(k)))return null;
 if(!Number.isSafeInteger(b.expectedRevision)||(b.expectedRevision as number)<0)return null;
 const pixKey=normalizePixKey(b.keyType,b.pixKey);if(!pixKey)return null;
 if(typeof b.holderName!=='string'||/[\p{Cc}\p{Cf}]/u.test(b.holderName))return null;
 const holderName=b.holderName.normalize('NFC').trim().replace(/\s+/gu,' ');
 if(!holderName||Array.from(holderName).length>100)return null;
 return {keyType:b.keyType as PixKeyType,pixKey,holderName,expectedRevision:b.expectedRevision as number};
}

const projection='key_type AS "keyType",pix_key AS "pixKey",holder_name AS "holderName",revision::float8 AS revision,updated_at AS "updatedAt"';
const empty=()=>({configured:false,keyType:null,pixKey:null,holderName:null,revision:0,updatedAt:null});

// Identity-owned payout key (same boundary as preferences): no tenant runtime access.
@Controller('me/pix-key') export class PixKeyController{
 constructor(private readonly db:DatabaseService,private readonly auth:AuthService,private readonly platformPix:PlatformPixService){}
 private async owner<T>(identityId:string,work:(client:import('pg').PoolClient)=>Promise<T>){
  return this.db.transaction(async client=>{
   const active=await client.query('SELECT id FROM identities WHERE id=$1 AND deactivated_at IS NULL FOR SHARE',[identityId]);
   if(!active.rows[0])throw new UnauthorizedException();
   const profile=await client.query('SELECT id FROM professional_profiles WHERE identity_id=$1 FOR KEY SHARE',[identityId]);
   if(!profile.rows[0])throw new BadRequestException('professional_profile_required');
   return work(client);
  });
 }
 @Get() async get(@Headers('authorization') authorization?:string){
  const identity=await this.auth.identityFromAuthorization(authorization);
  return this.owner(identity.id,async client=>{const row=(await client.query('SELECT '+projection+' FROM professional_pix_keys WHERE identity_id=$1',[identity.id])).rows[0];return row?{configured:true,...row}:empty();});
 }
 @Put() async put(@Body() body:unknown,@Headers('authorization') authorization?:string){
  const identity=await this.auth.identityFromAuthorization(authorization),input=pixKeyInput(body);
  if(!input)throw new BadRequestException('pix_key_input_invalid');
  const saved=await this.owner(identity.id,async client=>{
   const row=(await client.query(`INSERT INTO professional_pix_keys(identity_id,key_type,pix_key,holder_name,revision)
    SELECT $1,$2,$3,$4,1 WHERE $5::bigint=0
    ON CONFLICT(identity_id) DO NOTHING RETURNING ${projection}`,[identity.id,input.keyType,input.pixKey,input.holderName,input.expectedRevision])).rows[0];
   if(row)return {configured:true,...row};
   const updated=(await client.query(`UPDATE professional_pix_keys SET key_type=$2,pix_key=$3,holder_name=$4,revision=revision+1,updated_at=now()
    WHERE identity_id=$1 AND revision=$5 AND $5::bigint>0 AND revision<9007199254740991 RETURNING ${projection}`,[identity.id,input.keyType,input.pixKey,input.holderName,input.expectedRevision])).rows[0];
   if(!updated)throw new ConflictException('pix_key_revision_conflict');
   return {configured:true,...updated};
  });
  // Platform payouts waiting for a key are retried in the background.
  void this.platformPix.retryForProfessionalIdentity(identity.id).catch(()=>undefined);
  return saved;
 }
}
