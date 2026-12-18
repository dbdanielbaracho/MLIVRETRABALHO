// Web console side of the Pix direct settlement (phase 1).
export type PixSettlement={assignmentId:string;amountCents:number;keyType:string|null;pixKey:string|null;holderName:string|null;txid:string;brcode:string|null;createdAt:string;companyPaidAt:string|null;professionalConfirmedAt:string|null;status:'issued'|'company_paid'|'confirmed'};

const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const timestamp=(x:unknown)=>typeof x==='string'&&Number.isFinite(Date.parse(x));

export function readPixSettlement(value:unknown):PixSettlement|null{
  if(!record(value))return null;
  if(typeof value.assignmentId!=='string'||!Number.isSafeInteger(value.amountCents)||(value.amountCents as number)<=0||typeof value.txid!=='string'||!timestamp(value.createdAt))return null;
  for(const k of ['keyType','pixKey','holderName','brcode'])if(!(value[k]===null||typeof value[k]==='string'))return null;
  for(const k of ['companyPaidAt','professionalConfirmedAt'])if(!(value[k]===null||timestamp(value[k])))return null;
  const expected=value.professionalConfirmedAt?'confirmed':value.companyPaidAt?'company_paid':'issued';
  return value.status===expected?value as PixSettlement:null;
}

export function pixErrorMessage(status:number,message:unknown):string{
  if(status===401)return 'Sua sessão expirou. Entre novamente.';
  if(status===403)return 'Somente proprietário ou administrador pode gerar e marcar pagamentos.';
  if(message==='professional_pix_key_missing')return 'O profissional ainda não cadastrou a chave Pix no aplicativo (Perfil › Chave Pix).';
  if(message==='assignment_not_completed')return 'O Pix só pode ser gerado depois que o trabalho for concluído.';
  if(message==='assignment_amount_missing')return 'Este trabalho não tem valor a pagar registrado.';
  if(message==='assignment_in_platform_invoice')return 'Este trabalho já está na fatura do Pix pela plataforma. Pague a fatura em Pagamentos.';
  if(status===404)return 'Trabalho não encontrado nesta empresa.';
  return `Não foi possível concluir a operação (HTTP ${status}). Atualize antes de tentar de novo.`;
}

export const pixStatusText:Record<PixSettlement['status'],string>={
  issued:'Aguardando pagamento',
  company_paid:'Pagamento informado — aguardando confirmação do profissional',
  confirmed:'Recebimento confirmado pelo profissional',
};

export const formatCents=(cents:number)=>'R$ '+(cents/100).toFixed(2).replace('.',',');
