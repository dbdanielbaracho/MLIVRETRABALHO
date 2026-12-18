// Pix through the platform: company billing profile and invoices (Asaas charge
// issued in HSIT's name; the platform transfers each professional's share).
export type Invoice={id:string;number:number;status:'awaiting_payment'|'paid'|'canceled';amountCents:number;pixPayload:string|null;pixQrPngBase64:string|null;pixExpiresAt:string|null;createdAt:string;paidAt:string|null;itemCount:number};
export type PendingItem={assignmentId:string;amountCents:number;title:string;professionalName:string};
export type Invoices={platformPixAvailable:boolean;current:Invoice|null;pending:{count:number;amountCents:number;items:PendingItem[]};history:Invoice[]};
export type BillingProfile={configured:boolean;legalName:string|null;document:string|null;email:string|null;revision:number;updatedAt:string|null};
export type BillingProfileWrite={legalName:string;document:string;email:string|null;expectedRevision:number};
type Response={ok:boolean;status:number;json():Promise<unknown>};

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const timestamp=(x:unknown)=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const nullable=(x:unknown,ok:(v:unknown)=>boolean)=>x===null||ok(x);
const cents=(x:unknown,min=0)=>Number.isSafeInteger(x)&&(x as number)>=min;

export function readInvoice(v:unknown):Invoice|null{
 if(!record(v)||typeof v.id!=='string'||!UUID.test(v.id)||!cents(v.number,1)||!cents(v.amountCents,1)||!cents(v.itemCount))return null;
 if(!['awaiting_payment','paid','canceled'].includes(v.status as string)||!timestamp(v.createdAt))return null;
 if(!nullable(v.pixPayload,x=>typeof x==='string'&&!!x)||!nullable(v.pixQrPngBase64,x=>typeof x==='string')||!nullable(v.pixExpiresAt,timestamp)||!nullable(v.paidAt,timestamp))return null;
 if((v.status==='paid')!==(v.paidAt!==null))return null;
 return v as Invoice;
}

export function readInvoices(v:unknown):Invoices|null{
 if(!record(v)||typeof v.platformPixAvailable!=='boolean'||!record(v.pending)||!Array.isArray(v.history))return null;
 const current=v.current===null?null:readInvoice(v.current);if(v.current!==null&&(!current||current.status!=='awaiting_payment'))return null;
 const p=v.pending;if(!cents(p.count)||!cents(p.amountCents)||!Array.isArray(p.items)||p.items.length!==p.count)return null;
 for(const i of p.items)if(!record(i)||typeof i.assignmentId!=='string'||!UUID.test(i.assignmentId)||!cents(i.amountCents,1)||typeof i.title!=='string'||typeof i.professionalName!=='string')return null;
 if((p.items as PendingItem[]).reduce((s,i)=>s+i.amountCents,0)!==p.amountCents)return null;
 const history=v.history.map(readInvoice);if(history.some(h=>!h||h.status!=='paid'))return null;
 return {platformPixAvailable:v.platformPixAvailable,current,pending:{count:p.count as number,amountCents:p.amountCents as number,items:p.items as PendingItem[]},history:history as Invoice[]};
}

export type InvoicesResult={status:'ready';data:Invoices}|{status:'profile_required'|'nothing_to_invoice'|'unavailable'|'provider_failed'|'forbidden'|'session'|'unknown'};
export async function invoicesRequest(request:()=>Promise<Response>,isCurrent:()=>boolean):Promise<InvoicesResult>{
 try{
  if(!isCurrent())return {status:'unknown'};
  const response=await request();if(!isCurrent())return {status:'unknown'};
  let body:unknown;try{body=await response.json();}catch{return {status:'unknown'};}
  if(!isCurrent())return {status:'unknown'};
  if(response.ok&&(response.status===200||response.status===201)){const data=readInvoices(body);return data?{status:'ready',data}:{status:'unknown'};}
  const message=record(body)?body.message:undefined;
  if(response.status===401)return {status:'session'};
  if(response.status===403)return {status:'forbidden'};
  if(response.status===409&&message==='billing_profile_required')return {status:'profile_required'};
  if(response.status===409&&message==='nothing_to_invoice')return {status:'nothing_to_invoice'};
  if(response.status===503)return {status:'unavailable'};
  if(response.status===502)return {status:'provider_failed'};
  return {status:'unknown'};
 }catch{return {status:'unknown'};}
}

export const invoiceMessages:Record<Exclude<InvoicesResult['status'],'ready'>,string>={
 profile_required:'Antes do primeiro pagamento pela plataforma, cadastre os dados de cobrança da empresa (razão social e CNPJ).',
 nothing_to_invoice:'Não há trabalhos concluídos a pagar no momento.',
 unavailable:'O Pix pela plataforma ainda não está disponível. Use o Pix direto ao profissional.',
 provider_failed:'O banco não gerou a cobrança agora. Nada foi cobrado; tente novamente em instantes.',
 forbidden:'Somente proprietário ou administrador da empresa pode ver e pagar faturas.',
 session:'Sua sessão expirou. Entre novamente.',
 unknown:'Não foi possível carregar as faturas. Tente novamente.',
};

const onlyDigits=(x:string)=>x.replace(/\D/g,'');
function checkDigits(digits:string,weights:number[]){let sum=0;for(let i=0;i<weights.length;i++)sum+=Number(digits[i])*(weights[i] as number);const r=sum%11;return r<2?0:11-r;}
export function validDocument(value:string):string|null{
 const d=onlyDigits(value);if(/^(\d)\1+$/.test(d))return null;
 if(d.length===11){const w=[10,9,8,7,6,5,4,3,2];return checkDigits(d,w)===Number(d[9])&&checkDigits(d,[11,...w])===Number(d[10])?d:null;}
 if(d.length===14){const w=[5,4,3,2,9,8,7,6,5,4,3,2];return checkDigits(d,w)===Number(d[12])&&checkDigits(d,[6,...w])===Number(d[13])?d:null;}
 return null;
}
export function billingProfileDraft(legalName:string,document:string,email:string,revision:number):BillingProfileWrite|null{
 const name=legalName.normalize('NFC').trim().replace(/\s+/gu,' ');
 if(!name||Array.from(name).length>120||/[\p{Cc}\p{Cf}]/u.test(legalName)||!Number.isSafeInteger(revision)||revision<0)return null;
 const doc=validDocument(document);if(!doc)return null;
 const mail=email.trim();if(mail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail))return null;
 return {legalName:name,document:doc,email:mail||null,expectedRevision:revision};
}
export function readBillingProfile(v:unknown):BillingProfile|null{
 if(!record(v)||typeof v.configured!=='boolean'||!cents(v.revision))return null;
 if(!v.configured)return v.legalName===null&&v.document===null&&v.revision===0?v as BillingProfile:null;
 if(typeof v.legalName!=='string'||typeof v.document!=='string'||!/^(\d{11}|\d{14})$/.test(v.document)||!nullable(v.email,x=>typeof x==='string')||(v.revision as number)<1||!timestamp(v.updatedAt))return null;
 return v as BillingProfile;
}
export function formatDocument(d:string){
 return d.length===14?d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5'):d.length===11?d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,'$1.$2.$3-$4'):d;
}
export const money=(v:number)=>'R$ '+(v/100).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');
