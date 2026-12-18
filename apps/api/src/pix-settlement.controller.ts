import {BadRequestException,ConflictException,Controller,ForbiddenException,Get,Headers,NotFoundException,Param,Post} from '@nestjs/common';
import {AuthService} from './auth.service';
import {DatabaseService} from './database.service';
import {buildPixBrCode,pixTxidForAssignment} from './pix-brcode';

// Pix direct settlement (phase 1, see docs/DECISOES.md): the company pays the
// professional directly with a static BR Code for the professional's own key.
// The platform never holds funds and never writes payment_events/earnings_ledger.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAYMENT_ROLES=['owner','admin'];
const projection=`s.assignment_id AS "assignmentId",s.amount_cents AS "amountCents",s.key_type AS "keyType",s.pix_key AS "pixKey",
 s.holder_name AS "holderName",s.txid,s.brcode,s.created_at AS "createdAt",s.company_paid_at AS "companyPaidAt",
 s.professional_confirmed_at AS "professionalConfirmedAt",
 CASE WHEN s.professional_confirmed_at IS NOT NULL THEN 'confirmed' WHEN s.company_paid_at IS NOT NULL THEN 'company_paid' ELSE 'issued' END AS status`;

@Controller('company/assignments')
export class CompanyPixSettlementController{
 constructor(private readonly db:DatabaseService,private readonly auth:AuthService){}

 // Membership is checked before any input validation so foreign callers always get 401.
 private async company(authorization?:string,tenantId?:string){
  const identity=await this.auth.identityFromAuthorization(authorization);
  if(!tenantId)throw new BadRequestException('tenant_required');
  const membership=await this.auth.requireMembership(identity.id,tenantId);
  if(!PAYMENT_ROLES.includes(membership.role))throw new ForbiddenException('payment_role_required');
  return {identity,tenantId};
 }

 private async read(tenantId:string,assignmentId:string){
  return this.db.tenant(tenantId,async client=>(await client.query(`SELECT ${projection} FROM assignment_pix_settlements s WHERE s.assignment_id=$1 AND s.tenant_id=$2`,[assignmentId,tenantId])).rows[0]??null);
 }

 @Get(':assignmentId/pix')
 async get(@Param('assignmentId') assignmentId:string,@Headers('authorization') authorization?:string,@Headers('x-tenant-id') tenant?:string){
  const {tenantId}=await this.company(authorization,tenant);
  if(!UUID.test(assignmentId))throw new BadRequestException('assignment_invalid');
  const settlement=await this.read(tenantId,assignmentId);
  if(!settlement)throw new NotFoundException('pix_settlement_not_found');
  return settlement;
 }

 @Post(':assignmentId/pix')
 async issue(@Param('assignmentId') assignmentId:string,@Headers('authorization') authorization?:string,@Headers('x-tenant-id') tenant?:string){
  const {identity,tenantId}=await this.company(authorization,tenant);
  if(!UUID.test(assignmentId))throw new BadRequestException('assignment_invalid');
  const existing=await this.read(tenantId,assignmentId);
  if(existing)return existing;
  const assignment=await this.db.tenant(tenantId,async client=>(await client.query<{professionalId:string;status:string;amountCents:number|null;title:string}>(
   `SELECT wa.professional_id AS "professionalId",wa.status,e.amount_cents AS "amountCents",j.title
    FROM work_assignments wa JOIN company_jobs j ON j.id=wa.job_id AND j.tenant_id=wa.tenant_id
    LEFT JOIN earnings_ledger e ON e.assignment_id=wa.id AND e.tenant_id=wa.tenant_id
    WHERE wa.id=$1 AND wa.tenant_id=$2`,[assignmentId,tenantId])).rows[0]);
  if(!assignment)throw new NotFoundException('assignment_not_found');
  if(assignment.status!=='completed')throw new ConflictException('assignment_not_completed');
  if(!assignment.amountCents||assignment.amountCents<=0)throw new ConflictException('assignment_amount_missing');
  // One settlement method per assignment: already in a platform invoice (migration 0087).
  const invoiced=await this.db.tenant(tenantId,async client=>(await client.query('SELECT 1 FROM company_invoice_items WHERE assignment_id=$1 AND tenant_id=$2 AND released_at IS NULL',[assignmentId,tenantId])).rowCount);
  if(invoiced)throw new ConflictException('assignment_in_platform_invoice');
  // The payout key is identity-owned (no tenant runtime access): read it only after
  // the tenant-scoped query proved this completed assignment belongs to the company.
  const payee=(await this.db.query<{keyType:string;pixKey:string;holderName:string;city:string|null}>(
   `SELECT k.key_type AS "keyType",k.pix_key AS "pixKey",k.holder_name AS "holderName",p.home_city AS city
    FROM professional_profiles p JOIN identities i ON i.id=p.identity_id AND i.deactivated_at IS NULL
    JOIN professional_pix_keys k ON k.identity_id=p.identity_id WHERE p.id=$1`,[assignment.professionalId])).rows[0];
  if(!payee)throw new ConflictException('professional_pix_key_missing');
  const txid=pixTxidForAssignment(assignmentId);
  const brcode=buildPixBrCode({key:payee.pixKey,holderName:payee.holderName,city:payee.city??'',amountCents:assignment.amountCents,txid,description:assignment.title});
  return this.db.tenant(tenantId,async client=>{
   await client.query(`INSERT INTO assignment_pix_settlements(assignment_id,tenant_id,professional_id,amount_cents,key_type,pix_key,holder_name,txid,brcode,created_by_identity_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(assignment_id) DO NOTHING`,
    [assignmentId,tenantId,assignment.professionalId,assignment.amountCents,payee.keyType,payee.pixKey,payee.holderName,txid,brcode,identity.id])
    .catch((error:{code?:string;message?:string})=>{if(error?.code==='P0001'&&error.message==='assignment_in_platform_invoice')throw new ConflictException('assignment_in_platform_invoice');throw error;});
   return (await client.query(`SELECT ${projection} FROM assignment_pix_settlements s WHERE s.assignment_id=$1 AND s.tenant_id=$2`,[assignmentId,tenantId])).rows[0];
  });
 }

 @Post(':assignmentId/pix/paid')
 async paid(@Param('assignmentId') assignmentId:string,@Headers('authorization') authorization?:string,@Headers('x-tenant-id') tenant?:string){
  const {identity,tenantId}=await this.company(authorization,tenant);
  if(!UUID.test(assignmentId))throw new BadRequestException('assignment_invalid');
  return this.db.tenant(tenantId,async client=>{
   const current=(await client.query(`SELECT ${projection} FROM assignment_pix_settlements s WHERE s.assignment_id=$1 AND s.tenant_id=$2 FOR UPDATE`,[assignmentId,tenantId])).rows[0];
   if(!current)throw new NotFoundException('pix_settlement_not_found');
   if(current.companyPaidAt)return current;
   await client.query('UPDATE assignment_pix_settlements SET company_paid_at=now(),company_paid_by_identity_id=$3 WHERE assignment_id=$1 AND tenant_id=$2',[assignmentId,tenantId,identity.id]);
   return (await client.query(`SELECT ${projection} FROM assignment_pix_settlements s WHERE s.assignment_id=$1 AND s.tenant_id=$2`,[assignmentId,tenantId])).rows[0];
  });
 }
}

@Controller('earnings')
export class ProfessionalPixConfirmationController{
 constructor(private readonly db:DatabaseService,private readonly auth:AuthService){}

 @Post(':assignmentId/pix/confirm')
 async confirm(@Param('assignmentId') assignmentId:string,@Headers('authorization') authorization?:string,@Headers('x-tenant-id') tenant?:string){
  const identity=await this.auth.identityFromAuthorization(authorization);
  if(!tenant)throw new BadRequestException('tenant_required');
  const membership=await this.auth.requireMembership(identity.id,tenant);
  if(!UUID.test(assignmentId))throw new BadRequestException('assignment_invalid');
  if(membership.role!=='professional')throw new ForbiddenException('professional_role_required');
  return this.db.tenant(tenant,async client=>{
   const current=(await client.query(`SELECT ${projection} FROM assignment_pix_settlements s JOIN professional_profiles p ON p.id=s.professional_id
    WHERE s.assignment_id=$1 AND s.tenant_id=$2 AND p.identity_id=$3 FOR UPDATE OF s`,[assignmentId,tenant,identity.id])).rows[0];
   if(!current)throw new NotFoundException('pix_settlement_not_found');
   if(current.professionalConfirmedAt)return current;
   if(!current.companyPaidAt)throw new ConflictException('pix_not_declared_paid');
   await client.query('UPDATE assignment_pix_settlements SET professional_confirmed_at=now() WHERE assignment_id=$1 AND tenant_id=$2',[assignmentId,tenant]);
   return (await client.query(`SELECT ${projection} FROM assignment_pix_settlements s WHERE s.assignment_id=$1 AND s.tenant_id=$2`,[assignmentId,tenant])).rows[0];
  });
 }
}
