// "Avalie a empresa" on the Concluído screen: score 1–5 and an optional comment.
type Request=(path:string,body:{score:number;comment?:string})=>Promise<{ok:boolean;status?:number;json():Promise<unknown>}>;
export const RATING_LABEL=['','Experiência ruim','Experiência regular','Boa experiência','Muito boa experiência','Excelente experiência!'];
export const COMMENT_MAX=500;
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
export async function submitCompanyRating(request:Request,assignmentId:string,score:number,comment:string):Promise<'saved'|'rejected'|'unknown'>{
 const text=comment.trim().slice(0,COMMENT_MAX);
 if(!assignmentId.trim()||!Number.isInteger(score)||score<1||score>5)return 'rejected';
 try{
  const r=await request('/assignments/'+encodeURIComponent(assignmentId)+'/company-rating',text?{score,comment:text}:{score});
  if(!r.ok)return r.status!=null&&r.status>=400&&r.status<500?'rejected':'unknown';
  const d:unknown=await r.json();
  return record(d)&&typeof d.id==='string'&&!!d.id&&d.score===score&&(d.comment===(text||null))?'saved':'unknown';
 }catch{return 'unknown';}
}
/** "7h trabalhadas": real check-in→check-out when both exist, otherwise the scheduled shift. */
export function workedLabel(w:{checkedInAt?:string|null;checkedOutAt?:string|null;startsAt?:string|null;endsAt?:string|null}):string|null{
 const pick=(a?:string|null,b?:string|null)=>a&&b&&Date.parse(b)-Date.parse(a)>=60000?Date.parse(b)-Date.parse(a):null;
 const ms=pick(w.checkedInAt,w.checkedOutAt)??pick(w.startsAt,w.endsAt);if(ms==null)return null;
 const minutes=Math.round(ms/60000),h=Math.floor(minutes/60),m=minutes%60;if(!minutes)return null;
 return (h?h+'h':'')+(m?String(m).padStart(h?2:1,'0')+(h?'':'min'):'')+' trabalhadas';
}
