'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import QRCode from 'qrcode';
import {billingProfileDraft,formatDocument,invoiceMessages,invoicesRequest,money,readBillingProfile,type BillingProfile,type Invoices,type InvoicesResult} from './invoices';

type Notice=Exclude<InvoicesResult['status'],'ready'>;
export type HistoryRow={assignmentId:string;title:string;professionalName:string;payableCents:number|null;capturedCents:number;refundedCents:number;paidOutCents:number;reconciliationStatus:string};
type DirectPix=(item:{id:string;title:string;professionalName:string})=>void;
type PaymentsProps={api:string;token:string;tenantId:string;history:HistoryRow[];historyReady:boolean;onDirectPix:DirectPix;onBillingProfile:()=>void;onInvoices?:(data:Invoices)=>void};

const reconciliationLabel:Record<string,string>={no_earning:'Sem lançamento de ganho',pending:'Pendente',reconciled:'Reconciliado',overpaid:'Pago acima do devido'};
const cents=(v:number|null)=>v==null?'—':money(v);

// Company › Conta › Pagamentos. Same structure as the app screen (documento mestre,
// Figura 1, empresa › 5. Pagamento): tabs Faturas | Histórico, "Fatura atual" with
// PAGAR AGORA and "Faturas anteriores"; on the computer the two cards sit side by side.
export function PaymentsPanel({api,token,tenantId,history,historyReady,onDirectPix,onBillingProfile,onInvoices}:PaymentsProps){
  const reportRef=useRef(onInvoices);reportRef.current=onInvoices;
  const [tab,setTab]=useState<'faturas'|'historico'>('faturas');
  const [data,setData]=useState<Invoices|null>(null),[state,setState]=useState<'loading'|'ready'|'error'|'busy'>('loading');
  const [notice,setNotice]=useState<Notice|null>(null),[mode,setMode]=useState<'summary'|'choose'|'direct'>('summary'),[qr,setQr]=useState(''),[copied,setCopied]=useState(false),[all,setAll]=useState(false);
  const generation=useRef(0);

  const run=useCallback(async(method:'GET'|'POST')=>{
    const epoch=++generation.current;
    const result=await invoicesRequest(()=>fetch(`${api}/v1/company/invoices`,{method,headers:{authorization:`Bearer ${token}`,'x-tenant-id':tenantId},signal:AbortSignal.timeout(15000)}),()=>epoch===generation.current);
    if(epoch!==generation.current)return;
    if(result.status==='ready'){setData(result.data);reportRef.current?.(result.data);setNotice(null);setState('ready');if(result.data.current)setMode('summary');return;}
    setNotice(result.status);setState(s=>s==='loading'?'error':'ready');
  },[api,tenantId,token]);

  useEffect(()=>{setState('loading');setData(null);setMode('summary');void run('GET');return()=>{generation.current++;};},[run]);

  const payload=data?.current?.pixPayload??'';
  useEffect(()=>{
    let alive=true;
    if(payload)QRCode.toString(payload,{type:'svg',margin:2,errorCorrectionLevel:'M'}).then(svg=>{if(alive)setQr(svg);}).catch(()=>{if(alive)setQr('');});else setQr('');
    return()=>{alive=false;};
  },[payload]);

  async function payByPlatform(){if(state==='busy')return;setState('busy');await run('POST');setState(s=>s==='busy'?'ready':s);}
  async function copy(){try{await navigator.clipboard.writeText(payload);setCopied(true);setTimeout(()=>setCopied(false),2500);}catch{setNotice('unknown');}}

  const tabs=<div className="tabs" role="tablist">{([['faturas','Faturas'],['historico','Histórico']] as const).map(([key,label])=><button key={key} type="button" role="tab" aria-selected={tab===key} className={'tab'+(tab===key?' active':'')} onClick={()=>setTab(key)}>{label}</button>)}</div>;

  const historyView=<section className="appCard">
    <p className="muted">Todos os trabalhos com os valores registrados (somente leitura). Pagamentos por Pix direto em andamento continuam em "Pagar por Pix".</p>
    {!historyReady?<p className="muted">Carregando histórico…</p>:history.length===0?<p className="muted">Nenhum trabalho financeiro ainda.</p>:<div className="tableWrap"><table><thead><tr><th>Trabalho</th><th>Profissional</th><th>A pagar</th><th>Pago ao profissional</th><th>Status</th><th/></tr></thead><tbody>{history.map(r=><tr key={r.assignmentId}><td>{r.title}</td><td>{r.professionalName}</td><td>{cents(r.payableCents)}</td><td>{money(r.paidOutCents)}</td><td>{reconciliationLabel[r.reconciliationStatus]??r.reconciliationStatus}</td><td>{typeof r.payableCents==='number'&&r.payableCents>0?<button type="button" className="textButton" onClick={()=>onDirectPix({id:r.assignmentId,title:r.title,professionalName:r.professionalName})}>Pagar por Pix</button>:null}</td></tr>)}</tbody></table></div>}
  </section>;

  if(tab==='historico')return <div className="payments">{tabs}{historyView}</div>;
  if(state==='loading')return <div className="payments">{tabs}<section className="appCard"><p className="muted">Carregando faturas…</p></section></div>;
  if(state==='error'||!data)return <div className="payments">{tabs}<section className="appCard"><p>{invoiceMessages[notice??'unknown']}</p><button type="button" className="textButton" onClick={()=>{setState('loading');void run('GET');}}>Tentar novamente</button></section></div>;

  const open=data.current,amount=open?open.amountCents:data.pending.amountCents,count=open?open.itemCount:data.pending.count;
  const previous=all?data.history:data.history.slice(0,5);
  return <div className="payments">{tabs}
    <div className="paymentsGrid">
      <section className="appCard invoiceCurrent" aria-live="polite">
        <div className="invoiceHead"><div><strong>Fatura atual</strong>{open?<span className="invoiceNumber">#{open.number}</span>:null}</div>{open?<span className="badge open">Aberta</span>:count>0?<span className="badge due">A pagar</span>:null}</div>
        {open?.pixExpiresAt?<p className="muted">Vencimento: {new Date(open.pixExpiresAt).toLocaleDateString('pt-BR')}</p>:null}
        <p className="invoiceAmount">{money(amount)}</p>
        <p className="muted">{count===1?'1 trabalho':`${count} trabalhos`}</p>
        {open?<div className="pixBody"><div className="pixCopy">
          {payload?<><label>Pix copia e cola<textarea readOnly value={payload} rows={4} onFocus={e=>e.currentTarget.select()}/></label><button type="button" className="appButton" onClick={()=>void copy()}>{copied?'COPIADO ✓':'COPIAR CÓDIGO PIX'}</button></>:null}
          <p className="muted">Pague com o app do seu banco. Quando o pagamento cair, a fatura muda para Paga e cada profissional recebe o repasse por Pix.</p>
          <button type="button" className="textButton" onClick={()=>void run('GET')}>Atualizar</button>
        </div>{qr?<div className="pixQr" role="img" aria-label="QR Code do Pix da fatura" dangerouslySetInnerHTML={{__html:qr}}/>:null}</div>
        :count===0?<p className="muted">Nenhum trabalho concluído a pagar.</p>
        :mode==='summary'?<button type="button" className="appButton" onClick={()=>{setNotice(null);setMode('choose');}}>PAGAR AGORA</button>
        :mode==='choose'?<div className="payOptions">
          <p className="optionsTitle">Como você quer pagar?</p>
          <button type="button" className="payOption" disabled={!data.platformPixAvailable||state==='busy'} onClick={()=>void payByPlatform()}><strong>Pix pela plataforma</strong><span>{data.platformPixAvailable?(state==='busy'?'Gerando cobrança…':'Uma cobrança só. A plataforma repassa a cada profissional.'):'Indisponível no momento.'}</span></button>
          <button type="button" className="payOption" onClick={()=>setMode('direct')}><strong>Pix direto ao profissional</strong><span>Você paga cada profissional pela chave Pix dele.</span></button>
          <button type="button" className="textButton" onClick={()=>setMode('summary')}>Voltar</button>
        </div>
        :<div className="directList"><p className="optionsTitle">Pix direto ao profissional</p>{data.pending.items.map(i=><div key={i.assignmentId} className="directItem"><div><b>{i.professionalName}</b><span className="muted">{i.title}</span></div><div className="directRight"><b>{money(i.amountCents)}</b><button type="button" className="textButton" onClick={()=>onDirectPix({id:i.assignmentId,title:i.title,professionalName:i.professionalName})}>Pagar por Pix</button></div></div>)}<button type="button" className="textButton" onClick={()=>setMode('choose')}>Voltar</button></div>}
        {notice?<div className="noticeBox"><p role="alert">{invoiceMessages[notice]}</p>{notice==='profile_required'?<button type="button" className="textButton" onClick={onBillingProfile}>Cadastrar dados de cobrança</button>:null}</div>:null}
      </section>
      <section className="appCard">
        <div className="invoiceHead"><strong>Faturas anteriores</strong>{data.history.length>5?<button type="button" className="textButton" onClick={()=>setAll(x=>!x)}>{all?'Ver menos':'Ver todas'}</button>:null}</div>
        {previous.length===0?<p className="muted">Nenhuma fatura paga ainda.</p>:<ul className="invoiceList">{previous.map(h=><li key={h.id}><span className="invoiceNumber">#{h.number}</span><span>{money(h.amountCents)}</span><span className="badge open">Pago</span></li>)}</ul>}
      </section>
    </div>
  </div>;
}

// Company › Conta › Dados de cobrança (same fields as the app screen).
export function BillingProfilePanel({api,token,tenantId}:{api:string;token:string;tenantId:string}){
  const [profile,setProfile]=useState<BillingProfile|null>(null),[form,setForm]=useState({legalName:'',document:'',email:''}),[message,setMessage]=useState(''),[saving,setSaving]=useState(false);
  const load=useCallback(async()=>{
    try{
      const response=await fetch(`${api}/v1/company/billing-profile`,{headers:{authorization:`Bearer ${token}`,'x-tenant-id':tenantId},signal:AbortSignal.timeout(15000)});
      const value=readBillingProfile(await response.json());
      if(response.ok&&value){setProfile(value);if(value.configured)setForm({legalName:value.legalName??'',document:formatDocument(value.document??''),email:value.email??''});}
      else if(response.status===403)setMessage('Somente proprietário ou administrador pode ver e alterar os dados de cobrança.');
    }catch{setMessage('Não foi possível carregar os dados de cobrança.');}
  },[api,tenantId,token]);
  useEffect(()=>{setProfile(null);setForm({legalName:'',document:'',email:''});setMessage('');void load();},[load]);
  async function save(event:React.FormEvent){
    event.preventDefault();if(saving)return;setMessage('');
    const input=billingProfileDraft(form.legalName,form.document,form.email,profile?.revision??0);
    if(!input){setMessage('Confira a razão social, o CNPJ ou CPF (com dígitos verificadores) e o e-mail.');return;}
    setSaving(true);
    try{
      const response=await fetch(`${api}/v1/company/billing-profile`,{method:'PUT',headers:{authorization:`Bearer ${token}`,'x-tenant-id':tenantId,'content-type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(15000)});
      const value=readBillingProfile(await response.json());
      if(response.ok&&value?.configured){setProfile(value);setForm(f=>({...f,document:formatDocument(value.document??'')}));setMessage('Dados de cobrança salvos.');return;}
      setMessage(response.status===409?'Os dados foram alterados por outra pessoa. Recarregue a página.':response.status===403?'Somente proprietário ou administrador pode alterar.':'Os dados foram recusados. Confira o CNPJ ou CPF.');
    }catch{setMessage('Não foi possível salvar agora. Tente novamente.');}finally{setSaving(false);}
  }
  return <section className="appCard billing">
    <p className="muted">Usados na fatura quando você paga pelo Pix da plataforma. O Pix direto ao profissional não precisa destes dados.</p>
    <form className="billingForm" onSubmit={e=>void save(e)}>
      <label>Razão social<input value={form.legalName} maxLength={120} placeholder="Como no cartão CNPJ" onChange={e=>setForm(f=>({...f,legalName:e.target.value}))}/></label>
      <label>CNPJ (ou CPF)<input value={form.document} maxLength={18} inputMode="numeric" placeholder="00.000.000/0000-00" onChange={e=>setForm(f=>({...f,document:e.target.value}))}/></label>
      <label>E-mail financeiro (opcional)<input type="email" value={form.email} maxLength={254} placeholder="financeiro@empresa.com.br" onChange={e=>setForm(f=>({...f,email:e.target.value}))}/></label>
      <button type="submit" className="appButton" disabled={saving}>{saving?'SALVANDO…':'SALVAR'}</button>
    </form>
    {message?<p className="muted" aria-live="polite">{message}</p>:null}
  </section>;
}
