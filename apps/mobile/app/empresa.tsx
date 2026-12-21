import { useCallback, useRef, useState } from 'react';
import { router,useFocusEffect } from 'expo-router';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { FIG, Icon } from '../components/figure';
import { plannedShifts, publishPlan, quantityLabel, QUANTITY_MAX, QUANTITY_MIN, REPEAT_WEEKS } from '../lib/publication-plan';
import { authenticatedTenantHeaders } from '../lib/session';
import { CompanyNav } from '../components/CompanyNav';
import { apiUrl } from '../lib/api';
import { publishJob } from '../lib/company-job-publication';
import {runForSession} from '../lib/session-context';
import {sameCompanyContext} from '../lib/company-dashboard-actions';

function shiftWindow(dateText:string,startText:string,endText:string){
 const dateMatch=dateText.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/),startMatch=startText.trim().match(/^(\d{2}):(\d{2})$/),endMatch=endText.trim().match(/^(\d{2}):(\d{2})$/);
 if(!dateMatch||!startMatch||!endMatch)return null;
 const day=Number(dateMatch[1]),month=Number(dateMatch[2]),year=Number(dateMatch[3]);
 const startHour=Number(startMatch[1]),startMinute=Number(startMatch[2]),endHour=Number(endMatch[1]),endMinute=Number(endMatch[2]);
 if(month<1||month>12||day<1||day>31||startHour>23||endHour>23||startMinute>59||endMinute>59)return null;
 const starts=new Date(year,month-1,day,startHour,startMinute,0,0);
 if(starts.getFullYear()!==year||starts.getMonth()!==month-1||starts.getDate()!==day)return null;
 const ends=new Date(year,month-1,day,endHour,endMinute,0,0);
 if(ends<=starts)ends.setDate(ends.getDate()+1);
 return {startsAt:starts.toISOString(),endsAt:ends.toISOString()};
}

export default function Empresa(){
 const [title,setTitle]=useState(''),[location,setLocation]=useState(''),[workCity,setWorkCity]=useState(''),[date,setDate]=useState(''),[startTime,setStartTime]=useState(''),[endTime,setEndTime]=useState(''),[pay,setPay]=useState(''),[message,setMessage]=useState('');
 const submittingRef=useRef(false),generation=useRef(0),contextRequest=useRef(0),active=useRef(false),controllers=useRef(new Set<AbortController>()),context=useRef<Record<string,string>|null>(null),draftContext=useRef<Record<string,string>|null>(null),uncertain=useRef(false);
 const publicationController=useRef<AbortController|null>(null);
 const [contextReady,setContextReady]=useState(false);
 const [submitting,setSubmitting]=useState(false);
 const [quantity,setQuantity]=useState(1),[repeat,setRepeat]=useState(false),[cityKnown,setCityKnown]=useState(false);
 function clearDraft(){setTitle('');setLocation('');setWorkCity('');setDate('');setStartTime('');setEndTime('');setPay('');}
 async function loadContext(){
  const version=generation.current,seq=++contextRequest.current;context.current=null;setContextReady(false);
  const controller=new AbortController();controllers.current.add(controller);
  const timer=setTimeout(()=>{controller.abort();if(active.current&&version===generation.current&&seq===contextRequest.current){context.current=null;setContextReady(false);setMessage('Não foi possível verificar a empresa a tempo. Atualize antes de publicar.');}},15000);
  try{
   const headers=await authenticatedTenantHeaders();if(controller.signal.aborted||!active.current||version!==generation.current||seq!==contextRequest.current)return;
   if(!sameCompanyContext(headers,headers)){setMessage('Não foi possível identificar a empresa ativa. Atualize antes de publicar.');return;}
   if(draftContext.current&&!sameCompanyContext(headers,draftContext.current)){clearDraft();uncertain.current=false;}
   draftContext.current={...headers};context.current={...headers};setContextReady(true);setMessage(uncertain.current?'Publicação anterior sem confirmação. Confira o Planejamento antes de tentar novamente.':'');
  }catch{if(!controller.signal.aborted&&active.current&&version===generation.current&&seq===contextRequest.current)setMessage('Não foi possível verificar a empresa. Atualize antes de publicar.');}
  finally{clearTimeout(timer);controllers.current.delete(controller);}
 }
 useFocusEffect(useCallback(()=>{active.current=true;++generation.current;void loadContext();return()=>{active.current=false;++generation.current;++contextRequest.current;for(const c of controllers.current)c.abort();controllers.current.clear();context.current=null;setContextReady(false);submittingRef.current=false;setSubmitting(false);};},[]));
 async function create(){
  const displayed=context.current,version=generation.current;
  if(submittingRef.current||!contextReady||!displayed||!active.current)return;
  if(uncertain.current){setMessage('Há uma publicação anterior sem confirmação. Confira o Planejamento. Um novo envio não foi autorizado.');return;}
  const window=shiftWindow(date,startTime,endTime);
  if(!title.trim()||!workCity.trim()||!window){setMessage('Informe função, cidade, data e horários válidos.');return;}
  const payText=pay.trim();
  if(!/^\d+(?:[,.]\d{1,2})?$/.test(payText)){setMessage('Informe um valor em reais com até duas casas decimais.');return;}
  const amount=Number(payText.replace(',','.'));
  if(!Number.isFinite(amount)||amount<0||!Number.isSafeInteger(Math.round(amount*100))){setMessage('Informe um valor válido.');return;}
  submittingRef.current=true;
  setSubmitting(true);
  setMessage('');
  const controller=new AbortController();controllers.current.add(controller);publicationController.current=controller;
  const current=()=>active.current&&version===generation.current&&publicationController.current===controller;
  const timer=setTimeout(()=>{controller.abort();if(current()){submittingRef.current=false;setSubmitting(false);context.current=null;setContextReady(false);setMessage(uncertain.current?'A publicação não foi confirmada em 15 segundos. Confira o Planejamento antes de qualquer novo envio. Seus dados foram mantidos.':'Não foi possível verificar sua sessão em 15 segundos. Nenhuma publicação foi enviada. Atualize a empresa antes de tentar novamente.');}},15000);
  try {
   const body={title,location,workCity,...window,payCents:Math.round(amount*100)};
   // Quantidade and Repete este trabalho: one job per position, one by one, stopping at the first unconfirmed answer.
   const shifts=plannedShifts(window,quantity,repeat);
   const result=await runForSession(authenticatedTenantHeaders,headers=>{uncertain.current=true;return publishPlan(shift=>publishJob(payload=>fetch(apiUrl('/company/jobs'),{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(payload),signal:controller.signal}),{...body,...shift}),shifts);},()=>current()&&!controller.signal.aborted,displayed.Authorization,displayed['x-tenant-id']);
   if(!current()||controller.signal.aborted)return;
   if(result.status!=='ready'){context.current=null;setContextReady(false);setMessage('A publicação não foi confirmada na empresa ou sessão atual. Atualize a empresa e confira o Planejamento antes de tentar novamente.');return;}
   setMessage(result.data.status==='created'?(result.data.total===1?'Trabalho publicado.':result.data.total+' vagas publicadas.'):result.data.status==='rejected'?'Não foi possível publicar. Seus dados foram mantidos.':result.data.status==='partial'?`Foram publicadas ${result.data.published} de ${result.data.total} vagas. Confira o Planejamento antes de publicar o restante.`:'O resultado da publicação não foi confirmado. Confira seus trabalhos no Planejamento antes de tentar novamente.');
   uncertain.current=result.data.status==='unknown';if(result.data.status==='created'){clearDraft();setQuantity(1);setRepeat(false);}
  } finally {clearTimeout(timer);controllers.current.delete(controller);if(current()){publicationController.current=null;submittingRef.current=false;setSubmitting(false);}}

 }
 const editable=!submitting&&contextReady;
 // Company › Publicar trabalho exactly as the master document (Figura 1, empresa › 2. Criar trabalho).
 return <SafeAreaView style={s.screen}><ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
  <View style={s.header}><Pressable accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12} onPress={()=>router.canGoBack()?router.back():router.replace('/empresa-inicio')}><Icon name="arrow-left" size={26} color={FIG.ink}/></Pressable><Text style={s.headerTitle}>Publicar trabalho</Text><View style={s.headerSpace}/></View>
  {!contextReady?<Pressable accessibilityRole="button" disabled={submitting} onPress={()=>void loadContext()}><Text style={s.hint}>Atualizar empresa ativa</Text></Pressable>:null}
  <CityMemory onCity={city=>{setCityKnown(true);setWorkCity(previous=>previous||city);}}/>
  <View style={s.field}><Text style={s.label}>Função</Text><TextInput style={s.value} editable={editable} placeholder="Ex.: Garçom" placeholderTextColor={FIG.muted} accessibilityLabel="Título do trabalho" value={title} onChangeText={setTitle}/></View>
  <View style={s.field}><Text style={s.label}>Data</Text><View style={s.inline}><TextInput style={[s.value,s.grow]} editable={editable} placeholder="DD/MM/AAAA" placeholderTextColor={FIG.muted} accessibilityLabel="Data do trabalho no formato dia mês ano" keyboardType="number-pad" maxLength={10} value={date} onChangeText={text=>setDate(maskDate(text))}/><Icon name="calendar-month-outline" size={24}/></View></View>
  <View style={s.field}><Text style={s.label}>Horário</Text><View style={s.inline}><TextInput style={s.time} editable={editable} placeholder="18:00" placeholderTextColor={FIG.muted} accessibilityLabel="Horário de início" keyboardType="number-pad" maxLength={5} value={startTime} onChangeText={text=>setStartTime(maskTime(text))}/><Text style={s.dash}>-</Text><TextInput style={[s.time,s.grow]} editable={editable} placeholder="01:00" placeholderTextColor={FIG.muted} accessibilityLabel="Horário de término" keyboardType="number-pad" maxLength={5} value={endTime} onChangeText={text=>setEndTime(maskTime(text))}/><Icon name="chevron-down" size={22} color={FIG.muted}/></View></View>
  <View style={s.field}><Text style={s.label}>Quantidade</Text><View style={s.inline}><Text style={[s.value,s.grow]}>{quantityLabel(quantity)}</Text>
   <Pressable accessibilityRole="button" accessibilityLabel="Menos um profissional" disabled={!editable||quantity<=QUANTITY_MIN} hitSlop={10} onPress={()=>setQuantity(q=>Math.max(QUANTITY_MIN,q-1))} style={s.step}><Icon name="minus" size={22} color={quantity<=QUANTITY_MIN?'#C9C7D6':FIG.text}/></Pressable>
   <Pressable accessibilityRole="button" accessibilityLabel="Mais um profissional" disabled={!editable||quantity>=QUANTITY_MAX} hitSlop={10} onPress={()=>setQuantity(q=>Math.min(QUANTITY_MAX,q+1))} style={s.step}><Icon name="plus" size={22} color={FIG.text}/></Pressable></View></View>
  <View style={s.field}><Text style={s.label}>Local</Text><TextInput style={s.value} editable={editable} placeholder="Ex.: Hotel Blue Tree" placeholderTextColor={FIG.muted} accessibilityLabel="Local do trabalho" value={location} onChangeText={setLocation}/>
   {cityKnown&&workCity.trim()?<Pressable accessibilityRole="button" accessibilityLabel={'Cidade: '+workCity+'. Alterar'} onPress={()=>setCityKnown(false)}><Text style={s.city}>{workCity} · alterar</Text></Pressable>
    :<TextInput style={s.cityInput} editable={editable} placeholder="Cidade (ex.: São Paulo)" placeholderTextColor={FIG.muted} accessibilityLabel="Cidade do trabalho" value={workCity} onChangeText={setWorkCity}/>}</View>
  <View style={s.field}><Text style={s.label}>Valor por profissional</Text><View style={s.inline}><Text style={s.value}>R$ </Text><TextInput style={[s.value,s.grow]} editable={editable} placeholder="280,00" placeholderTextColor={FIG.muted} accessibilityLabel="Valor do trabalho em reais" keyboardType="decimal-pad" value={pay} onChangeText={setPay}/></View></View>
  <View style={s.repeat}><View style={s.grow}><Text style={s.repeatLabel}>Repete este trabalho</Text>{repeat?<Text style={s.repeatHint}>Toda semana, nas próximas {REPEAT_WEEKS} semanas</Text>:null}</View><Switch accessibilityLabel="Repete este trabalho" disabled={!editable} value={repeat} onValueChange={setRepeat} trackColor={{true:FIG.purple,false:'#D9D7E3'}} thumbColor="#FFF"/></View>
  <Pressable style={[s.button,(!contextReady||submitting)&&s.buttonOff]} disabled={submitting||!contextReady} accessibilityRole="button" accessibilityState={{disabled:submitting||!contextReady,busy:submitting}} onPress={()=>void create()}><Text style={s.buttonText}>{submitting?'PUBLICANDO...':'PUBLICAR TRABALHO'}</Text></Pressable>
  {quantity*(repeat?REPEAT_WEEKS:1)>1&&!submitting?<Text style={s.total}>Serão publicadas {quantity*(repeat?REPEAT_WEEKS:1)} vagas.</Text>:null}
  {message?<Text style={s.message} accessibilityLiveRegion="polite">{message}</Text>:null}
  <View style={s.smart}><Icon name="shield-star-outline" size={34}/><View style={s.grow}><Text style={s.smartTitle}>Publicação inteligente</Text><Text style={s.smartText}>Profissionais da função veem este trabalho primeiro.</Text></View></View>
  <Pressable accessibilityRole="button" disabled={submitting} onPress={()=>router.push('/planejamento')}><Text style={s.hint}>Conferir trabalhos no Planejamento</Text></Pressable>
 </ScrollView><CompanyNav current="/empresa"/></SafeAreaView>}

/** "23052025" → "23/05/2025". */
function maskDate(text:string){const d=text.replace(/\D/g,'').slice(0,8);return d.length>4?`${d.slice(0,2)}/${d.slice(2,4)}/${d.slice(4)}`:d.length>2?`${d.slice(0,2)}/${d.slice(2)}`:d;}
/** "1800" → "18:00". */
function maskTime(text:string){const d=text.replace(/\D/g,'').slice(0,4);return d.length>2?`${d.slice(0,2)}:${d.slice(2)}`:d;}

/** Reuses the city of the company's latest job, so the form keeps only the fields of the drawing. */
function CityMemory({onCity}:{onCity:(city:string)=>void}){
 useFocusEffect(useCallback(()=>{
  let live=true;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  void (async()=>{try{const headers=await authenticatedTenantHeaders();if(!headers.Authorization||!headers['x-tenant-id'])return;const r=await fetch(apiUrl('/company/jobs'),{headers,signal:controller.signal});const rows:unknown=r.ok?await r.json():null;
   const city=Array.isArray(rows)?rows.map(x=>x&&typeof x==='object'?(x as {workCity?:unknown}).workCity:null).find((c):c is string=>typeof c==='string'&&!!c.trim()):undefined;if(live&&city)onCity(city.trim());}catch{/* the city field stays visible */}finally{clearTimeout(timer);}})();
  return ()=>{live=false;clearTimeout(timer);controller.abort();};
 },[onCity]));
 return null;
}

const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:FIG.screen},content:{paddingHorizontal:20,paddingTop:14,paddingBottom:24,gap:4},
 header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:10},headerTitle:{fontSize:18,fontWeight:'800',color:FIG.ink},headerSpace:{width:26},
 field:{borderBottomWidth:1,borderBottomColor:FIG.border,paddingTop:14,paddingBottom:10,gap:4},label:{fontSize:13,color:FIG.muted},
 value:{fontSize:17,fontWeight:'700',color:FIG.ink,paddingVertical:2},inline:{flexDirection:'row',alignItems:'center',gap:8},grow:{flex:1},
 time:{fontSize:17,fontWeight:'700',color:FIG.ink,minWidth:58,paddingVertical:2},dash:{fontSize:17,fontWeight:'700',color:FIG.ink},
 step:{width:40,height:36,alignItems:'center',justifyContent:'center'},
 city:{fontSize:13,color:FIG.purple,fontWeight:'600'},cityInput:{fontSize:14,color:FIG.ink,paddingVertical:2},
 repeat:{flexDirection:'row',alignItems:'center',paddingVertical:16},repeatLabel:{fontSize:15,color:FIG.text},repeatHint:{fontSize:12,color:FIG.purple,marginTop:2},
 button:{backgroundColor:FIG.purple,borderRadius:12,paddingVertical:16,alignItems:'center',marginTop:6},buttonOff:{opacity:0.6},buttonText:{color:'#FFF',fontSize:16,fontWeight:'800',letterSpacing:0.3},
 total:{fontSize:13,color:FIG.muted,textAlign:'center',marginTop:6},message:{fontSize:14,color:FIG.ink,textAlign:'center',marginTop:8},
 smart:{flexDirection:'row',alignItems:'center',gap:14,marginTop:18,paddingHorizontal:6},smartTitle:{fontSize:14,fontWeight:'800',color:FIG.ink},smartText:{fontSize:13,color:FIG.text,marginTop:2},
 hint:{fontSize:13,color:FIG.muted,textAlign:'center',marginTop:14},
});
