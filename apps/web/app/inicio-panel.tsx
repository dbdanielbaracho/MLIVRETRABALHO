'use client';

import {useEffect,useRef} from 'react';
import {money} from './invoices';
import {dayLabel,homeSummary,timeRange,type PlannerRow} from './inicio';

type JobTime={id:string;startsAt?:string|null;endsAt?:string|null};
export type PaymentSummary={amountCents:number;openInvoice:boolean;count:number};
type Props={companyName:string|null;planner:PlannerRow[];jobs:JobTime[];plannerReady:boolean;payment:PaymentSummary|null;
  onOpenJobs:()=>void;onPublish:()=>void;onTeam:()=>void;onFavorites:()=>void;onHistory:()=>void;onPay:()=>void;onCompleteTeam:(jobId:string)=>void;now?:number};

// Company › Início following the agreed app layout (documento mestre, Figura 1, empresa › 1. Início).
export function InicioPanel(p:Props){
  const summary=homeSummary(p.planner,p.now);
  const firstMissing=summary.missing[0],missingJob=firstMissing?p.jobs.find(j=>j.id===firstMissing.id):undefined;
  return <div className="inicio">
    <div className="greeting"><h2>Olá! 👋</h2>{p.companyName?<p>{p.companyName}</p>:null}</div>
    <div className="inicioGrid">
      <section className="nextCard">
        <p className="nextLabel">Próximos trabalhos</p>
        {!p.plannerReady?<p className="nextDate">Carregando…</p>:summary.next?<>
          <p className="nextDate">{dayLabel(summary.next.startsAt,p.now)}</p>
          <p className="nextValue">{summary.next.confirmed}</p>
          <p className="nextText">{summary.next.confirmed===1?'Profissional confirmado':'Profissionais confirmados'}{summary.next.jobs>1?` · ${summary.next.jobs} trabalhos`:''}</p>
        </>:<><p className="nextDate">Nenhum trabalho agendado</p><p className="nextText">Publique um trabalho para começar.</p></>}
        <button type="button" className="nextButton" onClick={summary.next||!p.plannerReady?p.onOpenJobs:p.onPublish}>{summary.next||!p.plannerReady?'Ver detalhes ›':'Publicar trabalho ›'}</button>
      </section>
      {firstMissing?<section className="appCard missingCard">
        <p className="missingTitle">{summary.missing.length===1?'Falta 1 profissional':`Faltam ${summary.missing.length} profissionais`}</p>
        <p className="muted">{firstMissing.title}{missingJob?.startsAt?' · '+timeRange(missingJob.startsAt,missingJob.endsAt):''}</p>
        <button type="button" className="appButton" onClick={()=>p.onCompleteTeam(firstMissing.id)}>COMPLETAR EQUIPE</button>
      </section>:p.plannerReady?<section className="appCard missingCard"><p className="missingTitle">Equipe completa</p><p className="muted">Todos os próximos trabalhos têm profissional confirmado.</p></section>:null}
    </div>
    <section className="appCard">
      <p className="sectionLabel">Atalhos</p>
      <div className="shortcuts">
        <button type="button" onClick={p.onPublish}><span aria-hidden="true">✎</span>Publicar trabalho</button>
        <button type="button" onClick={p.onTeam}><span aria-hidden="true">♧</span>Meus profissionais</button>
        <button type="button" onClick={p.onFavorites}><span aria-hidden="true">♡</span>Favoritos</button>
        <button type="button" onClick={p.onHistory}><span aria-hidden="true">◷</span>Histórico</button>
      </div>
    </section>
    <section className="appCard paymentCard">
      <div><p className="sectionLabel">Pagamento pendente</p>
        {p.payment?<><p className="paymentValue">{money(p.payment.amountCents)}</p><p className="muted">{p.payment.openInvoice?'1 fatura em aberto':p.payment.count===1?'1 trabalho a pagar':`${p.payment.count} trabalhos a pagar`}</p></>:<p className="muted">Carregando…</p>}
      </div>
      {p.payment&&p.payment.amountCents>0?<button type="button" className="textButton" onClick={p.onPay}>PAGAR AGORA</button>:p.payment?<span className="muted">Nada a pagar</span>:null}
    </section>
  </div>;
}

// Company names for the header and selector: signin returns only tenant ids and roles,
// so the names come from /v1/me/support-contexts once per session token.
export function CompanyNamesLoader({api,token,onNames}:{api:string;token:string;onNames:(names:Record<string,string>)=>void}){
  const report=useRef(onNames);report.current=onNames;
  useEffect(()=>{
    let alive=true;
    fetch(`${api}/v1/me/support-contexts`,{headers:{Authorization:`Bearer ${token}`},cache:'no-store',signal:AbortSignal.timeout(15000)})
      .then(r=>r.ok?r.json():[]).then((rows:unknown)=>{
        if(!alive||!Array.isArray(rows))return;const names:Record<string,string>={};
        for(const r of rows)if(r&&typeof r==='object'&&typeof (r as {tenantId?:unknown}).tenantId==='string'&&typeof (r as {displayName?:unknown}).displayName==='string'&&(r as {displayName:string}).displayName.trim())names[(r as {tenantId:string}).tenantId]=(r as {displayName:string}).displayName.trim();
        report.current(names);
      }).catch(()=>undefined);
    return()=>{alive=false;};
  },[api,token]);
  return null;
}
