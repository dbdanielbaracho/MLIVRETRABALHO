import { useCallback,useRef,useState } from 'react';
import { router,useFocusEffect } from 'expo-router';
import { Pressable,SafeAreaView,ScrollView,StyleSheet,Text,View } from 'react-native';
import { authenticatedTenantHeaders } from '../lib/session';
import {runForSession} from '../lib/session-context';
import { apiUrl } from '../lib/api';
import { loadCompanyJobs,loadCandidates,loadingCandidates,orderedCandidates,sameCompanyContext,confirmCandidate } from '../lib/company-candidates';
import type {CompanyJob,Result} from '../lib/company-candidates';
export default function Candidatos(){
 const [jobsState,setJobsState]=useState<Result<CompanyJob[]>>({status:'loading'}),[retry,setRetry]=useState(0),[jobId,setJobId]=useState(''),[data,setData]=useState(loadingCandidates),[message,setMessage]=useState(''),[pendingId,setPendingId]=useState('');
 const generation=useRef(0),selection=useRef({version:0,id:''}),context=useRef<Record<string,string>|null>(null),pending=useRef(false),controllers=useRef(new Set<AbortController>()),selectionController=useRef<AbortController|null>(null);
 const confirmController=useRef<AbortController|null>(null);
 const jobs=jobsState.status==='ready'?jobsState.data:[],items=orderedCandidates(data),recommendations=new Map(data.recommendations.status==='ready'?data.recommendations.data.map(x=>[x.professionalId,x] as const):[]);
 useFocusEffect(useCallback(()=>{
  const version=++generation.current,controller=new AbortController();controllers.current.add(controller);const timer=setTimeout(()=>{controller.abort();if(version===generation.current){context.current=null;setJobsState({status:'error'});}},15000);
  context.current=null;selection.current={version:selection.current.version+1,id:''};setJobId('');setData(loadingCandidates());setJobsState({status:'loading'});setMessage('');
  void (async()=>{const headers=await authenticatedTenantHeaders();if(!headers['x-tenant-id'])throw Error('tenant_required');return runForSession(authenticatedTenantHeaders,async origin=>({headers:origin,jobs:await loadCompanyJobs(path=>fetch(apiUrl(path),{headers:origin,signal:controller.signal}))}),()=>version===generation.current&&!controller.signal.aborted,headers.Authorization,headers['x-tenant-id']);})().then(next=>{if(version!==generation.current||controller.signal.aborted)return;if(next.status==='ready'){context.current=next.data.jobs.status==='ready'?next.data.headers:null;setJobsState(next.data.jobs);}else setJobsState({status:'error'});}).catch(()=>{if(version===generation.current)setJobsState({status:'error'});}).finally(()=>{clearTimeout(timer);controllers.current.delete(controller);});
  return ()=>{++generation.current;++selection.current.version;for(const c of controllers.current)c.abort();controllers.current.clear();context.current=null;confirmController.current=null;pending.current=false;setPendingId('');setJobId('');setData(loadingCandidates());};
 },[retry]));
 async function selectJob(id:string,refresh=false,onStart?:(finish:()=>void)=>void){
  if((pending.current&&!refresh)||!jobs.some(j=>j.id===id)||!context.current)return;
  const headers=context.current,version=generation.current,selectedVersion=++selection.current.version;
  selection.current.id=id;selectionController.current?.abort();const controller=new AbortController();selectionController.current=controller;controllers.current.add(controller);const timer=setTimeout(()=>{controller.abort();if(version===generation.current&&selectedVersion===selection.current.version)setData({candidates:{status:'error'},recommendations:{status:'error'}});},15000);
  onStart?.(()=>{controller.abort();clearTimeout(timer);controllers.current.delete(controller);if(selectionController.current===controller)selectionController.current=null;});
  setJobId(id);setData(loadingCandidates());if(!refresh)setMessage('');
  try{
   const current=await authenticatedTenantHeaders();
   if(controller.signal.aborted||!sameCompanyContext(current,headers))throw Error('company_context_changed');
   const result=await loadCandidates(async(path,options)=>{const active=await authenticatedTenantHeaders();if(controller.signal.aborted||!sameCompanyContext(active,headers))throw Error('company_context_changed');return fetch(apiUrl(path),{...options,headers,signal:controller.signal});},id);
   const final=await authenticatedTenantHeaders();if(controller.signal.aborted||!sameCompanyContext(final,headers))throw Error('company_context_changed');
   if(version===generation.current&&selectedVersion===selection.current.version)setData(result);
  }catch{if(!controller.signal.aborted&&version===generation.current&&selectedVersion===selection.current.version)setData({candidates:{status:'error'},recommendations:{status:'error'}});}
  finally{clearTimeout(timer);controllers.current.delete(controller);}
 }
 async function confirm(professionalId:string){
  const id=selection.current.id,headers=context.current;if(pending.current||!id||!headers||!items.some(x=>x.professionalId===professionalId&&x.status==='interested'))return;
  pending.current=true;setPendingId(professionalId);const version=generation.current,selectedVersion=selection.current.version,controller=new AbortController();confirmController.current=controller;controllers.current.add(controller);
  const owns=()=>version===generation.current&&confirmController.current===controller;
  const current=()=>owns()&&!controller.signal.aborted&&selection.current.version===selectedVersion&&selection.current.id===id&&context.current===headers;
  let confirmed=false,finishChild=()=>{};
  const finish=()=>{clearTimeout(timer);controllers.current.delete(controller);if(owns()){confirmController.current=null;pending.current=false;setPendingId('');}};
  const timer=setTimeout(()=>{if(owns()){finishChild();++selection.current.version;selection.current.id='';context.current=null;setJobsState({status:'error'});setJobId('');setData({candidates:{status:'error'},recommendations:{status:'error'}});if(!confirmed)setMessage('Não foi possível confirmar o resultado em 15 segundos. Atualize a lista de trabalhos para conferir o resultado.');finish();}controller.abort();},15000);
  try{
   const active=await authenticatedTenantHeaders();
   if(!current())return;
   if(!sameCompanyContext(active,headers)){setMessage('A empresa ou sessão mudou. Atualize a lista de trabalhos.');return;}
   const ok=await confirmCandidate(async(path,options)=>{const active=await authenticatedTenantHeaders();if(!current()||!sameCompanyContext(active,headers))throw Error('company_context_changed');return fetch(apiUrl(path),{...options,headers:{...headers,'content-type':'application/json'},signal:controller.signal});},id,professionalId,headers['x-tenant-id']);
   if(!current())return;
   const final=await authenticatedTenantHeaders();if(!current()||!sameCompanyContext(final,headers))throw Error('company_context_changed');
   confirmed=ok;setMessage(ok?'Profissional confirmado.':'Não foi possível confirmar o resultado. Atualize os interessados antes de tentar novamente.');await selectJob(id,true,finish=>{finishChild=finish;});
  }catch{if(current())setMessage('Falha de conexão. Atualize os interessados para conferir o resultado.');}
  finally{finish();}
 }
  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.header}><Pressable accessibilityRole="button" accessibilityLabel="Voltar" onPress={()=>router.canGoBack()?router.back():router.replace('/empresa-inicio')}><Text style={s.back}>‹</Text></Pressable><Text style={s.title}>Completar equipe</Text><View style={s.headerSpace}/></View>
        <Text style={s.intro}>A plataforma ordena os interessados pela compatibilidade com o trabalho. Você confirma.</Text>
        <Text style={s.heading}>Escolha um trabalho</Text>
        {jobsState.status==='loading'?<Text style={s.muted}>Carregando trabalhos…</Text>:jobsState.status==='error'?<Pressable disabled={!!pendingId} accessibilityRole="button" onPress={()=>setRetry(x=>x+1)}><Text style={s.action}>Não foi possível carregar trabalhos. Tentar novamente.</Text></Pressable>:jobs.length === 0 ? <Text style={s.muted}>Nenhum trabalho aberto.</Text> : jobs.map(job => (
          <Pressable key={job.id} style={[s.jobCard, jobId === job.id && s.selected]} disabled={!!pendingId} accessibilityRole="button" accessibilityState={{selected:jobId===job.id,disabled:!!pendingId}} onPress={() => void selectJob(job.id)}>
            <Text style={s.name}>{job.title}</Text>
            <Text style={s.muted}>{job.workCity ?? job.location ?? 'Local não informado'}</Text>
          </Pressable>
        ))}
        <Pressable disabled={!!pendingId} accessibilityRole="button" onPress={()=>setRetry(x=>x+1)}><Text style={s.action}>Atualizar trabalhos</Text></Pressable>

        {jobId ? (
          <>
            {data.recommendations.status==='loading'?<Text style={s.muted}>Carregando recomendações…</Text>:data.recommendations.status==='error'?<Pressable disabled={!!pendingId} accessibilityRole="button" onPress={()=>void selectJob(jobId)}><Text style={s.action}>Não foi possível carregar recomendações. Tentar novamente.</Text></Pressable>:null}
            {data.candidates.status==='loading'?<Text style={s.muted}>Carregando interessados…</Text>:data.candidates.status==='error'?<Pressable disabled={!!pendingId} accessibilityRole="button" onPress={()=>void selectJob(jobId)}><Text style={s.action}>Não foi possível carregar interessados. Tentar novamente.</Text></Pressable>:items.length === 0 ? <Text style={s.muted}>Nenhum interessado ainda.</Text> : <>
              {(()=>{const recommendedItems=items.filter(x=>recommendations.has(x.professionalId)),otherItems=items.filter(x=>!recommendations.has(x.professionalId));const row=(item:typeof items[number])=><CandidateRow key={item.professionalId} name={item.displayName} city={item.homeCity??null} status={item.status} recommendation={recommendations.get(item.professionalId)} pending={pendingId===item.professionalId} disabled={!!pendingId||item.status!=='interested'} onConfirm={()=>void confirm(item.professionalId)}/>;return <>
              <Text style={s.heading}>Recomendados ({recommendedItems.length})</Text>
              {recommendedItems.length===0?<Text style={s.muted}>{data.recommendations.status==='ready'?'Sem recomendação automática para este trabalho.':'Recomendação indisponível no momento.'}</Text>:recommendedItems.map(row)}
              {otherItems.length>0?<><Text style={s.heading}>Outros disponíveis ({otherItems.length})</Text>{otherItems.map(row)}</>:null}
              </>;})()}
            </>}
          </>
        ) : null}
        {message ? <Text style={s.message} accessibilityLiveRegion="polite">{message}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const initials=(n:string)=>n.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?';
function CandidateRow({name,city,status,recommendation,pending,disabled,onConfirm}:{name:string;city:string|null;status:string;recommendation?:{score:number;reasons:string[]};pending:boolean;disabled:boolean;onConfirm:()=>void}){
  return <View style={s.person}>
    <View style={s.avatar}><Text style={s.avatarText}>{initials(name)}</Text></View>
    <View style={s.personInfo}><Text style={s.name}>{name}</Text><Text style={s.muted}>{city ?? 'Cidade não informada'}{status==='confirmed'?' · Confirmado':''}</Text>
      {recommendation?<Text style={s.score}>Compatibilidade {recommendation.score}/100{recommendation.reasons.length>0?' · '+recommendation.reasons.join(' • '):''}</Text>:null}
    </View>
    <Pressable style={[s.confirm,disabled&&s.confirmOff]} disabled={disabled} accessibilityRole="button" accessibilityLabel={status==='interested'?'Confirmar profissional':'Confirmação indisponível'} accessibilityState={{disabled,busy:pending}} onPress={onConfirm}>
      <Text style={s.confirmText}>{pending?'…':status==='confirmed'?'✓':'CONFIRMAR'}</Text>
    </Pressable>
  </View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 20, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { fontSize: 30, color: '#111A35', width: 28 },
  headerSpace: { width: 28 },
  title: { fontSize: 18, fontWeight: '900', color: '#111A35' },
  intro: { fontSize: 13, color: '#5B6475', textAlign: 'center' },
  heading: { fontSize: 15, fontWeight: '900', color: '#111A35', marginTop: 6 },
  jobCard: { borderWidth: 1, borderColor: '#E7EAF0', borderRadius: 14, padding: 14, gap: 3 },
  selected: { borderWidth: 2, borderColor: '#651FFF', backgroundColor: '#F6F3FF' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: '#EEF0F4', paddingVertical: 10 },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#F0EBFF', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#651FFF', fontWeight: '900' },
  personInfo: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '800', color: '#111A35' },
  score: { fontSize: 12, fontWeight: '800', color: '#B7791F' },
  muted: { fontSize: 13, color: '#788399' },
  confirm: { backgroundColor: '#651FFF', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  confirmOff: { opacity: 0.45 },
  confirmText: { color: '#FFF', fontWeight: '900', fontSize: 12 },
  action: { fontSize: 14, fontWeight: '800', color: '#651FFF' },
  message: { fontWeight: '700', color: '#111A35' }
});
