// Transactional e-mail through Resend (https://resend.com/docs/api-reference/emails/send-email).
// Configured by RESEND_API_KEY and MAIL_FROM; RESEND_BASE_URL only points CI at a loopback fake.
export class MailerError extends Error{constructor(readonly code:string,readonly status?:number){super(code);}}

export type Mail={to:string;subject:string;text:string;html:string;idempotencyKey:string};

export class Mailer{
 private readonly baseUrl:string;
 constructor(private readonly apiKey=process.env.RESEND_API_KEY,private readonly from=process.env.MAIL_FROM,baseUrl=process.env.RESEND_BASE_URL||'https://api.resend.com',private readonly fetcher:typeof fetch=fetch){this.baseUrl=baseUrl.replace(/\/+$/,'');}
 get configured(){return !!this.apiKey&&!!this.from;}
 async send(mail:Mail):Promise<string>{
  if(!this.configured)throw new MailerError('mail_not_configured');
  let response:Response;
  try{
   response=await this.fetcher(this.baseUrl+'/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{authorization:'Bearer '+this.apiKey,'content-type':'application/json','idempotency-key':mail.idempotencyKey},
    body:JSON.stringify({from:this.from,to:[mail.to],subject:mail.subject,text:mail.text,html:mail.html})});
  }catch{throw new MailerError('mail_request_failed');}
  let body:unknown=null;try{body=await response.json();}catch{body=null;}
  if(!response.ok)throw new MailerError('mail_request_failed',response.status);
  const id=body&&typeof body==='object'?(body as {id?:unknown}).id:undefined;
  if(typeof id!=='string'||!id)throw new MailerError('mail_response_invalid');
  return id;
 }
}

const escapeHtml=(v:string)=>v.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] as string));
export function passwordResetMail(to:string,code:string,minutes:number):Omit<Mail,'idempotencyKey'>{
 const subject=`${code} é o seu código para criar uma nova senha`;
 const text=`Olá!\n\nUse o código ${code} para criar uma nova senha no MLIVRETRABALHO. Ele vale por ${minutes} minutos e só pode ser usado uma vez.\n\nSe você não pediu uma nova senha, ignore este e-mail: sua senha atual continua valendo.\n\nMLIVRETRABALHO · HSIT – Hub Solution Information Technology Ltda.`;
 const html=`<div style="font-family:Arial,sans-serif;color:#111A35;max-width:480px;margin:0 auto;padding:24px">
<p style="font-size:20px;font-weight:800;margin:0 0 16px">MLIVRE<span style="color:#651FFF">TRABALHO</span></p>
<p>Olá!</p><p>Use o código abaixo para criar uma nova senha. Ele vale por ${minutes} minutos e só pode ser usado uma vez.</p>
<p style="font-size:32px;font-weight:800;letter-spacing:6px;background:#F0EBFF;color:#651FFF;text-align:center;padding:16px;border-radius:12px">${escapeHtml(code)}</p>
<p style="color:#5B6475;font-size:13px">Se você não pediu uma nova senha, ignore este e-mail: sua senha atual continua valendo.</p>
<p style="color:#788399;font-size:12px">MLIVRETRABALHO · HSIT – Hub Solution Information Technology Ltda.</p></div>`;
 return {to,subject,text,html};
}
