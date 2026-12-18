'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import QRCode from 'qrcode';
import {formatCents,pixErrorMessage,pixStatusText,readPixSettlement,type PixSettlement} from './pix-settlement';

type Props={api:string;token:string;tenantId:string;assignmentId:string;title:string;professionalName:string;onClose:()=>void};

export function PixPanel({api,token,tenantId,assignmentId,title,professionalName,onClose}:Props){
  const [settlement,setSettlement]=useState<PixSettlement|null>(null);
  const [state,setState]=useState<'loading'|'missing'|'ready'|'busy'>('loading');
  const [error,setError]=useState(''),[qr,setQr]=useState(''),[copied,setCopied]=useState(false);
  const generation=useRef(0);

  const call=useCallback(async(method:'GET'|'POST',suffix:''|'/paid')=>{
    const epoch=++generation.current;setError('');
    try{
      const response=await fetch(`${api}/v1/company/assignments/${assignmentId}/pix${suffix}`,{method,headers:{authorization:`Bearer ${token}`,'x-tenant-id':tenantId},signal:AbortSignal.timeout(15000)});
      let body:unknown=null;try{body=await response.json();}catch{}
      if(epoch!==generation.current)return;
      if(response.ok){const data=readPixSettlement(body);if(!data)throw new Error('invalid');setSettlement(data);setState('ready');return;}
      const message=body&&typeof body==='object'&&'message' in body?(body as {message:unknown}).message:undefined;
      if(response.status===404&&message==='pix_settlement_not_found'){setSettlement(null);setState('missing');return;}
      setError(pixErrorMessage(response.status,message));setState(s=>s==='busy'?(settlement?'ready':'missing'):s==='loading'?'missing':s);
    }catch{if(epoch===generation.current){setError('A operação não respondeu. Atualize antes de tentar de novo.');setState(settlement?'ready':'missing');}}
  },[api,assignmentId,settlement,tenantId,token]);

  useEffect(()=>{setState('loading');setSettlement(null);setQr('');void call('GET','');return()=>{generation.current++;};
  },[assignmentId,tenantId,token]);

  useEffect(()=>{
    let alive=true;
    if(settlement?.brcode)QRCode.toString(settlement.brcode,{type:'svg',margin:2,errorCorrectionLevel:'M'}).then(svg=>{if(alive)setQr(svg);}).catch(()=>{if(alive)setQr('');});
    else setQr('');
    return()=>{alive=false;};
  },[settlement?.brcode]);

  async function act(suffix:''|'/paid'){if(state==='busy')return;setState('busy');await call('POST',suffix);}
  async function copy(){if(!settlement?.brcode)return;try{await navigator.clipboard.writeText(settlement.brcode);setCopied(true);setTimeout(()=>setCopied(false),2500);}catch{setError('Não foi possível copiar. Selecione o código e copie manualmente.');}}

  return <section className="card pixPanel" aria-live="polite">
    <div className="pixHead"><h2>Pix direto ao profissional</h2><button type="button" onClick={onClose}>Fechar</button></div>
    <p><strong>{title}</strong> · {professionalName}</p>
    <p className="muted">O pagamento vai direto da conta da empresa para a do profissional. A plataforma não recebe nem guarda o valor.</p>
    {state==='loading'?<p className="muted">Carregando…</p>:null}
    {state==='missing'||(state==='busy'&&!settlement)?<button type="button" disabled={state==='busy'} onClick={()=>void act('')}>{state==='busy'?'Gerando…':'Gerar Pix'}</button>:null}
    {settlement?<div className="pixBody">
      <div>
        <p className="pixAmount">{formatCents(settlement.amountCents)}</p>
        {settlement.holderName?<p>Recebedor: {settlement.holderName}</p>:null}
        {settlement.pixKey?<p className="muted">Chave: {settlement.pixKey}</p>:null}
        <p><strong>{pixStatusText[settlement.status]}</strong></p>
        {settlement.brcode?<><label>Pix copia e cola<textarea readOnly value={settlement.brcode} rows={4} onFocus={e=>e.currentTarget.select()}/></label>
        <button type="button" onClick={()=>void copy()}>{copied?'Copiado ✓':'Copiar código'}</button></>:<p className="muted">Código indisponível.</p>}
        {settlement.status==='issued'?<button type="button" disabled={state==='busy'} onClick={()=>void act('/paid')}>{state==='busy'?'Enviando…':'Marquei como pago'}</button>:null}
      </div>
      {qr?<div className="pixQr" role="img" aria-label="QR Code do Pix" dangerouslySetInnerHTML={{__html:qr}}/>:null}
    </div>:null}
    {error?<p role="alert" className="error">{error}</p>:null}
  </section>;
}
