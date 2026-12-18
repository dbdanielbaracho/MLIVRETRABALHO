'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import QRCode from 'qrcode';
import {billingProfileDraft,formatDocument,invoiceMessages,invoicesRequest,money,readBillingProfile,type BillingProfile,type Invoices,type InvoicesResult} from './invoices';

type Props={api:string;token:string;tenantId:string;onDirectPix:(item:{id:string;title:string;professionalName:string})=>void};
type Notice=Exclude<InvoicesResult['status'],'ready'>;

// Company "Pagamentos": current invoice, PAGAR AGORA with the two separate methods
// (Pix pela plataforma / Pix direto ao profissional) and previous invoices.
export function InvoicesPanel({api,token,tenantId,onDirectPix}:Props){
  const [data,setData]=useState<Invoices|null>(null),[state,setState]=useState<'loading'|'ready'|'error'|'busy'>('loading');
  const [notice,setNotice]=useState<Notice|null>(null),[mode,setMode]=useState<'summary'|'choose'|'direct'>('summary'),[qr,setQr]=useState(''),[copied,setCopied]=useState(false);
  const [profile,setProfile]=useState<BillingProfile|null>(null),[form,setForm]=useState({legalName:'',document:'',email:''}),[profileMessage,setProfileMessage]=useState('');
  const generation=useRef(0);
  const headers={authorization:`Bearer ${token}`,'x-tenant-id':tenantId};

  const run=useCallback(async(method:'GET'|'POST')=>{
    const epoch=++generation.current;
    const result=await invoicesRequest(()=>fetch(`${api}/v1/company/invoices`,{method,headers:{authorization:`Bearer ${token}`,'x-tenant-id':tenantId},signal:AbortSignal.timeout(15000)}),()=>epoch===generation.current);
    if(epoch!==generation.current)return;
    if(result.status==='ready'){setData(result.data);setNotice(null);setState('ready');if(result.data.current)setMode('summary');return;}
    setNotice(result.status);setState(s=>s==='loading'?'error':'ready');
  },[api,tenantId,token]);

  const loadProfile=useCallback(async()=>{
    try{
      const response=await fetch(`${api}/v1/company/billing-profile`,{headers:{authorization:`Bearer ${token}`,'x-tenant-id':tenantId},signal:AbortSignal.timeout(15000)});
      const value=readBillingProfile(await response.json());
      if(response.ok&&value){setProfile(value);if(value.configured)setForm({legalName:value.legalName??'',document:formatDocument(value.document??''),email:value.email??''});}
    }catch{/* The form stays available; saving reports its own errors. */}
  },[api,tenantId,token]);

  useEffect(()=>{setState('loading');setData(null);setMode('summary');void run('GET');void loadProfile();return()=>{generation.current++;};},[run,loadProfile]);

  const payload=data?.current?.pixPayload??'';
  useEffect(()=>{
    let alive=true;
    if(payload)QRCode.toString(payload,{type:'svg',margin:2,errorCorrectionLevel:'M'}).then(svg=>{if(alive)setQr(svg);}).catch(()=>{if(alive)setQr('');});else setQr('');
    return()=>{alive=false;};
  },[payload]);

  async function payByPlatform(){if(state==='busy')return;setState('busy');await run('POST');setState(s=>s==='busy'?'ready':s);}
  async function copy(){try{await navigator.clipboard.writeText(payload);setCopied(true);setTimeout(()=>setCopied(false),2500);}catch{setNotice('unknown');}}
  async function saveProfile(event:React.FormEvent){
    event.preventDefault();setProfileMessage('');
    const input=billingProfileDraft(form.legalName,form.document,form.email,profile?.revision??0);
    if(!input){setProfileMessage('Confira a razão social, o CNPJ ou CPF (com dígitos verificadores) e o e-mail.');return;}
    try{
      const response=await fetch(`${api}/v1/company/billing-profile`,{method:'PUT',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(15000)});
      const value=readBillingProfile(await response.json());
      if(response.ok&&value?.configured){setProfile(value);setProfileMessage('Dados de cobrança salvos.');if(notice==='profile_required')setNotice(null);return;}
      setProfileMessage(response.status===409?'Os dados foram alterados por outra pessoa. Recarregue a página.':response.status===403?'Somente proprietário ou administrador pode alterar.':'Os dados foram recusados. Confira o CNPJ ou CPF.');
    }catch{setProfileMessage('Não foi possível salvar agora. Tente novamente.');}
  }

  if(state==='loading')return <section className="card"><h2>Pagamentos</h2><p className="muted">Carregando faturas…</p></section>;
  if(state==='error'||!data)return <section className="card"><h2>Pagamentos</h2><p>{invoiceMessages[notice??'unknown']}</p><button type="button" onClick={()=>{setState('loading');void run('GET');}}>Tentar novamente</button></section>;

  const open=data.current,amount=open?open.amountCents:data.pending.amountCents,count=open?open.itemCount:data.pending.count;
  return <section className="card invoices" aria-live="polite">
    <h2>Pagamentos</h2>
    <div className="invoiceCurrent">
      <div className="invoiceHead"><div><strong>Fatura atual</strong>{open?<span> #{open.number}</span>:null}</div>{open?<span className="badge open">Aberta</span>:count>0?<span className="badge due">A pagar</span>:null}</div>
      {open?.pixExpiresAt?<p className="muted">Vencimento: {new Date(open.pixExpiresAt).toLocaleDateString('pt-BR')}</p>:null}
      <p className="invoiceAmount">{money(amount)}</p>
      <p className="muted">{count===1?'1 trabalho':`${count} trabalhos`}</p>
      {open?<div className="pixBody"><div>
        {payload?<><label>Pix copia e cola<textarea readOnly value={payload} rows={4} onFocus={e=>e.currentTarget.select()}/></label><button type="button" onClick={()=>void copy()}>{copied?'Copiado ✓':'Copiar código'}</button></>:null}
        <p className="muted">Quando o pagamento cair, a fatura muda para Paga e cada profissional recebe o repasse por Pix.</p>
        <button type="button" className="secondary" onClick={()=>void run('GET')}>Atualizar</button>
      </div>{qr?<div className="pixQr" role="img" aria-label="QR Code do Pix da fatura" dangerouslySetInnerHTML={{__html:qr}}/>:null}</div>
      :count===0?<p className="muted">Nenhum trabalho concluído a pagar.</p>
      :mode==='summary'?<button type="button" className="primary" onClick={()=>{setNotice(null);setMode('choose');}}>PAGAR AGORA</button>
      :mode==='choose'?<div className="payOptions">
        <button type="button" className="payOption" disabled={!data.platformPixAvailable||state==='busy'} onClick={()=>void payByPlatform()}><strong>Pix pela plataforma</strong><span>{data.platformPixAvailable?(state==='busy'?'Gerando cobrança…':'Uma cobrança só. A plataforma repassa a cada profissional.'):'Indisponível no momento.'}</span></button>
        <button type="button" className="payOption" onClick={()=>setMode('direct')}><strong>Pix direto ao profissional</strong><span>Você paga cada profissional pela chave Pix dele.</span></button>
        <button type="button" className="linkButton" onClick={()=>setMode('summary')}>Voltar</button>
      </div>
      :<div><table><thead><tr><th>Profissional</th><th>Trabalho</th><th>Valor</th><th/></tr></thead><tbody>{data.pending.items.map(i=><tr key={i.assignmentId}><td>{i.professionalName}</td><td>{i.title}</td><td>{money(i.amountCents)}</td><td><button type="button" className="pixLink" onClick={()=>onDirectPix({id:i.assignmentId,title:i.title,professionalName:i.professionalName})}>Pagar por Pix</button></td></tr>)}</tbody></table><button type="button" className="linkButton" onClick={()=>setMode('choose')}>Voltar</button></div>}
      {notice?<p role="alert" className={notice==='profile_required'?'':'error'}>{invoiceMessages[notice]}</p>:null}
    </div>
    <details open={notice==='profile_required'||undefined}>
      <summary>Dados de cobrança {profile?.configured?`— ${profile.legalName} (${formatDocument(profile.document??'')})`:'— não cadastrados'}</summary>
      <form className="billingForm" onSubmit={e=>void saveProfile(e)}>
        <label>Razão social<input value={form.legalName} maxLength={120} onChange={e=>setForm(f=>({...f,legalName:e.target.value}))}/></label>
        <label>CNPJ (ou CPF)<input value={form.document} maxLength={18} inputMode="numeric" onChange={e=>setForm(f=>({...f,document:e.target.value}))}/></label>
        <label>E-mail financeiro (opcional)<input type="email" value={form.email} maxLength={254} onChange={e=>setForm(f=>({...f,email:e.target.value}))}/></label>
        <button type="submit">Salvar dados de cobrança</button>
        {profileMessage?<p className="muted">{profileMessage}</p>:null}
      </form>
    </details>
    <h3>Faturas anteriores</h3>
    {data.history.length===0?<p className="muted">Nenhuma fatura paga ainda.</p>:<table><thead><tr><th>Fatura</th><th>Valor</th><th>Pagamento</th><th>Status</th></tr></thead><tbody>{data.history.map(h=><tr key={h.id}><td>#{h.number}</td><td>{money(h.amountCents)}</td><td>{h.paidAt?new Date(h.paidAt).toLocaleDateString('pt-BR'):'—'}</td><td><span className="badge open">Pago</span></td></tr>)}</tbody></table>}
  </section>;
}
