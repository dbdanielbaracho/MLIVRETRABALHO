// Text formats used by the screens of the master document (Figura 1):
// "Quinta, 22 de Mai", "Amanhã • 18h", "Sáb, 24 Mai • 12h - 17h", "R$ 280", "R$ 1.240,00".
const WEEKDAY=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
const WEEKDAY_SHORT=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const MONTH=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
const dayKey=(d:Date)=>d.getFullYear()*10000+d.getMonth()*100+d.getDate();

export function todayTitle(now:Date):string{return `${WEEKDAY[now.getDay()]}, ${now.getDate()} de ${MONTH[now.getMonth()]}`;}

export function hourLabel(iso:string):string{const d=new Date(iso);return d.getHours()+'h'+(d.getMinutes()?String(d.getMinutes()).padStart(2,'0'):'');}

/** "Hoje", "Amanhã" or "Sáb, 24 Mai". */
export function dayWord(iso:string,now:Date):string{
 const d=new Date(iso),tomorrow=new Date(now);tomorrow.setDate(now.getDate()+1);
 if(dayKey(d)===dayKey(now))return 'Hoje';
 if(dayKey(d)===dayKey(tomorrow))return 'Amanhã';
 return `${WEEKDAY_SHORT[d.getDay()]}, ${d.getDate()} ${MONTH[d.getMonth()]}`;
}

/** Company "Próximos trabalhos" date: "Amanhã, 23 Mai", "Hoje, 22 Mai", "Sáb, 24 Mai". */
export function companyDayLabel(iso:string,now:Date):string{
 const d=new Date(iso),word=dayWord(iso,now),date=`${d.getDate()} ${MONTH[d.getMonth()]}`;
 return word==='Hoje'||word==='Amanhã'?`${word}, ${date}`:word;
}

/** "18h - 01h": hours with two digits after midnight-crossing as in the drawing. */
export function shiftRange(startsAt:string|null|undefined,endsAt:string|null|undefined):string{
 if(!startsAt||!Number.isFinite(Date.parse(startsAt)))return '';
 const two=(iso:string)=>{const d=new Date(iso);return String(d.getHours()).padStart(2,'0')+'h'+(d.getMinutes()?String(d.getMinutes()).padStart(2,'0'):'');};
 const start=hourLabel(startsAt);
 return endsAt&&Number.isFinite(Date.parse(endsAt))?`${start} - ${two(endsAt)}`:start;
}

/** Green chip of the next job: "Amanhã • 18h". */
export function nextJobChip(startsAt:string|null|undefined,now:Date):string|null{
 if(!startsAt||!Number.isFinite(Date.parse(startsAt)))return null;
 return `${dayWord(startsAt,now)} • ${hourLabel(startsAt)}`;
}

/** Opportunity line: "Sáb, 24 Mai • 12h - 17h". */
export function opportunityWhen(startsAt:string|null|undefined,endsAt:string|null|undefined,now:Date):string|null{
 if(!startsAt||!Number.isFinite(Date.parse(startsAt)))return null;
 const end=endsAt&&Number.isFinite(Date.parse(endsAt))?' - '+hourLabel(endsAt):'';
 return `${dayWord(startsAt,now)} • ${hourLabel(startsAt)}${end}`;
}

const thousands=(n:number)=>String(n).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
/** "R$ 1.240,00". */
export function moneyFull(cents:number):string{const negative=cents<0,abs=Math.abs(Math.round(cents));return (negative?'-':'')+'R$ '+thousands(Math.floor(abs/100))+','+String(abs%100).padStart(2,'0');}
/** "R$ 280" when whole, "R$ 280,50" otherwise (job pay per shift). */
export function moneyShort(cents:number):string{return Math.round(cents)%100===0?'R$ '+thousands(Math.round(cents)/100):moneyFull(cents);}

/** "4,92". */
export function ratingLabel(value:number|null|undefined):string{return value==null?'—':value.toFixed(2).replace('.',',');}

/** Week (Monday to now) earnings and whether part of it is still to be received. */
export function weekEarnings(earnings:{amountCents:number;status:string;createdAt:string}[],now:Date):{totalCents:number;receivableCents:number}{
 const start=new Date(now);start.setHours(0,0,0,0);start.setDate(start.getDate()-((start.getDay()+6)%7));
 let totalCents=0,receivableCents=0;
 for(const e of earnings){
  const at=Date.parse(e.createdAt);
  if(!Number.isSafeInteger(e.amountCents)||!(at>=start.getTime()&&at<=now.getTime()))continue;
  if(e.status==='payable'){totalCents+=e.amountCents;receivableCents+=e.amountCents;}
  else if(e.status==='paid')totalCents+=e.amountCents;
 }
 return {totalCents,receivableCents};
}

/** Shift length chip: "7h", "7h30". */
export function durationLabel(startsAt:string|null|undefined,endsAt:string|null|undefined):string|null{
 const a=startsAt?Date.parse(startsAt):NaN,b=endsAt?Date.parse(endsAt):NaN;
 if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a)return null;
 const minutes=Math.round((b-a)/60000),h=Math.floor(minutes/60),m=minutes%60;
 return h+'h'+(m?String(m).padStart(2,'0'):'');
}

const hhmm=(d:Date)=>String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
/** "23 de Mai (Amanhã)". */
export function dateWithWord(iso:string,now:Date):string{const d=new Date(iso),w=dayWord(iso,now);return `${d.getDate()} de ${MONTH[d.getMonth()]}`+(w==='Hoje'||w==='Amanhã'?` (${w})`:'');}
/** "18:00 - 01:00 (7h)". */
export function clockRange(startsAt:string,endsAt?:string|null):string{const a=new Date(startsAt);if(!endsAt||!Number.isFinite(Date.parse(endsAt)))return hhmm(a);const len=durationLabel(startsAt,endsAt);return `${hhmm(a)} - ${hhmm(new Date(endsAt))}`+(len?` (${len})`:'');}
/** Arrival time shown as "Chegue até": 30 minutes before the start. */
export const ARRIVE_MINUTES_BEFORE=30;
export function arriveBy(startsAt:string):string{return hhmm(new Date(Date.parse(startsAt)-ARRIVE_MINUTES_BEFORE*60000));}
/** "Nos vemos amanhã." / "Nos vemos hoje." / "Nos vemos Sáb, 24 Mai." */
export function seeYou(iso:string,now:Date):string{const w=dayWord(iso,now);return 'Nos vemos '+(w==='Hoje'||w==='Amanhã'?w.toLowerCase():w)+'.';}
/** Google Calendar "add event" link (opens the calendar app or the browser). */
export function calendarUrl(e:{title:string;startsAt:string;endsAt?:string|null;place?:string|null;details?:string}):string{
 const utc=(iso:string)=>new Date(iso).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
 const end=e.endsAt&&Date.parse(e.endsAt)>Date.parse(e.startsAt)?e.endsAt:new Date(Date.parse(e.startsAt)+3600000).toISOString();
 const q=new URLSearchParams({action:'TEMPLATE',text:e.title,dates:utc(e.startsAt)+'/'+utc(end)});if(e.place)q.set('location',e.place);if(e.details)q.set('details',e.details);
 return 'https://calendar.google.com/calendar/render?'+q.toString();
}

// Company › Acompanhar (Figura 1, empresa › 4): one shift = same role and same start time.
export type Tracked={id:string;professionalId:string;status:string;title:string;startsAt?:string|null;endsAt?:string|null;checkedInAt?:string|null;professionalName:string};
export type TrackedShift={key:string;title:string;startsAt:string|null;endsAt:string|null;people:Tracked[]};
const CHECKED=new Set(['checked_in','in_progress','checked_out']);
export function shifts(rows:Tracked[]):TrackedShift[]{
 const map=new Map<string,TrackedShift>();
 for(const r of rows){const key=r.title+'|'+(r.startsAt??'');const s:TrackedShift=map.get(key)??{key,title:r.title,startsAt:r.startsAt??null,endsAt:r.endsAt??null,people:[]};s.people.push(r);map.set(key,s);}
 return [...map.values()].sort((a,b)=>(a.startsAt?Date.parse(a.startsAt):Infinity)-(b.startsAt?Date.parse(b.startsAt):Infinity));
}
export function counters(s:TrackedShift){const checked=s.people.filter(p=>CHECKED.has(p.status)).length;return {confirmed:s.people.length,checkedIn:checked,pending:s.people.filter(p=>p.status==='confirmed').length};}
/** Checked-in first (by time), then pending. */
export function ordered(s:TrackedShift):Tracked[]{return [...s.people].sort((a,b)=>{const ca=CHECKED.has(a.status)?0:1,cb=CHECKED.has(b.status)?0:1;if(ca!==cb)return ca-cb;return (a.checkedInAt?Date.parse(a.checkedInAt):0)-(b.checkedInAt?Date.parse(b.checkedInAt):0)||a.professionalName.localeCompare(b.professionalName,'pt-BR');});}
export function isCheckedIn(p:Tracked){return CHECKED.has(p.status);}
/** "Trabalho • 23 Mai" and "Garçom • 18h - 01h". */
export function shiftTitle(s:TrackedShift){if(!s.startsAt)return 'Trabalho';const d=new Date(s.startsAt);return `Trabalho • ${d.getDate()} ${MONTH[d.getMonth()]}`;}
export function shiftSubtitle(s:TrackedShift){return s.startsAt?`${s.title} • ${shiftRange(s.startsAt,s.endsAt)}`:s.title;}
export function checkInTime(iso:string){const d=new Date(iso);return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');}
/** Message sent by "ENVIAR LEMBRETE" to each pending professional in the job conversation. */
export function reminderText(s:TrackedShift,now:Date){
 if(!s.startsAt)return `Lembrete: seu trabalho de ${s.title} está confirmado. Faça o check-in pelo app ao chegar.`;
 const w=dayWord(s.startsAt,now),when=w==='Hoje'||w==='Amanhã'?w.toLowerCase():w;
 return `Lembrete: seu trabalho de ${s.title} começa ${when} às ${hourLabel(s.startsAt)}. Chegue até ${arriveBy(s.startsAt)} e faça o check-in pelo app.`;
}

/** Documento da Verdade 38.2: which drawn state a confirmed work shows now. */
export function workView(status:string):'confirmado'|'dia'|'concluido'|'outro'{
 if(status==='confirmed')return 'confirmado';
 if(status==='checked_in'||status==='in_progress'||status==='checked_out')return 'dia';
 if(status==='completed')return 'concluido';
 return 'outro';
}
