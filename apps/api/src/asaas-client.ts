import {timingSafeEqual} from 'node:crypto';

// Minimal Asaas v3 client for Pix through the platform (invoices and payouts).
// Configuration: ASAAS_API_KEY (required to enable), ASAAS_BASE_URL (default the
// production API; sandbox is https://api-sandbox.asaas.com/v3).
export class AsaasError extends Error{
 constructor(readonly code:'asaas_not_configured'|'asaas_request_failed'|'asaas_response_invalid',readonly status?:number){super(code);}
}

export type AsaasPixKeyType='CPF'|'CNPJ'|'EMAIL'|'PHONE'|'EVP';

export function asaasPixKey(keyType:string,pixKey:string):{pixAddressKey:string;pixAddressKeyType:AsaasPixKeyType}|null{
 switch(keyType){
  case 'cpf':return /^\d{11}$/.test(pixKey)?{pixAddressKey:pixKey,pixAddressKeyType:'CPF'}:null;
  case 'cnpj':return /^\d{14}$/.test(pixKey)?{pixAddressKey:pixKey,pixAddressKeyType:'CNPJ'}:null;
  case 'email':return pixKey.includes('@')?{pixAddressKey:pixKey,pixAddressKeyType:'EMAIL'}:null;
  // Asaas expects the national number with area code (10 or 11 digits), without +55.
  case 'phone':{const m=/^\+55(\d{10,11})$/.exec(pixKey);return m&&m[1]?{pixAddressKey:m[1],pixAddressKeyType:'PHONE'}:null;}
  case 'random':return /^[0-9a-f-]{36}$/.test(pixKey)?{pixAddressKey:pixKey,pixAddressKeyType:'EVP'}:null;
  default:return null;
 }
}

export const centsToReais=(cents:number)=>Math.round(cents)/100;
export const reaisToCents=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?Math.round(value*100):NaN;

export class AsaasClient{
 private readonly baseUrl:string;
 constructor(private readonly apiKey=process.env.ASAAS_API_KEY,baseUrl=process.env.ASAAS_BASE_URL||'https://api.asaas.com/v3',private readonly fetcher:typeof fetch=fetch){this.baseUrl=baseUrl.replace(/\/+$/,'');}
 get configured(){return !!this.apiKey;}

 private async request<T>(method:'GET'|'POST',path:string,body?:unknown):Promise<T>{
  if(!this.apiKey)throw new AsaasError('asaas_not_configured');
  let response:Response;
  try{
   response=await this.fetcher(this.baseUrl+path,{method,headers:{access_token:this.apiKey,'content-type':'application/json','user-agent':'MLIVRETRABALHO/1.0'} as Record<string,string>,body:body===undefined?null:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  }catch{throw new AsaasError('asaas_request_failed');}
  if(!response.ok)throw new AsaasError('asaas_request_failed',response.status);
  try{return await response.json() as T;}catch{throw new AsaasError('asaas_response_invalid',response.status);}
 }

 async createCustomer(input:{name:string;cpfCnpj:string;email?:string|null;externalReference:string}):Promise<string>{
  const r=await this.request<{id?:unknown}>('POST','/customers',{name:input.name,cpfCnpj:input.cpfCnpj,...(input.email?{email:input.email}:{}),externalReference:input.externalReference,notificationDisabled:true});
  if(typeof r.id!=='string'||!r.id)throw new AsaasError('asaas_response_invalid');
  return r.id;
 }

 async createPixPayment(input:{customer:string;amountCents:number;dueDate:string;description:string;externalReference:string}):Promise<string>{
  const r=await this.request<{id?:unknown}>('POST','/payments',{customer:input.customer,billingType:'PIX',value:centsToReais(input.amountCents),dueDate:input.dueDate,description:input.description,externalReference:input.externalReference});
  if(typeof r.id!=='string'||!r.id)throw new AsaasError('asaas_response_invalid');
  return r.id;
 }

 async pixQrCode(paymentId:string):Promise<{payload:string;encodedImage:string|null;expirationDate:string|null}>{
  const r=await this.request<{payload?:unknown;encodedImage?:unknown;expirationDate?:unknown}>('GET','/payments/'+encodeURIComponent(paymentId)+'/pixQrCode');
  if(typeof r.payload!=='string'||!r.payload)throw new AsaasError('asaas_response_invalid');
  return {payload:r.payload,encodedImage:typeof r.encodedImage==='string'?r.encodedImage:null,expirationDate:typeof r.expirationDate==='string'?r.expirationDate:null};
 }

 async transferPix(input:{amountCents:number;key:{pixAddressKey:string;pixAddressKeyType:AsaasPixKeyType};description:string;externalReference:string}):Promise<string>{
  const r=await this.request<{id?:unknown}>('POST','/transfers',{value:centsToReais(input.amountCents),...input.key,description:input.description,externalReference:input.externalReference});
  if(typeof r.id!=='string'||!r.id)throw new AsaasError('asaas_response_invalid');
  return r.id;
 }
}

// Asaas sends the configured webhook token in the asaas-access-token header.
export function asaasWebhookTokenValid(received:string|undefined,expected=process.env.ASAAS_WEBHOOK_TOKEN):boolean{
 if(!expected||typeof received!=='string')return false;
 const a=Buffer.from(received),b=Buffer.from(expected);
 return a.length===b.length&&timingSafeEqual(a,b);
}
