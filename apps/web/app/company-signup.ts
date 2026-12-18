// Company self-signup for the web console. The API (POST /v1/auth/signup with
// accountType "company") creates identity, workspace and owner membership in one
// statement; the console then signs in with the same credentials.
export const MAX_WORKSPACE_NAME_LENGTH=120;
export const MIN_PASSWORD_LENGTH=8;

export type CompanySignupBody={email:string;password:string;accountType:'company';workspaceName:string};

export function companySignupBody(input:{email:unknown;password:unknown;confirmPassword:unknown;workspaceName:unknown}):{ok:true;body:CompanySignupBody}|{ok:false;error:string}{
  const email=typeof input.email==='string'?input.email.trim():'';
  const password=typeof input.password==='string'?input.password:'';
  const workspaceName=typeof input.workspaceName==='string'?input.workspaceName.trim().replace(/\s+/gu,' '):'';
  if(!workspaceName)return {ok:false,error:'Informe o nome da empresa.'};
  if(Array.from(workspaceName).length>MAX_WORKSPACE_NAME_LENGTH)return {ok:false,error:`O nome da empresa pode ter até ${MAX_WORKSPACE_NAME_LENGTH} caracteres.`};
  if(!email||!email.includes('@'))return {ok:false,error:'Informe um e-mail válido.'};
  if(password.length<MIN_PASSWORD_LENGTH)return {ok:false,error:`A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`};
  if(password!==input.confirmPassword)return {ok:false,error:'As senhas não conferem.'};
  return {ok:true,body:{email,password,accountType:'company',workspaceName}};
}

export function companySignupError(status:number,message:unknown):string{
  if(status===429)return 'Muitas tentativas. Tente novamente mais tarde.';
  if(message==='email_in_use')return 'Este e-mail já tem conta. Use "Entrar".';
  if(message==='invalid_signup')return 'Confira o e-mail e a senha (mínimo de 8 caracteres).';
  if(message==='workspace_name_required')return 'Informe o nome da empresa.';
  if(message==='workspace_name_too_long')return `O nome da empresa pode ter até ${MAX_WORKSPACE_NAME_LENGTH} caracteres.`;
  return `Não foi possível criar a conta (HTTP ${status}). Tente novamente.`;
}
