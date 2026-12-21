import {useCallback,useRef,useState} from 'react';
import {router,useFocusEffect,useLocalSearchParams} from 'expo-router';
import {Pressable,SafeAreaView,ScrollView,StyleSheet,Text,View} from 'react-native';
import {FIG,Icon} from '../components/figure';
import {CompanyNav} from '../components/CompanyNav';
import {authenticatedTenantHeaders} from '../lib/session';
import {apiUrl} from '../lib/api';
import {runForSession} from '../lib/session-context';
import {rateCompletedAssignment} from '../lib/company-dashboard-actions';
import {checkInTime,counters,isCheckedIn,ordered,reminderText,shifts,shiftSubtitle,shiftTitle,type Tracked,type TrackedShift} from '../lib/figure-format';

type Done={id:string;professionalName:string;title:string;ratingScore?:number|null};
type State={status:'loading'}|{status:'error'}|{status:'ready';list:TrackedShift[];done:Done[];tenantId:string};
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const tracked=(x:unknown):x is Tracked=>record(x)&&typeof x.id==='string'&&typeof x.status==='string'&&typeof x.title==='string'&&typeof x.professionalName==='string';
const initials=(n:string)=>n.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?';
const REFRESH_MS=30000;

// Company › Acompanhar exactly as the master document (Figura 1, empresa › 4. Acompanhar):
// "Trabalho • 23 Mai", role and hours, Confirmados / Check-in / Pendentes, "Check-ins em tempo real"
// (refreshed every 30 s while open) and ENVIAR LEMBRETE to the pending professionals.
export default function Acompanhar(){
 const params=useLocalSearchParams<{key?:string}>();
 const [state,setState]=useState<State>({status:'loading'}),[index,setIndex]=useState(0),[showAll,setShowAll]=useState(false),[sending,setSending]=useState(false),[message,setMessage]=useState(''),[rating,setRating]=useState('');
 const generation=useRef(0);
 const load=useCallback((quiet=false)=>{
  const version=++generation.current,controller=new AbortController(),current=()=>version===generation.current&&!controller.signal.aborted;
  const timer=setTimeout(()=>{controller.abort();if(version===generation.current&&!quiet)setState({status:'error'});},15000);
  if(!quiet)setState(previous=>previous.status==='ready'?previous:{status:'loading'});
  void runForSession(authenticatedTenantHeaders,async headers=>{
   const read=async(path:string)=>{const r=await fetch(apiUrl(path),{headers,signal:controller.signal});return r.ok?await r.json() as unknown:null;};
   const [active,completed]=await Promise.all([read('/company/dashboard/assignments'),read('/company/dashboard/completed').catch(()=>null)]);
   if(!Array.isArray(active)||!active.every(tracked))return null;
   const done=Array.isArray(completed)?completed.filter((x):x is Done=>record(x)&&typeof x.id==='string'&&typeof x.professionalName==='string'&&typeof x.title==='string'&&!x.ratingScore).slice(0,5):[];
   return {list:shifts(active),done,tenantId:headers['x-tenant-id']??''};
  },current).then(result=>{
   clearTimeout(timer);if(!current())return;
   if(result.status!=='ready'||!result.data){if(!quiet)setState({status:'error'});return;}
   setState({status:'ready',...result.data});
   const wanted=params.key?result.data.list.findIndex(s=>s.key===params.key):-1;if(wanted>=0)setIndex(wanted);
  });
  return ()=>{clearTimeout(timer);controller.abort();};
 },[params.key]);
 useFocusEffect(useCallback(()=>{const stop=load();const every=setInterval(()=>load(true),REFRESH_MS);return ()=>{clearInterval(every);++generation.current;stop();};},[load]));

 const list=state.status==='ready'?state.list:[],shift=list[Math.min(index,Math.max(list.length-1,0))];
 async function remind(){
  if(!shift||sending||state.status!=='ready')return;
  const pending=shift.people.filter(p=>p.status==='confirmed');if(!pending.length){setMessage('Todos já fizeram check-in.');return;}
  setSending(true);setMessage('');const text=reminderText(shift,new Date());let sent=0;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   const result=await runForSession(authenticatedTenantHeaders,async headers=>{for(const p of pending){const r=await fetch(apiUrl('/conversations/'+encodeURIComponent(p.id)+'/messages'),{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({body:text}),signal:controller.signal});if(r.ok)sent++;}return sent;},()=>!controller.signal.aborted);
   setMessage(result.status==='ready'&&sent===pending.length?(sent===1?'Lembrete enviado para 1 profissional.':`Lembrete enviado para ${sent} profissionais.`):sent?`Lembrete enviado para ${sent} de ${pending.length}. Tente de novo para os demais.`:'Não foi possível enviar o lembrete agora.');
  }finally{clearTimeout(timer);setSending(false);}
 }
 async function rate(id:string,score:number){
  if(rating||state.status!=='ready')return;setRating(id);
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   const result=await runForSession(authenticatedTenantHeaders,headers=>rateCompletedAssignment((path,body)=>fetch(apiUrl(path),{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(body),signal:controller.signal}),id,score,()=>!controller.signal.aborted),()=>!controller.signal.aborted);
   if(result.status==='ready'&&result.data.status==='confirmed'){setMessage('Avaliação salva.');load(true);}else setMessage('Não foi possível salvar a avaliação agora.');
  }finally{clearTimeout(timer);setRating('');}
 }

 const back=()=>router.canGoBack()?router.back():router.replace('/empresa-inicio');
 const c=shift?counters(shift):null,people=shift?ordered(shift):[];
 const visible=showAll?people:people.slice(0,5);
 return <SafeAreaView style={s.screen}>
  <View style={s.top}><Pressable accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12} onPress={back}><Icon name="arrow-left" size={26} color={FIG.ink}/></Pressable>
   <View style={s.topText}><Text style={s.topTitle}>{shift?shiftTitle(shift):'Acompanhar'}</Text>{shift?<Text style={s.topSub}>{shiftSubtitle(shift)}</Text>:null}</View><View style={s.topSpace}/></View>
  <ScrollView contentContainerStyle={s.content}>
   {state.status==='loading'?<Text style={s.muted}>Carregando…</Text>:null}
   {state.status==='error'?<Pressable accessibilityRole="button" onPress={()=>load()}><Text style={s.error}>Não foi possível carregar. Toque para tentar novamente.</Text></Pressable>:null}
   {state.status==='ready'&&!shift?<Text style={s.muted}>Nenhum profissional confirmado agora.</Text>:null}
   {list.length>1?<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.shiftChips}>{list.map((x,i)=><Pressable key={x.key} accessibilityRole="button" accessibilityState={{selected:x===shift}} onPress={()=>{setIndex(i);setShowAll(false);setMessage('');}} style={[s.shiftChip,x===shift&&s.shiftChipOn]}><Text style={[s.shiftChipText,x===shift&&s.shiftChipTextOn]}>{shiftSubtitle(x)}</Text></Pressable>)}</ScrollView>:null}
   {shift&&c?<>
    <View style={s.counters}>
     <View style={[s.counter,{backgroundColor:'#EAF6EC'}]}><Text style={[s.counterLabel,{color:FIG.greenText}]}>Confirmados</Text><Text style={[s.counterValue,{color:'#1F7A38'}]}>{c.confirmed}</Text></View>
     <View style={[s.counter,{backgroundColor:'#ECEFFC'}]}><Text style={[s.counterLabel,{color:'#3F55C6'}]}>Check-in</Text><Text style={[s.counterValue,{color:'#2236B8'}]}>{c.checkedIn}</Text></View>
     <View style={[s.counter,{backgroundColor:'#FDEEE6'}]}><Text style={[s.counterLabel,{color:'#D2622A'}]}>Pendentes</Text><Text style={[s.counterValue,{color:'#D94F14'}]}>{c.pending}</Text></View>
    </View>
    <View style={s.sectionRow}><Text style={s.section}>Check-ins em tempo real</Text>{people.length>5?<Pressable accessibilityRole="button" onPress={()=>setShowAll(v=>!v)}><Text style={s.seeAll}>{showAll?'Ver menos':'Ver todos'}</Text></Pressable>:null}</View>
    {visible.map(p=><View key={p.id} style={s.person}>
     <View style={s.avatar}><Text style={s.avatarText}>{initials(p.professionalName)}</Text></View>
     <View style={s.personText}><Text style={s.name}>{p.professionalName}</Text>{isCheckedIn(p)?<Text style={s.checkedLine}><Text style={s.checkedWord}>Check-in</Text>{p.checkedInAt?' '+checkInTime(p.checkedInAt):''}</Text>:<Text style={s.pendingWord}>Pendente</Text>}</View>
     {isCheckedIn(p)?<View style={s.okDot}><Icon name="check" size={14} color="#FFF"/></View>:<View style={s.pendingDot}/>}
    </View>)}
    <Pressable accessibilityRole="button" disabled={sending} accessibilityState={{disabled:sending,busy:sending}} style={s.remind} onPress={()=>void remind()}><Text style={s.remindText}>{sending?'ENVIANDO…':'ENVIAR LEMBRETE'}</Text></Pressable>
   </>:null}
   {message?<Text style={s.message} accessibilityLiveRegion="polite">{message}</Text>:null}
   {state.status==='ready'&&state.done.length?<View style={s.rateBox}><Text style={s.section}>Avalie quem trabalhou</Text>
    {state.done.map(d=><View key={d.id} style={s.rateRow}><View style={s.personText}><Text style={s.name}>{d.professionalName}</Text><Text style={s.pendingWord}>{d.title}</Text></View>
     <View style={s.stars}>{[1,2,3,4,5].map(n=><Pressable key={n} accessibilityRole="button" accessibilityLabel={`${n} estrela${n>1?'s':''} para ${d.professionalName}`} disabled={!!rating} hitSlop={4} onPress={()=>void rate(d.id,n)}><Icon name="star-outline" size={24} color={FIG.star}/></Pressable>)}</View></View>)}
   </View>:null}
  </ScrollView>
  <CompanyNav current="/empresa"/>
 </SafeAreaView>;
}

const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:FIG.screen},top:{flexDirection:'row',alignItems:'center',paddingHorizontal:20,paddingTop:14,paddingBottom:8},topText:{flex:1,alignItems:'center'},topSpace:{width:26},
 topTitle:{fontSize:18,fontWeight:'800',color:FIG.ink},topSub:{fontSize:14,color:FIG.muted,marginTop:3},
 content:{paddingHorizontal:20,paddingBottom:24,gap:12},
 shiftChips:{gap:8,paddingVertical:2},shiftChip:{borderWidth:1,borderColor:FIG.border,borderRadius:18,paddingHorizontal:12,paddingVertical:6,backgroundColor:FIG.card},shiftChipOn:{borderColor:FIG.purple,backgroundColor:FIG.purpleSoft},shiftChipText:{fontSize:12,fontWeight:'700',color:FIG.text},shiftChipTextOn:{color:FIG.purple},
 counters:{flexDirection:'row',gap:10,marginTop:4},counter:{flex:1,borderRadius:14,paddingVertical:14,alignItems:'center',gap:4},counterLabel:{fontSize:12,fontWeight:'700'},counterValue:{fontSize:28,fontWeight:'800'},
 sectionRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:10},section:{fontSize:15,fontWeight:'800',color:FIG.ink},seeAll:{fontSize:14,fontWeight:'700',color:FIG.purple},
 person:{flexDirection:'row',alignItems:'center',gap:14,paddingVertical:10},avatar:{width:50,height:50,borderRadius:25,backgroundColor:FIG.purpleSoft,alignItems:'center',justifyContent:'center'},avatarText:{color:FIG.purple,fontWeight:'800',fontSize:16},
 personText:{flex:1,gap:3},name:{fontSize:15,fontWeight:'800',color:FIG.ink},checkedLine:{fontSize:14,color:FIG.text},checkedWord:{color:FIG.greenText,fontWeight:'700'},pendingWord:{fontSize:14,color:FIG.muted},
 okDot:{width:24,height:24,borderRadius:12,backgroundColor:'#2E8B3E',alignItems:'center',justifyContent:'center'},pendingDot:{width:22,height:22,borderRadius:11,backgroundColor:'#EC7A3A'},
 remind:{borderWidth:1.5,borderColor:'#B9B0EC',borderRadius:12,paddingVertical:15,alignItems:'center',marginTop:12,backgroundColor:FIG.card},remindText:{color:FIG.purple,fontWeight:'800',fontSize:15,letterSpacing:0.3},
 message:{fontSize:14,color:FIG.ink,textAlign:'center'},
 rateBox:{gap:8,marginTop:16,borderTopWidth:1,borderTopColor:FIG.border,paddingTop:14},rateRow:{flexDirection:'row',alignItems:'center',gap:8},stars:{flexDirection:'row',gap:2},
 muted:{fontSize:14,color:FIG.muted,marginTop:20,textAlign:'center'},error:{fontSize:14,color:'#B42318',textAlign:'center',marginTop:20},
});
