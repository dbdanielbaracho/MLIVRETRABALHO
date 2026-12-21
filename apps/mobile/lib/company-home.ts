// Company › Início rules (app), same as apps/web/app/inicio.ts.
export type PlannerRow={id:string;title:string;jobStatus:string;workCity?:string|null;startsAt?:string|null;endsAt?:string|null;confirmedCount:number;activeCount:number};
const dayKey=(d:Date)=>d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate();
export function dayLabel(iso:string,now=Date.now()){
  const d=new Date(iso),today=new Date(now),tomorrow=new Date(now+86400000);
  const date=d.toLocaleDateString('pt-BR',{day:'numeric',month:'short'}).replace('.','');
  if(dayKey(d)===dayKey(today))return 'Hoje, '+date;
  if(dayKey(d)===dayKey(tomorrow))return 'Amanhã, '+date;
  const weekday=d.toLocaleDateString('pt-BR',{weekday:'short'}).replace('.','');
  return weekday.charAt(0).toUpperCase()+weekday.slice(1)+', '+date;
}
const hour=(iso:string)=>{const d=new Date(iso);return d.getHours()+'h'+(d.getMinutes()?String(d.getMinutes()).padStart(2,'0'):'');};
export function timeRange(start?:string|null,end?:string|null){return start?(hour(start)+(end?' - '+hour(end):'')):'';}

// Upcoming work and open positions derived only from real planner rows: a job is one
// position, so a job without a confirmed or active professional is one missing professional.
export function homeSummary(planner:PlannerRow[],now=Date.now()){
  const upcoming=planner.filter(r=>r.startsAt&&Date.parse(r.startsAt)>=now&&r.jobStatus!=='cancelled').sort((a,b)=>Date.parse(a.startsAt!)-Date.parse(b.startsAt!));
  const first=upcoming[0];
  const sameDay=first?upcoming.filter(r=>dayKey(new Date(r.startsAt!))===dayKey(new Date(first.startsAt!))):[];
  const missing=upcoming.filter(r=>r.jobStatus==='open'&&r.confirmedCount+r.activeCount===0);
  return {next:first?{startsAt:first.startsAt!,confirmed:sameDay.reduce((s,r)=>s+r.confirmedCount+r.activeCount,0),jobs:sameDay.length}:null,missing};
}


const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function readPlannerRows(value:unknown):PlannerRow[]|null{
  if(!Array.isArray(value))return null;
  for(const r of value){
    if(!r||typeof r!=='object')return null;const x=r as Record<string,unknown>;
    if(typeof x.id!=='string'||!UUID.test(x.id)||typeof x.title!=='string'||typeof x.jobStatus!=='string')return null;
    if(!(x.startsAt==null||typeof x.startsAt==='string'))return null;
    if(!Number.isSafeInteger(x.confirmedCount)||!Number.isSafeInteger(x.activeCount))return null;
  }
  return value as PlannerRow[];
}
export function readCompanyName(value:unknown,tenantId:string):string|null{
  if(!Array.isArray(value))return null;
  const row=value.find(r=>r&&typeof r==='object'&&(r as {tenantId?:unknown}).tenantId===tenantId) as {displayName?:unknown}|undefined;
  return typeof row?.displayName==='string'&&row.displayName.trim()?row.displayName.trim():null;
}
