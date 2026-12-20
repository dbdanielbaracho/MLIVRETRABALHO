// "Esqueci minha senha" (app): same API and rules as the web console.
export type ResetResult='sent'|'invalid_email'|'unavailable'|'verified'|'done'|'invalid_code'|'expired'|'failed';
type Response={status:number;ok:boolean};

export function resetCodeValid(code:string){return /^\d{6}$/.test(code.trim());}
export function newPasswordProblem(password:string,confirm:string):string|null{
  if(password.length<8)return 'A nova senha precisa ter pelo menos 8 caracteres.';
  if(password.length>128)return 'A nova senha pode ter no máximo 128 caracteres.';
  if(password!==confirm)return 'As senhas não conferem.';
  return null;
}
export async function requestResetCode(send:()=>Promise<Response>):Promise<ResetResult>{
  try{const r=await send();return r.status===202?'sent':r.status===400?'invalid_email':r.status===503?'unavailable':'failed';}catch{return 'failed';}
}
// Step 2: the API checks the code before the new-password fields are shown.
export async function verifyResetCode(send:()=>Promise<Response>):Promise<ResetResult>{
  try{const r=await send();return r.ok?'verified':r.status===400?'invalid_code':'failed';}catch{return 'failed';}
}
export async function confirmResetCode(send:()=>Promise<Response>):Promise<ResetResult>{
  try{const r=await send();return r.ok?'done':r.status===400?'expired':'failed';}catch{return 'failed';}
}
export const resetMessages:Record<ResetResult,string>={
  sent:'Se houver uma conta com este e-mail, enviamos um código de 6 dígitos. Confira também a caixa de spam.',
  invalid_email:'Confira o e-mail digitado.',
  unavailable:'A recuperação de senha está indisponível no momento. Tente mais tarde.',
  verified:'Código confirmado. Agora crie a nova senha.',
  done:'Senha alterada. Entre com a nova senha.',
  invalid_code:'Código inválido ou vencido. Confira o e-mail ou peça um novo código.',
  expired:'O código venceu ou já foi usado. Peça um novo código.',
  failed:'Não foi possível concluir agora. Tente novamente.',
};
