import { Link, router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { authenticatedTenantHeaders, clearSessionForAuthorization } from '../lib/session';
import { apiUrl } from '../lib/api';
import { CompanyNav } from '../components/CompanyNav';
import { CompanyHomeCards } from '../components/CompanyHomeCards';
import { FIG } from '../components/figure';

import { loadCompanyDashboard,loadingCompany } from '../lib/company-dashboard';
import {sameCompanyContext,rateCompletedAssignment,preferProfessional} from '../lib/company-dashboard-actions';

const statusLabel: Record<string, string> = {
  confirmed: 'Confirmado',
  checked_in: 'Check-in realizado',
  in_progress: 'Trabalhando agora',
  checked_out: 'Check-out realizado'
};

export default function EmpresaInicio() {
  const [data,setData]=useState(loadingCompany);
  const [tenantId,setTenantId]=useState('');
  const [message,setMessage]=useState('');
  const pendingActions=useRef(new Set<string>()),requestId=useRef(0),exiting=useRef(false),epoch=useRef(0),controllers=useRef(new Set<AbortController>()),displayedContext=useRef<Record<string,string>|null>(null);
  const exitController=useRef<AbortController|null>(null);
  const [pending,setPending]=useState<string[]>([]),[signingOut,setSigningOut]=useState(false);
  function operation(onDeadline?:()=>void){const controller=new AbortController();controllers.current.add(controller);const timer=setTimeout(()=>{controller.abort();onDeadline?.();},15000);return {controller,finish:()=>{clearTimeout(timer);controllers.current.delete(controller);}};}
  const load=useCallback(async()=>{
    const id=++requestId.current,version=epoch.current,op=operation(()=>{if(id===requestId.current&&version===epoch.current){displayedContext.current=null;setTenantId('');setData({dashboard:{status:'error'},active:{status:'error'},completed:{status:'error'}});}});displayedContext.current=null;setData(loadingCompany());setTenantId('');
    try{
      const headers=await authenticatedTenantHeaders();
      if(id!==requestId.current||version!==epoch.current||op.controller.signal.aborted)return;
      if(!sameCompanyContext(headers,headers))throw Error('company_context_missing');
      const next=await loadCompanyDashboard(path=>fetch(apiUrl(path),{headers,signal:op.controller.signal}),()=>id===requestId.current&&version===epoch.current&&!op.controller.signal.aborted);
      const current=await authenticatedTenantHeaders();
      if(id===requestId.current&&version===epoch.current){
        if(!sameCompanyContext(current,headers)){setData({dashboard:{status:'error'},active:{status:'error'},completed:{status:'error'}});setMessage('A empresa ou sessão mudou. Atualize o painel.');return;}
        if(op.controller.signal.aborted){setData({dashboard:{status:'error'},active:{status:'error'},completed:{status:'error'}});return;}
        displayedContext.current=headers;setData(next);setTenantId(headers['x-tenant-id']);
      }
    }catch{if(id===requestId.current&&version===epoch.current)setData({dashboard:{status:'error'},active:{status:'error'},completed:{status:'error'}});}
    finally{op.finish();}
  },[]);
  useFocusEffect(useCallback(()=>{++epoch.current;setMessage('');void load();return()=>{++epoch.current;++requestId.current;for(const c of controllers.current)c.abort();controllers.current.clear();displayedContext.current=null;pendingActions.current.clear();exiting.current=false;setPending([]);setSigningOut(false);setData(loadingCompany());setTenantId('');};},[load]));
  const dashboard=data.dashboard.status==='ready'?data.dashboard.data:null;
  const active=data.active.status==='ready'?data.active.data:[];
  const completed=data.completed.status==='ready'?data.completed.data:[];
  async function action(kind:'rating'|'preferred',id:string,score?:number){
    const key=kind+':'+id,displayed=displayedContext.current;
    if(pendingActions.current.has(key)||exiting.current||!displayed||!tenantId||!completed.some(item=>kind==='rating'?item.id===id:item.professionalId===id))return;
    pendingActions.current.add(key);setPending([...pendingActions.current]);setMessage('');
    const version=epoch.current,op=operation();
    try{
      const headers=await authenticatedTenantHeaders();if(version!==epoch.current||op.controller.signal.aborted)return;
      if(!sameCompanyContext(headers,displayed)){setMessage('A empresa ou sessão mudou. Atualize o painel antes de tentar novamente.');return;}
      const request=async(path:string,body:Record<string,string|number>)=>fetch(apiUrl(path),{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(body),signal:op.controller.signal});
      const isCurrent=()=>version===epoch.current&&!op.controller.signal.aborted;
      const result=kind==='rating'?await rateCompletedAssignment(request,id,score??NaN,isCurrent):await preferProfessional(request,id,isCurrent);
      const current=await authenticatedTenantHeaders();if(version!==epoch.current)return;
      if(!sameCompanyContext(current,displayed)){setMessage('A empresa ou sessão mudou. Atualize para conferir o resultado.');return;}
      if(op.controller.signal.aborted){setMessage('Não foi possível confirmar a ação. Confira os dados antes de tentar novamente.');return;}
      if(result.status==='confirmed'){setMessage(kind==='rating'?'Avaliação salva.':'Profissional adicionado aos preferidos.');if(kind==='rating')await load();}
      else setMessage(result.status==='rejected'?'A ação não foi aceita. Atualize os dados antes de tentar novamente.':kind==='rating'?'Não foi possível confirmar a avaliação. Atualize o painel para conferir.':'Não foi possível confirmar a inclusão. Confira seus preferidos em Talentos.');
    }catch{if(version===epoch.current)setMessage('Não foi possível confirmar a ação. Confira os dados antes de tentar novamente.');}
    finally{op.finish();if(version===epoch.current){pendingActions.current.delete(key);setPending([...pendingActions.current]);}}
  }
  async function signout(){
    if(exiting.current||pendingActions.current.size)return;exiting.current=true;setSigningOut(true);
    let authorization:string|undefined,started=false,releaseDeadline:()=>void=()=>{};
    const deadline=new Promise<void>(resolve=>{releaseDeadline=resolve;});
    const version=epoch.current,displayed=displayedContext.current,op=operation(()=>{releaseDeadline();if(version===epoch.current&&exitController.current===op.controller){exiting.current=false;setSigningOut(false);setMessage('Não foi possível confirmar a saída em 15 segundos. A limpeza local ainda pode estar pendente. Tente novamente.');}});exitController.current=op.controller;
    const current=()=>version===epoch.current&&exitController.current===op.controller;
    try{const headers=await authenticatedTenantHeaders();if(!current()||op.controller.signal.aborted)return;if(displayed&&!sameCompanyContext(headers,displayed)){setMessage('A empresa ou sessão mudou. Atualize o painel antes de sair.');return;}authorization=headers.Authorization;started=true;await Promise.race([fetch(apiUrl('/auth/signout'),{method:'POST',headers,signal:op.controller.signal}),deadline]);}
    catch{ /* The requested session can still be cleared locally when offline. */ }
    finally{try{if(started){const result=await clearSessionForAuthorization(authorization);if(current()){if(result==='cleared')router.replace('/');else setMessage(result==='stale'?'A sessão mudou. A nova conta foi preservada.':'Não foi possível confirmar a saída neste aparelho. Tente sair novamente.');}}}finally{op.finish();if(current()){exitController.current=null;exiting.current=false;setSigningOut(false);}}}
  }
  async function openConversation(assignmentId: string) {
    const displayed=displayedContext.current,version=epoch.current;
    if (!tenantId||!displayed||!active.some(item=>item.id===assignmentId)) {
      setMessage('Não foi possível identificar a empresa ativa.');
      return;
    }
    const current=await authenticatedTenantHeaders();if(version!==epoch.current)return;
    if(!sameCompanyContext(current,displayed)){setMessage('A empresa ou sessão mudou. Atualize o painel antes de abrir a conversa.');return;}
    router.push({ pathname: '/conversa', params: { assignmentId, tenantId } });
  }

  // Company › Início shows only what the master document shows (Figura 1, empresa › 1. Início).
  // The rating and conversation handlers above stay tested here and move to "Acompanhar".
  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content}>
        <CompanyHomeCards/>
      </ScrollView><CompanyNav/>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: FIG.screen },
  content: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20 },
});
