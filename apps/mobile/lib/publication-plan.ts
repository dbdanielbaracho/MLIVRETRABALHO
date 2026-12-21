// "Quantidade" and "Repete este trabalho" (Figura 1, empresa › 2. Criar trabalho).
// One job is one position (vaga), so N professionals publish N jobs. Repeating publishes the same
// shift every week for REPEAT_WEEKS weeks (this week included).
export const QUANTITY_MIN=1,QUANTITY_MAX=20,REPEAT_WEEKS=4;
export type Shift={startsAt:string;endsAt:string};
export function plannedShifts(shift:Shift,quantity:number,repeat:boolean):Shift[]{
 const q=Math.min(QUANTITY_MAX,Math.max(QUANTITY_MIN,Math.trunc(quantity)||QUANTITY_MIN)),weeks=repeat?REPEAT_WEEKS:1,out:Shift[]=[];
 for(let w=0;w<weeks;w++){
  const a=new Date(shift.startsAt),b=new Date(shift.endsAt);a.setDate(a.getDate()+7*w);b.setDate(b.getDate()+7*w);
  for(let i=0;i<q;i++)out.push({startsAt:a.toISOString(),endsAt:b.toISOString()});
 }
 return out;
}
export type PlanResult={status:'created'|'rejected'|'unknown'|'partial';published:number;total:number};
/** Publishes one by one and stops at the first answer that is not a confirmed creation. */
export async function publishPlan(publish:(shift:Shift)=>Promise<{status:'created'|'rejected'|'unknown'}>,shifts:Shift[]):Promise<PlanResult>{
 let published=0;
 for(const shift of shifts){
  const r=await publish(shift);
  if(r.status==='created'){published++;continue;}
  if(r.status==='unknown')return {status:'unknown',published,total:shifts.length};
  return {status:published?'partial':'rejected',published,total:shifts.length};
 }
 return {status:'created',published,total:shifts.length};
}
export function quantityLabel(n:number){return n===1?'1 profissional':n+' profissionais';}
