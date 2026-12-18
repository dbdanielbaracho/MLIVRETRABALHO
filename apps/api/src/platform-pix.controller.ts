import {BadRequestException,Body,ConflictException,Controller,ForbiddenException,Get,Headers,HttpCode,HttpException,Injectable,Post,Put,ServiceUnavailableException} from '@nestjs/common';
import {AuthService} from './auth.service';
import {DatabaseService} from './database.service';
import {AsaasClient,AsaasError,asaasPixKey,asaasWebhookTokenValid,reaisToCents} from './asaas-client';
import {normalizePixKey} from './pix-brcode';

// Pix through the platform (invoice), see docs/DECISOES.md and migration 0087.
const PAYMENT_ROLES=['owner','admin'];
const invoiceProjection=`i.id,i.number,i.status,i.amount_cents AS "amountCents",i.pix_payload AS "pixPayload",i.pix_qr_png_base64 AS "pixQrPngBase64",
 i.pix_expires_at AS "pixExpiresAt",i.created_at AS "createdAt",i.paid_at AS "paidAt",
 (SELECT count(*)::int FROM company_invoice_items it WHERE it.invoice_id=i.id AND it.released_at IS NULL) AS "itemCount"`;
const pendingSql=`SELECT e.assignment_id AS "assignmentId",e.amount_cents AS "amountCents",j.title,p.display_name AS "professionalName"
 FROM earnings_ledger e JOIN work_assignments wa ON wa.id=e.assignment_id AND wa.tenant_id=e.tenant_id
 JOIN company_jobs j ON j.id=wa.job_id AND j.tenant_id=wa.tenant_id JOIN professional_profiles p ON p.id=e.professional_id
 WHERE e.tenant_id=$1 AND e.status='payable' AND e.amount_cents>0
  AND NOT EXISTS(SELECT 1 FROM company_invoice_items it WHERE it.assignment_id=e.assignment_id AND it.released_at IS NULL)
  AND NOT EXISTS(SELECT 1 FROM assignment_pix_settlements s WHERE s.assignment_id=e.assignment_id)
 ORDER BY wa.completed_at NULLS LAST,e.assignment_id`;

export type BillingProfileInput={legalName:string;document:string;email:string|null;expectedRevision:number};
export function billingProfileInput(value:unknown):BillingProfileInput|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const b=value as Record<string,unknown>;
 if(Object.keys(b).some(k=>!['legalName','document','email','expectedRevision'].includes(k)))return null;
 if(!Number.isSafeInteger(b.expectedRevision)||(b.expectedRevision as number)<0)return null;
 if(typeof b.legalName!=='string'||/[\p{Cc}\p{Cf}]/u.test(b.legalName))return null;
 const legalName=b.legalName.normalize('NFC').trim().replace(/\s+/gu,' ');
 if(!legalName||Array.from(legalName).length>120)return null;
 if(typeof b.document!=='string')return null;
 const digits=b.document.replace(/\D/g,'');
 const document=digits.length===11?normalizePixKey('cpf',digits):digits.length===14?normalizePixKey('cnpj',digits):null;
 if(!document)return null;
 let email:string|null=null;
 if(b.email!==undefined&&b.email!==null&&b.email!==''){email=normalizePixKey('email',b.email);if(!email)return null;}
 return {legalName,document,email,expectedRevision:b.expectedRevision as number};
}

// Due date for the Pix charge: tomorrow in America/Sao_Paulo (YYYY-MM-DD).
export function invoiceDueDate(now=new Date()):string{
 const local=new Date(now.getTime()-3*3600*1000+24*3600*1000);
 return local.toISOString().slice(0,10);
}

@Injectable()
export class PlatformPixService{
 readonly asaas=new AsaasClient();
 constructor(private readonly db:DatabaseService){}

 // Creates payouts for the paid invoice's items and sends the pending ones. Safe to
 // call repeatedly: a payout row per assignment, and only 'pending' rows are sent.
 async processPayouts(tenantId:string,invoiceId:string){
  const items=await this.db.tenant(tenantId,async c=>(await c.query<{assignmentId:string;amountCents:number;professionalId:string}>(
   `SELECT it.assignment_id AS "assignmentId",it.amount_cents AS "amountCents",wa.professional_id AS "professionalId"
    FROM company_invoice_items it JOIN company_invoices i ON i.id=it.invoice_id AND i.status='paid'
    JOIN work_assignments wa ON wa.id=it.assignment_id AND wa.tenant_id=it.tenant_id
    WHERE it.invoice_id=$1 AND it.tenant_id=$2 AND it.released_at IS NULL`,[invoiceId,tenantId])).rows);
  for(const item of items){
   const key=(await this.db.query<{keyType:string;pixKey:string;holderName:string}>(
    `SELECT k.key_type AS "keyType",k.pix_key AS "pixKey",k.holder_name AS "holderName" FROM professional_profiles p
     JOIN identities i ON i.id=p.identity_id AND i.deactivated_at IS NULL JOIN professional_pix_keys k ON k.identity_id=p.identity_id WHERE p.id=$1`,[item.professionalId])).rows[0];
   await this.db.tenant(tenantId,async c=>{
    await c.query(`INSERT INTO professional_payouts(assignment_id,tenant_id,invoice_id,professional_id,amount_cents,key_type,pix_key,status)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(assignment_id) DO NOTHING`,
     [item.assignmentId,tenantId,invoiceId,item.professionalId,item.amountCents,key?.keyType??null,key?.pixKey??null,key?'pending':'awaiting_key']);
    if(key)await c.query(`UPDATE professional_payouts SET key_type=$2,pix_key=$3,status='pending',updated_at=now() WHERE assignment_id=$1 AND tenant_id=$4 AND status='awaiting_key'`,[item.assignmentId,key.keyType,key.pixKey,tenantId]);
   });
  }
  const pending=await this.db.tenant(tenantId,async c=>(await c.query<{assignmentId:string;amountCents:number;professionalId:string;keyType:string;pixKey:string}>(
   `SELECT assignment_id AS "assignmentId",amount_cents AS "amountCents",professional_id AS "professionalId",key_type AS "keyType",pix_key AS "pixKey"
    FROM professional_payouts WHERE invoice_id=$1 AND tenant_id=$2 AND status='pending' AND provider_transfer_id IS NULL`,[invoiceId,tenantId])).rows);
  for(const payout of pending){
   const key=asaasPixKey(payout.keyType,payout.pixKey);
   if(!key){await this.db.tenant(tenantId,c=>c.query(`UPDATE professional_payouts SET status='failed',failure_reason='pix_key_unsupported',updated_at=now() WHERE assignment_id=$1 AND tenant_id=$2 AND status='pending'`,[payout.assignmentId,tenantId]));continue;}
   // Claim the row before calling the provider so concurrent runs never send twice.
   const claimed=await this.db.tenant(tenantId,async c=>(await c.query(`UPDATE professional_payouts SET status='sent',updated_at=now() WHERE assignment_id=$1 AND tenant_id=$2 AND status='pending' AND provider_transfer_id IS NULL RETURNING 1`,[payout.assignmentId,tenantId])).rowCount===1);
   if(!claimed)continue;
   let transferId:string;
   try{transferId=await this.asaas.transferPix({amountCents:payout.amountCents,key,description:'MLIVRETRABALHO repasse',externalReference:tenantId+':'+payout.assignmentId});}
   catch{await this.db.tenant(tenantId,c=>c.query(`UPDATE professional_payouts SET status='pending',updated_at=now() WHERE assignment_id=$1 AND tenant_id=$2 AND status='sent' AND provider_transfer_id IS NULL`,[payout.assignmentId,tenantId]));continue;}
   await this.db.tenant(tenantId,async c=>{
    await c.query('UPDATE professional_payouts SET provider_transfer_id=$3,updated_at=now() WHERE assignment_id=$1 AND tenant_id=$2',[payout.assignmentId,tenantId,transferId]);
    await this.event(c,tenantId,payout.assignmentId,'payout_sent',payout.amountCents,transferId,payout.professionalId,'asaas:transfer:'+transferId+':sent');
   });
  }
 }

 async event(c:import('pg').PoolClient,tenantId:string,assignmentId:string,type:string,amountCents:number,reference:string,recipient:string|null,idempotencyKey:string){
  await c.query(`INSERT INTO payment_events(tenant_id,provider,assignment_id,event_type,amount_cents,provider_reference,recipient_professional_id,idempotency_key)
   VALUES($1,'asaas',$2,$3,$4,$5,$6,$7) ON CONFLICT(tenant_id,idempotency_key) DO NOTHING`,[tenantId,assignmentId,type,amountCents,reference,recipient,idempotencyKey]);
 }

 // Retry payouts waiting for this professional's key once it is saved.
 async retryForProfessionalIdentity(identityId:string){
  const rows=(await this.db.query<{tenantId:string;invoiceId:string}>(
   `SELECT DISTINCT po.tenant_id AS "tenantId",po.invoice_id AS "invoiceId" FROM professional_payouts po JOIN professional_profiles p ON p.id=po.professional_id
    WHERE p.identity_id=$1 AND po.status IN('awaiting_key','pending')`,[identityId])).rows;
  for(const r of rows)await this.processPayouts(r.tenantId,r.invoiceId).catch(()=>undefined);
 }
}

@Controller('company')
export class CompanyInvoicesController{
 constructor(private readonly db:DatabaseService,private readonly auth:AuthService,private readonly pix:PlatformPixService){}

 private async company(authorization?:string,tenantId?:string){
  const identity=await this.auth.identityFromAuthorization(authorization);
  if(!tenantId)throw new BadRequestException('tenant_required');
  const membership=await this.auth.requireMembership(identity.id,tenantId);
  if(!PAYMENT_ROLES.includes(membership.role))throw new ForbiddenException('payment_role_required');
  return {identity,tenantId};
 }

 private readProfile(tenantId:string){
  return this.db.tenant(tenantId,async c=>(await c.query(`SELECT legal_name AS "legalName",document,email,revision::float8 AS revision,updated_at AS "updatedAt" FROM company_billing_profiles WHERE tenant_id=$1`,[tenantId])).rows[0]??null);
 }

 @Get('billing-profile')
 async getProfile(@Headers('authorization') authorization?:string,@Headers('x-tenant-id') tenant?:string){
  const {tenantId}=await this.company(authorization,tenant);
  const row=await this.readProfile(tenantId);
  return row?{configured:true,...row}:{configured:false,legalName:null,document:null,email:null,revision:0,updatedAt:null};
 }

 @Put('billing-profile')
 async putProfile(@Body() body:unknown,@Headers('authorization') authorization?:string,@Headers('x-tenant-id') tenant?:string){
  const {tenantId}=await this.company(authorization,tenant);
  const input=billingProfileInput(body);if(!input)throw new BadRequestException('billing_profile_invalid');
  const row=await this.db.tenant(tenantId,async c=>{
   if(input.expectedRevision===0)return (await c.query(`INSERT INTO company_billing_profiles(tenant_id,legal_name,document,email,revision) VALUES($1,$2,$3,$4,1)
    ON CONFLICT(tenant_id) DO NOTHING RETURNING legal_name AS "legalName",document,email,revision::float8 AS revision,updated_at AS "updatedAt"`,[tenantId,input.legalName,input.document,input.email])).rows[0];
   // A new document needs a new provider customer.
   return (await c.query(`UPDATE company_billing_profiles SET legal_name=$2,email=$4,
     provider_customer_id=CASE WHEN document=$3 THEN provider_customer_id ELSE NULL END,document=$3,revision=revision+1,updated_at=now()
    WHERE tenant_id=$1 AND revision=$5 AND revision<9007199254740991 RETURNING legal_name AS "legalName",document,email,revision::float8 AS revision,updated_at AS "updatedAt"`,
    [tenantId,input.legalName,input.document,input.email,input.expectedRevision])).rows[0];
  });
  if(!row)throw new ConflictException('billing_profile_revision_conflict');
  return {configured:true,...row};
 }

 private async overview(tenantId:string){
  return this.db.tenant(tenantId,async c=>{
   const current=(await c.query(`SELECT ${invoiceProjection} FROM company_invoices i WHERE i.tenant_id=$1 AND i.status='awaiting_payment'`,[tenantId])).rows[0]??null;
   const history=(await c.query(`SELECT ${invoiceProjection} FROM company_invoices i WHERE i.tenant_id=$1 AND i.status='paid' ORDER BY i.number DESC LIMIT 50`,[tenantId])).rows;
   const pending=(await c.query(pendingSql,[tenantId])).rows as {amountCents:number}[];
   return {platformPixAvailable:this.pix.asaas.configured,current,pending:{count:pending.length,amountCents:pending.reduce((s,x)=>s+x.amountCents,0),items:pending},history};
  });
 }

 @Get('invoices')
 async list(@Headers('authorization') authorization?:string,@Headers('x-tenant-id') tenant?:string){
  const {tenantId}=await this.company(authorization,tenant);
  return this.overview(tenantId);
 }

 // "PAGAR AGORA" with Pix through the platform: returns the open invoice or creates one
 // with every payable assignment not yet invoiced nor paid by direct Pix.
 @Post('invoices')
 async create(@Headers('authorization') authorization?:string,@Headers('x-tenant-id') tenant?:string){
  const {identity,tenantId}=await this.company(authorization,tenant);
  if(!this.pix.asaas.configured)throw new ServiceUnavailableException('platform_pix_unavailable');
  const profile=await this.db.tenant(tenantId,async c=>(await c.query<{legalName:string;document:string;email:string|null;customer:string|null}>(
   `SELECT legal_name AS "legalName",document,email,provider_customer_id AS customer FROM company_billing_profiles WHERE tenant_id=$1`,[tenantId])).rows[0]);
  if(!profile)throw new ConflictException('billing_profile_required');
  const draft=await this.db.tenant(tenantId,async c=>{
   await c.query("SELECT pg_advisory_xact_lock(hashtext('company_invoice:'||$1))",[tenantId]);
   const open=(await c.query<{id:string;pixPayload:string|null}>(`SELECT i.id,i.pix_payload AS "pixPayload" FROM company_invoices i WHERE i.tenant_id=$1 AND i.status='awaiting_payment' FOR UPDATE`,[tenantId])).rows[0];
   if(open)return {id:open.id,existing:!!open.pixPayload,amountCents:0,number:0};
   const items=(await c.query<{assignmentId:string;amountCents:number}>(pendingSql,[tenantId])).rows;
   if(items.length===0)throw new ConflictException('nothing_to_invoice');
   const amountCents=items.reduce((s,x)=>s+x.amountCents,0);
   const number=(await c.query<{n:number}>('SELECT COALESCE(max(number),0)::int+1 AS n FROM company_invoices WHERE tenant_id=$1',[tenantId])).rows[0]?.n??1;
   const id=(await c.query<{id:string}>(`INSERT INTO company_invoices(tenant_id,number,status,amount_cents,provider,created_by_identity_id) VALUES($1,$2,'awaiting_payment',$3,'asaas',$4) RETURNING id`,[tenantId,number,amountCents,identity.id])).rows[0]!.id;
   for(const item of items)await c.query('INSERT INTO company_invoice_items(invoice_id,tenant_id,assignment_id,amount_cents) VALUES($1,$2,$3,$4)',[id,tenantId,item.assignmentId,item.amountCents])
    .catch((error:{code?:string})=>{if(error?.code==='P0001'||error?.code==='23505')throw new ConflictException('invoice_items_changed_retry');throw error;});
   return {id,existing:false,amountCents,number};
  });
  if(!draft.existing){
   const invoice=draft.amountCents?draft:(await this.db.tenant(tenantId,async c=>(await c.query<{id:string;amountCents:number;number:number}>(`SELECT id,amount_cents AS "amountCents",number FROM company_invoices WHERE id=$1`,[draft.id])).rows[0]));
   if(!invoice)throw new Error('invoice_missing');
   try{
    let customer=profile.customer;
    if(!customer){
     customer=await this.pix.asaas.createCustomer({name:profile.legalName,cpfCnpj:profile.document,email:profile.email,externalReference:tenantId});
     await this.db.tenant(tenantId,c=>c.query('UPDATE company_billing_profiles SET provider_customer_id=$2 WHERE tenant_id=$1 AND provider_customer_id IS NULL',[tenantId,customer]));
    }
    const paymentId=await this.pix.asaas.createPixPayment({customer,amountCents:invoice.amountCents,dueDate:invoiceDueDate(),description:'MLIVRETRABALHO fatura #'+invoice.number,externalReference:tenantId+':'+invoice.id});
    const qr=await this.pix.asaas.pixQrCode(paymentId);
    await this.db.tenant(tenantId,c=>c.query(`UPDATE company_invoices SET provider_payment_id=$3,pix_payload=$4,pix_qr_png_base64=$5,pix_expires_at=$6 WHERE id=$1 AND tenant_id=$2 AND status='awaiting_payment'`,
     [invoice.id,tenantId,paymentId,qr.payload,qr.encodedImage,qr.expirationDate&&Number.isFinite(Date.parse(qr.expirationDate))?new Date(qr.expirationDate):null]));
   }catch(error){
    // The provider did not issue the charge: cancel and release the items so they can be paid again.
    await this.db.tenant(tenantId,async c=>{
     await c.query(`UPDATE company_invoices SET status='canceled',canceled_at=now() WHERE id=$1 AND tenant_id=$2 AND status='awaiting_payment' AND provider_payment_id IS NULL`,[invoice.id,tenantId]);
     await c.query('UPDATE company_invoice_items SET released_at=now() WHERE invoice_id=$1 AND tenant_id=$2 AND released_at IS NULL',[invoice.id,tenantId]);
    });
    if(error instanceof AsaasError)throw new HttpException('payment_provider_unavailable',502);
    throw error;
   }
  }
  return this.overview(tenantId);
 }
}

@Controller('webhooks')
export class AsaasWebhookController{
 constructor(private readonly db:DatabaseService,private readonly pix:PlatformPixService){}

 @Post('asaas')
 @HttpCode(200)
 async asaas(@Body() body:unknown,@Headers('asaas-access-token') token?:string){
  if(!asaasWebhookTokenValid(token))throw new ForbiddenException('webhook_unauthorized');
  if(!body||typeof body!=='object')throw new BadRequestException('webhook_payload_invalid');
  const b=body as {event?:unknown;payment?:{id?:unknown;value?:unknown};transfer?:{id?:unknown;value?:unknown;failReason?:unknown}};
  const event=typeof b.event==='string'?b.event:'';
  if(event==='PAYMENT_RECEIVED'||event==='PAYMENT_CONFIRMED'){
   const paymentId=typeof b.payment?.id==='string'?b.payment.id:'';
   const invoice=(await this.db.query<{id:string;tenantId:string;amountCents:number}>(`SELECT id,tenant_id AS "tenantId",amount_cents AS "amountCents" FROM company_invoices WHERE provider_payment_id=$1`,[paymentId])).rows[0];
   if(!invoice)return {received:true,handled:false};
   if(reaisToCents(b.payment?.value)!==invoice.amountCents)throw new BadRequestException('webhook_amount_mismatch');
   await this.db.tenant(invoice.tenantId,async c=>{
    const updated=await c.query(`UPDATE company_invoices SET status='paid',paid_at=now() WHERE id=$1 AND tenant_id=$2 AND status='awaiting_payment' RETURNING 1`,[invoice.id,invoice.tenantId]);
    const items=(await c.query<{assignmentId:string;amountCents:number}>(`SELECT assignment_id AS "assignmentId",amount_cents AS "amountCents" FROM company_invoice_items WHERE invoice_id=$1 AND tenant_id=$2 AND released_at IS NULL`,[invoice.id,invoice.tenantId])).rows;
    if(updated.rowCount||items.length)for(const item of items)await this.pix.event(c,invoice.tenantId,item.assignmentId,'captured',item.amountCents,paymentId,null,'asaas:payment:'+paymentId+':'+item.assignmentId+':captured');
   });
   await this.pix.processPayouts(invoice.tenantId,invoice.id);
   return {received:true,handled:true};
  }
  if(event==='TRANSFER_DONE'||event==='TRANSFER_FAILED'||event==='TRANSFER_CANCELLED'){
   const transferId=typeof b.transfer?.id==='string'?b.transfer.id:'';
   const payout=(await this.db.query<{assignmentId:string;tenantId:string;amountCents:number;professionalId:string}>(
    `SELECT assignment_id AS "assignmentId",tenant_id AS "tenantId",amount_cents AS "amountCents",professional_id AS "professionalId" FROM professional_payouts WHERE provider_transfer_id=$1`,[transferId])).rows[0];
   if(!payout)return {received:true,handled:false};
   const done=event==='TRANSFER_DONE';
   await this.db.tenant(payout.tenantId,async c=>{
    await c.query(done?`UPDATE professional_payouts SET status='paid',paid_at=now(),updated_at=now() WHERE assignment_id=$1 AND tenant_id=$2 AND status='sent'`
     :`UPDATE professional_payouts SET status='failed',failure_reason=$3,updated_at=now() WHERE assignment_id=$1 AND tenant_id=$2 AND status='sent'`,
     done?[payout.assignmentId,payout.tenantId]:[payout.assignmentId,payout.tenantId,String(b.transfer?.failReason??event).slice(0,200)]);
    if(done)await c.query(`UPDATE earnings_ledger SET status='paid',paid_at=now(),payout_reference=$3 WHERE assignment_id=$1 AND tenant_id=$2 AND status='payable'`,[payout.assignmentId,payout.tenantId,transferId]);
    await this.pix.event(c,payout.tenantId,payout.assignmentId,done?'payout_paid':'payout_failed',payout.amountCents,transferId,payout.professionalId,'asaas:transfer:'+transferId+':'+(done?'paid':'failed'));
   });
   return {received:true,handled:true};
  }
  return {received:true,handled:false};
 }
}
