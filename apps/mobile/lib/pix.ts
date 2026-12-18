// Pix direct settlement (phase 1): professional payout key, company-issued
// "copia e cola" and the two-sided paid/received confirmation.
export type PixKeyType='cpf'|'cnpj'|'email'|'phone'|'random';
export const PIX_KEY_TYPES:{value:PixKeyType;label:string;hint:string}[]=[
 {value:'cpf',label:'CPF',hint:'Somente os 11 números do CPF'},
 {value:'cnpj',label:'CNPJ',hint:'Os 14 números do CNPJ'},
 {value:'email',label:'E-mail',hint:'nome@exemplo.com'},
 {value:'phone',label:'Celular',hint:'(11) 98765-4321'},
 {value:'random',label:'Chave aleatória',hint:'Código gerado pelo seu banco'},
];
export type PixKey={configured:boolean;keyType:PixKeyType|null;pixKey:string|null;holderName:string|null;revision:number;updatedAt:string|null};
export type PixKeyWrite={keyType:PixKeyType;pixKey:string;holderName:string;expectedRevision:number};
export type PixSettlement={assignmentId:string;amountCents:number;keyType:PixKeyType|null;pixKey:string|null;holderName:string|null;txid:string;brcode:string|null;createdAt:string;companyPaidAt:string|null;professionalConfirmedAt:string|null;status:'issued'|'company_paid'|'confirmed'};
type Response={ok:boolean;status:number;json():Promise<unknown>};

const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const isKeyType=(x:unknown):x is PixKeyType=>typeof x==='string'&&PIX_KEY_TYPES.some(t=>t.value===x);
const timestamp=(x:unknown)=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const nullableTimestamp=(x:unknown)=>x===null||timestamp(x);

export function pixKeyDraft(keyType:string,pixKey:string,holderName:string,revision:number):PixKeyWrite|null{
 if(!isKeyType(keyType)||!Number.isSafeInteger(revision)||revision<0)return null;
 const key=pixKey.trim(),name=holderName.normalize('NFC').trim().replace(/\s+/gu,' ');
 if(!key||key.length>100||!name||Array.from(name).length>100||/[\p{Cc}\p{Cf}]/u.test(holderName))return null;
 const digits=key.replace(/\D/g,'');
 if(keyType==='cpf'&&digits.length!==11)return null;
 if(keyType==='cnpj'&&digits.length!==14)return null;
 if(keyType==='email'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key))return null;
 if(keyType==='phone'&&![10,11,12,13].includes(digits.length))return null;
 if(keyType==='random'&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))return null;
 return {keyType,pixKey:key,holderName:name,expectedRevision:revision};
}

export function readPixKey(value:unknown):PixKey|null{
 if(!record(value)||typeof value.configured!=='boolean'||!Number.isSafeInteger(value.revision))return null;
 if(!value.configured)return value.keyType===null&&value.pixKey===null&&value.holderName===null&&value.revision===0&&value.updatedAt===null?value as PixKey:null;
 if(!isKeyType(value.keyType)||typeof value.pixKey!=='string'||!value.pixKey||typeof value.holderName!=='string'||!value.holderName||(value.revision as number)<1||!timestamp(value.updatedAt))return null;
 return value as PixKey;
}

export type PixKeyResult={status:'saved';data:PixKey}|{status:'conflict'|'rejected'|'session'|'profile'|'unknown'};
export async function writePixKey(request:()=>Promise<Response>,input:PixKeyWrite,isCurrent:()=>boolean):Promise<PixKeyResult>{
 try{
  if(!isCurrent())return {status:'unknown'};
  const response=await request();if(!isCurrent())return {status:'unknown'};
  if(response.status===409)return {status:'conflict'};
  if(response.status===401)return {status:'session'};
  if(response.status===400){let body:unknown;try{body=await response.json();}catch{}return {status:record(body)&&body.message==='professional_profile_required'?'profile':'rejected'};}
  if(!response.ok||response.status!==200)return {status:'unknown'};
  const data=readPixKey(await response.json());
  if(!isCurrent()||!data||!data.configured||data.revision!==input.expectedRevision+1||data.keyType!==input.keyType)return {status:'unknown'};
  return {status:'saved',data};
 }catch{return {status:'unknown'};}
}

export function readPixSettlement(value:unknown):PixSettlement|null{
 if(!record(value))return null;
 const v=value;
 if(typeof v.assignmentId!=='string'||!Number.isSafeInteger(v.amountCents)||(v.amountCents as number)<=0||typeof v.txid!=='string'||!timestamp(v.createdAt))return null;
 if(!(v.keyType===null||isKeyType(v.keyType))||!(v.pixKey===null||typeof v.pixKey==='string')||!(v.holderName===null||typeof v.holderName==='string')||!(v.brcode===null||typeof v.brcode==='string'))return null;
 if(!nullableTimestamp(v.companyPaidAt)||!nullableTimestamp(v.professionalConfirmedAt))return null;
 const expected=v.professionalConfirmedAt?'confirmed':v.companyPaidAt?'company_paid':'issued';
 if(v.status!==expected)return null;
 return v as PixSettlement;
}

export type PixSettlementResult={status:'ready';data:PixSettlement}|{status:'not_found'|'key_missing'|'not_completed'|'amount_missing'|'not_paid'|'invoiced'|'forbidden'|'session'|'unknown'};
export async function pixSettlementRequest(request:()=>Promise<Response>,isCurrent:()=>boolean):Promise<PixSettlementResult>{
 try{
  if(!isCurrent())return {status:'unknown'};
  const response=await request();if(!isCurrent())return {status:'unknown'};
  let body:unknown;try{body=await response.json();}catch{return {status:'unknown'};}
  if(!isCurrent())return {status:'unknown'};
  if(response.ok&&(response.status===200||response.status===201)){const data=readPixSettlement(body);return data?{status:'ready',data}:{status:'unknown'};}
  const message=record(body)?body.message:undefined;
  if(response.status===401)return {status:'session'};
  if(response.status===403)return {status:'forbidden'};
  if(response.status===404)return {status:'not_found'};
  if(response.status===409){
   if(message==='professional_pix_key_missing')return {status:'key_missing'};
   if(message==='assignment_not_completed')return {status:'not_completed'};
   if(message==='assignment_amount_missing')return {status:'amount_missing'};
   if(message==='pix_not_declared_paid')return {status:'not_paid'};
   if(message==='assignment_in_platform_invoice')return {status:'invoiced'};
  }
  return {status:'unknown'};
 }catch{return {status:'unknown'};}
}

export function pixStatusLabel(status:unknown):string{
 const labels:Record<string,string>={not_issued:'Pix ainda não gerado pela empresa',issued:'Pix gerado — aguardando pagamento da empresa',company_paid:'A empresa informou que pagou — confirme quando o valor cair',confirmed:'Recebimento confirmado por você'};
 return typeof status==='string'&&Object.prototype.hasOwnProperty.call(labels,status)?labels[status]:'';
}

// Pix through the platform: transfer of the professional's share after the company pays the invoice.
export function payoutStatusLabel(status:unknown):string{
 const labels:Record<string,string>={awaiting_key:'Pago pela empresa — cadastre sua chave Pix para receber',pending:'Pago pela empresa — repasse em preparação',sent:'Repasse por Pix a caminho',paid:'Recebido por Pix da plataforma',failed:'Repasse não concluído — confira sua chave Pix'};
 return typeof status==='string'&&Object.prototype.hasOwnProperty.call(labels,status)?labels[status]:'';
}
