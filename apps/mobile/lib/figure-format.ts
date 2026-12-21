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
