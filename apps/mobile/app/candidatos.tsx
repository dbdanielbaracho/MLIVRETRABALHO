import { useCallback,useRef,useState } from 'react';
import { router,useFocusEffect,useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { Pressable,SafeAreaView,ScrollView,StyleSheet,Text,View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FIG,Icon } from '../components/figure';
import { ratingLabel } from '../lib/figure-format';
import { authenticatedTenantHeaders } from '../lib/session';
import {runForSession} from '../lib/session-context';
import { apiUrl } from '../lib/api';
import { loadCompanyJobs,loadCandidates,loadingCandidates,orderedCandidates,sameCompanyContext,confirmCandidate,teamTabs } from '../lib/company-candidates';
import type {CompanyJob,Result} from '../lib/company-candidates';
export default function Candidatos(){
 const [jobsState,setJobsState]=useState<Result<CompanyJob[]>>({status:'loading'}),[retry,setRetry]=useState(0),[jobId,setJobId]=useState(''),[data,setData]=useState(loadingCandidates),[message,setMessage]=useState(''),[pendingId,setPendingId]=useState('');
 const generation=useRef(0),selection=useRef({version:0,id:''}),context=useRef<Record<string,string>|null>(null),pending=useRef(false),controllers=useRef(new Set<AbortController>()),selectionController=useRef<AbortController|null>(null);
 const confirmController=useRef<AbortController|null>(null);
 const [selected,setSelected]=useState<string[]>([]),[tab,setTab]=useState<'recommended'|'available'>('recommended'),[batch,setBatch]=useState(false);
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
  // "CONFIRMAR (N)": confirms the selected professionals one by one through the protected confirm above.
  async function confirmSelected(){
   if(batch||!selected.length)return;setBatch(true);
   let done=0;for(const id of selected){if(!items.some(x=>x.professionalId===id&&x.status==='interested'))continue;await confirm(id);done++;}
   setSelected([]);setBatch(false);if(done>1)setMessage(done+' profissionais confirmados. Eles são avisados na hora.');
  }
  return (
    <Screen>
      <View style={s.header}><Pressable accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12} onPress={()=>router.canGoBack()?router.back():router.replace('/empresa-inicio')}><Icon name="arrow-left" size={26} color={FIG.ink}/></Pressable><Text style={s.title}>Completar equipe</Text><View style={s.headerSpace}/></View>
      <AutoSelectJob ready={jobsState.status==='ready'} jobs={jobs.map(j=>j.id)} current={jobId} onSelect={id=>void selectJob(id)}/>
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.intro}>Selecionamos os melhores interessados para você.</Text>
        {jobsState.status==='loading'?<Text style={s.muted}>Carregando trabalhos…</Text>:jobsState.status==='error'?<Pressable disabled={!!pendingId} accessibilityRole="button" onPress={()=>setRetry(x=>x+1)}><Text style={s.action}>Não foi possível carregar trabalhos. Tentar novamente.</Text></Pressable>:jobs.length===0?<Text style={s.muted}>Nenhum trabalho aberto.</Text>
         :jobId&&jobs.length===1?<Text style={s.jobLine}>{jobs[0].title}</Text>:<View style={s.jobs}>{jobs.map(job=><Pressable key={job.id} style={[s.jobChip,jobId===job.id&&s.jobChipOn]} disabled={!!pendingId||batch} accessibilityRole="button" accessibilityState={{selected:jobId===job.id}} onPress={()=>{setSelected([]);void selectJob(job.id);}}><Text style={[s.jobChipText,jobId===job.id&&s.jobChipTextOn]}>{job.title}</Text></Pressable>)}</View>}
        {jobId?(()=>{const {recommended,available}=teamTabs(data),list=tab==='recommended'?recommended:available;return <>
          <View style={s.tabs}>{([['recommended','Recomendados',recommended.length],['available','Disponíveis',available.length]] as const).map(([key,label,n])=><Pressable key={key} accessibilityRole="tab" accessibilityState={{selected:tab===key}} style={[s.tab,tab===key&&s.tabOn]} onPress={()=>setTab(key)}><Text style={[s.tabText,tab===key&&s.tabTextOn]}>{label} ({n})</Text></Pressable>)}</View>
          {data.candidates.status==='loading'?<Text style={s.muted}>Carregando interessados…</Text>:data.candidates.status==='error'?<Pressable disabled={!!pendingId} accessibilityRole="button" onPress={()=>void selectJob(jobId)}><Text style={s.action}>Não foi possível carregar interessados. Tentar novamente.</Text></Pressable>
           :list.length===0?<Text style={s.muted}>{tab==='recommended'&&available.length?'Sem recomendação para este trabalho. Veja em Disponíveis.':'Nenhum interessado ainda.'}</Text>
           :list.map(item=><CandidateRow key={item.professionalId} name={item.displayName} role={item.primaryRole??null} jobs={item.completedWorkCount??0} rating={item.ratingCount?item.averageRating??null:null} status={item.status} checked={selected.includes(item.professionalId)} busy={pendingId===item.professionalId} disabled={batch||!!pendingId||item.status!=='interested'} onToggle={()=>setSelected(list=>list.includes(item.professionalId)?list.filter(x=>x!==item.professionalId):[...list,item.professionalId])}/>)}
        </>;})():null}
        {message ? <Text style={s.message} accessibilityLiveRegion="polite">{message}</Text> : null}
      </ScrollView>
      {jobId?<Footer>
        <Text style={s.count}>{selected.length===1?'1 selecionado':selected.length+' selecionados'}</Text>
        <Pressable accessibilityRole="button" disabled={!selected.length||batch} accessibilityState={{disabled:!selected.length||batch,busy:batch}} style={[s.button,(!selected.length||batch)&&s.buttonOff]} onPress={()=>void confirmSelected()}><Text style={s.buttonText}>{batch?'CONFIRMANDO…':`CONFIRMAR (${selected.length})`}</Text></Pressable>
        <Text style={s.note}>Os profissionais confirmados são avisados na hora.</Text>
      </Footer>:null}
    </Screen>
  );
}

function Screen({children}:{children:React.ReactNode}){return <SafeAreaView style={s.screen}>{children}</SafeAreaView>;}
function Footer({children}:{children:React.ReactNode}){const insets=useSafeAreaInsets();return <View style={[s.footer,{paddingBottom:Math.max(insets.bottom,12)}]}>{children}</View>;}

/** Opens the job passed by "COMPLETAR EQUIPE" (or the only open job), as in the drawing, without a job chooser. */
function AutoSelectJob({ready,jobs,current,onSelect}:{ready:boolean;jobs:string[];current:string;onSelect:(id:string)=>void}){
 const params=useLocalSearchParams<{jobId?:string}>();
 const wanted=typeof params.jobId==='string'&&jobs.includes(params.jobId)?params.jobId:jobs.length===1?jobs[0]:'';
 useEffect(()=>{if(ready&&wanted&&!current)onSelect(wanted);},[ready,wanted,current,onSelect]);
 return null;
}

const initials=(n:string)=>n.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?';
function CandidateRow({name,role,jobs,rating,status,checked,busy,disabled,onToggle}:{name:string;role:string|null;jobs:number;rating:number|null;status:string;checked:boolean;busy:boolean;disabled:boolean;onToggle:()=>void}){
  const confirmed=status==='confirmed';
  return <Pressable style={s.person} disabled={disabled} accessibilityRole="checkbox" accessibilityState={{checked:confirmed||checked,disabled,busy}} accessibilityLabel={name+(confirmed?', confirmado':'')} onPress={onToggle}>
    <View style={s.avatar}><Text style={s.avatarText}>{initials(name)}</Text></View>
    <View style={s.personInfo}><Text style={s.name}>{name}</Text>{role?<Text style={s.muted}>{role}</Text>:null}
      <View style={s.jobsLine}><Icon name="clock-outline" size={13} color={FIG.muted}/><Text style={s.small}>{jobs===1?'1 trabalho':jobs+' trabalhos'}</Text></View></View>
    {rating!=null?<View style={s.rating}><Icon name="star" size={16} color={FIG.star}/><Text style={s.ratingText}>{ratingLabel(rating).replace(/0$/,'')}</Text></View>:null}
    {confirmed?<View style={s.badge}><Text style={s.badgeText}>Confirmado</Text></View>
     :<View style={[s.check,checked&&s.checkOn]}>{busy?<Text style={s.checkBusy}>…</Text>:checked?<Icon name="check-bold" size={18} color="#FFF"/>:null}</View>}
  </Pressable>;
}

const s = StyleSheet.create({
  screen:{flex:1,backgroundColor:FIG.screen},content:{paddingHorizontal:20,paddingBottom:20,gap:10},
  header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:20,paddingTop:14,paddingBottom:6},headerSpace:{width:26},title:{fontSize:18,fontWeight:'800',color:FIG.ink},
  intro:{fontSize:15,color:FIG.text,textAlign:'center',lineHeight:22,paddingHorizontal:20,marginVertical:8},
  jobLine:{fontSize:14,fontWeight:'700',color:FIG.purple,textAlign:'center'},
  jobs:{flexDirection:'row',flexWrap:'wrap',gap:8,justifyContent:'center'},jobChip:{borderWidth:1,borderColor:FIG.border,borderRadius:20,paddingHorizontal:14,paddingVertical:7,backgroundColor:FIG.card},jobChipOn:{borderColor:FIG.purple,backgroundColor:FIG.purpleSoft},jobChipText:{fontSize:13,fontWeight:'700',color:FIG.text},jobChipTextOn:{color:FIG.purple},
  tabs:{flexDirection:'row',borderBottomWidth:1,borderBottomColor:FIG.border,marginTop:4},tab:{flex:1,alignItems:'center',paddingVertical:12,borderBottomWidth:2,borderBottomColor:'transparent'},tabOn:{borderBottomColor:FIG.purple},tabText:{fontSize:14,fontWeight:'600',color:FIG.text},tabTextOn:{color:FIG.purple,fontWeight:'800'},
  person:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:14},
  avatar:{width:52,height:52,borderRadius:26,backgroundColor:FIG.purpleSoft,alignItems:'center',justifyContent:'center'},avatarText:{color:FIG.purple,fontWeight:'800',fontSize:17},
  personInfo:{flex:1,gap:2},name:{fontSize:15,fontWeight:'800',color:FIG.ink},muted:{fontSize:13,color:FIG.muted},small:{fontSize:12,color:FIG.muted},jobsLine:{flexDirection:'row',alignItems:'center',gap:4},
  rating:{flexDirection:'row',alignItems:'center',gap:4,marginRight:6},ratingText:{fontSize:15,fontWeight:'700',color:FIG.ink},
  check:{width:30,height:30,borderRadius:7,borderWidth:2,borderColor:'#C9C5E6',alignItems:'center',justifyContent:'center'},checkOn:{backgroundColor:FIG.purple,borderColor:FIG.purple},checkBusy:{color:FIG.purple,fontWeight:'800'},
  badge:{backgroundColor:FIG.greenBg,borderRadius:8,paddingHorizontal:8,paddingVertical:4},badgeText:{fontSize:11,fontWeight:'800',color:FIG.greenText},
  action:{fontSize:14,fontWeight:'800',color:FIG.purple,textAlign:'center'},message:{fontSize:14,fontWeight:'700',color:FIG.ink,textAlign:'center',marginTop:6},
  footer:{paddingHorizontal:20,paddingTop:10,gap:10,backgroundColor:FIG.screen},count:{fontSize:15,fontWeight:'700',color:FIG.ink,textAlign:'center'},
  button:{backgroundColor:FIG.purple,borderRadius:12,paddingVertical:16,alignItems:'center'},buttonOff:{opacity:0.5},buttonText:{color:'#FFF',fontSize:16,fontWeight:'800',letterSpacing:0.3},note:{fontSize:13,color:FIG.text,textAlign:'center'},
});
