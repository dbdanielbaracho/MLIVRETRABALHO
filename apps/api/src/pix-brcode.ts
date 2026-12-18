// Pix static BR Code ("copia e cola") per the Banco Central do Brasil EMV QRCPS
// specification, and Pix key validation. Pure functions, no I/O.
export type PixKeyType='cpf'|'cnpj'|'email'|'phone'|'random';
export const PIX_KEY_TYPES:readonly PixKeyType[]=['cpf','cnpj','email','phone','random'];

const digits=(value:string)=>value.replace(/\D/g,'');

function validCpf(cpf:string):boolean{
  if(!/^\d{11}$/.test(cpf)||/^(\d)\1{10}$/.test(cpf))return false;
  const check=(length:number)=>{let sum=0;for(let i=0;i<length;i++)sum+=Number(cpf[i])*(length+1-i);const rest=(sum*10)%11;return rest===10?0:rest;};
  return check(9)===Number(cpf[9])&&check(10)===Number(cpf[10]);
}

function validCnpj(cnpj:string):boolean{
  if(!/^\d{14}$/.test(cnpj)||/^(\d)\1{13}$/.test(cnpj))return false;
  const check=(length:number)=>{const weights=length===12?[5,4,3,2,9,8,7,6,5,4,3,2]:[6,5,4,3,2,9,8,7,6,5,4,3,2];let sum=0;for(let i=0;i<length;i++)sum+=Number(cnpj[i])*(weights[i]??0);const rest=sum%11;return rest<2?0:11-rest;};
  return check(12)===Number(cnpj[12])&&check(13)===Number(cnpj[13]);
}

// Returns the canonical key as registered in the DICT, or null when invalid.
export function normalizePixKey(type:unknown,key:unknown):string|null{
  if(typeof key!=='string')return null;
  const raw=key.trim();
  if(!raw||raw.length>100)return null;
  switch(type){
    case 'cpf':{const value=digits(raw);return validCpf(value)?value:null;}
    case 'cnpj':{const value=digits(raw);return validCnpj(value)?value:null;}
    case 'email':{const value=raw.toLowerCase();return value.length<=77&&/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(value)?value:null;}
    case 'phone':{let value=digits(raw);if(value.length===10||value.length===11)value='55'+value;return /^55[1-9]{2}\d{8,9}$/.test(value)?'+'+value:null;}
    case 'random':{const value=raw.toLowerCase();return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)?value:null;}
    default:return null;
  }
}

// Uppercase ASCII without accents, as banks expect for merchant name and city.
export function emvText(value:string,max:number):string{
  const ascii=value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9 .\-]/g,' ').replace(/\s+/g,' ').trim().toUpperCase();
  return ascii.slice(0,max).trim();
}

export function crc16Ccitt(payload:string):string{
  let crc=0xffff;
  for(const byte of Buffer.from(payload,'utf8')){
    crc^=byte<<8;
    for(let bit=0;bit<8;bit++)crc=(crc&0x8000)?((crc<<1)^0x1021)&0xffff:(crc<<1)&0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4,'0');
}

const field=(id:string,value:string)=>{
  if(value.length>99)throw new Error('pix_brcode_field_too_long');
  return id+String(value.length).padStart(2,'0')+value;
};

export type PixBrCodeInput={key:string;holderName:string;city:string;amountCents:number;txid:string;description?:string};

export function buildPixBrCode(input:PixBrCodeInput):string{
  if(!Number.isSafeInteger(input.amountCents)||input.amountCents<=0)throw new Error('pix_amount_invalid');
  if(!/^[A-Za-z0-9]{1,25}$/.test(input.txid))throw new Error('pix_txid_invalid');
  const name=emvText(input.holderName,25)||'RECEBEDOR';
  const city=emvText(input.city,15)||'BRASIL';
  const base=field('00','br.gov.bcb.pix')+field('01',input.key);
  const description=input.description?emvText(input.description,72):'';
  const account=description&&(base.length+4+description.length)<=99?base+field('02',description):base;
  const amount=(input.amountCents/100).toFixed(2);
  const payload=field('00','01')
    +field('26',account)
    +field('52','0000')
    +field('53','986')
    +field('54',amount)
    +field('58','BR')
    +field('59',name)
    +field('60',city)
    +field('62',field('05',input.txid))
    +'6304';
  return payload+crc16Ccitt(payload);
}

// Settlement txid: 25 alphanumerics derived from the assignment id (UUID hex).
export function pixTxidForAssignment(assignmentId:string):string{
  const hex=assignmentId.replace(/-/g,'').toLowerCase();
  if(!/^[0-9a-f]{32}$/.test(hex))throw new Error('pix_txid_source_invalid');
  return 'MLT'+hex.slice(0,22);
}
