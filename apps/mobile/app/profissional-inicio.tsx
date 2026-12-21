import { useCallback, useState } from 'react';
import { Link, useFocusEffect } from 'expo-router';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ProfessionalNav } from '../components/ProfessionalNav';
import { FIG, Icon, NotificationBell } from '../components/figure';
import { moneyFull, moneyShort, nextJobChip, opportunityWhen, ratingLabel, todayTitle, weekEarnings } from '../lib/figure-format';
import { authHeaders } from '../lib/session';
import { apiUrl } from '../lib/api';
import {runForSession} from '../lib/session-context';
import { loadHomeCards,loadingHomeCards } from '../lib/home-cards';
import { opportunitiesNotScheduled, loadProfessionalHome, loadingHome, nextAssignment } from '../lib/professional-home';

// Professional › Início exactly as the master document (Figura 1, profissional › 1. Início):
// greeting and date, Próximo trabalho, Oportunidades para você, 3 indicators, Ganhos desta semana, bar.
export default function ProfissionalInicio(){
 const [data,setData]=useState(loadingHome),[cards,setCards]=useState(loadingHomeCards),[retry,setRetry]=useState(0),[hidden,setHidden]=useState<string[]>([]);
 useFocusEffect(useCallback(()=>{
  let active=true;
  const controller=new AbortController();
  const timeout=setTimeout(()=>{controller.abort();if(active){setData({profile:{status:'error'},assignments:{status:'error'},earnings:{status:'error'},availability:{status:'error'}});setCards({opportunities:{status:'error'},passport:{status:'error'}});}},15000);
  setData(loadingHome());setCards(loadingHomeCards());
  void runForSession(authHeaders,headers=>{const request=async(path:string)=>fetch(apiUrl(path),{headers,signal:controller.signal});return Promise.all([loadProfessionalHome(request),loadHomeCards(request)]);},()=>active&&!controller.signal.aborted).then(result=>{
   clearTimeout(timeout);if(!active||controller.signal.aborted)return;
   if(result.status==='ready'){setData(result.data[0]);setCards(result.data[1]);}
   else{setData({profile:{status:'error'},assignments:{status:'error'},earnings:{status:'error'},availability:{status:'error'}});setCards({opportunities:{status:'error'},passport:{status:'error'}});}
  });
  return ()=>{active=false;clearTimeout(timeout);controller.abort();};
 },[retry]));
 const now=new Date();
 const name=data.profile.status==='ready'?data.profile.data?.displayName?.trim().split(/\s+/)[0]:'';
 const next=data.assignments.status==='ready'?nextAssignment(data.assignments.data,now):null;
 const failed=[...Object.values(data),...Object.values(cards)].some(section=>section.status==='error');
 const opportunity=cards.opportunities.status==='ready'?opportunitiesNotScheduled(cards.opportunities.data,data.assignments.status==='ready'?data.assignments.data:[]).filter(job=>!hidden.includes(job.id))[0]??null:null;
 const passport=cards.passport.status==='ready'?cards.passport.data:null;
 const week=data.earnings.status==='ready'?weekEarnings(data.earnings.data,now):null;
 const chip=next?nextJobChip(next.startsAt,now):null;
 return <SafeAreaView style={s.screen}><ScrollView contentContainerStyle={s.content}>
 <View style={s.header}><View style={s.headerText}><Text style={s.greeting}>{name?'Olá, '+name+'! 👋':'Olá! 👋'}</Text><Text style={s.date}>{todayTitle(now)}</Text></View><NotificationBell href="/notificacoes" headers={authHeaders}/></View>
 {failed&&<Pressable accessibilityRole="button" onPress={()=>setRetry(value=>value+1)} accessibilityLiveRegion="polite"><Text style={s.error}>Alguns dados não puderam ser carregados. Toque para tentar novamente.</Text></Pressable>}

 <Text style={s.section}>Próximo trabalho</Text>
 {data.assignments.status==='ready'?<Link href={next?{pathname:next.status==='confirmed'?'/trabalho-confirmado':'/dia-do-trabalho',params:{id:next.id}}:'/agenda'} asChild><Pressable style={s.card} accessibilityRole="button" accessibilityLabel={next?'Abrir próximo trabalho: '+next.title:'Abrir agenda'}>
  {next?<>
   {chip?<View style={s.chip}><Text style={s.chipText}>{chip}</Text></View>:null}
   <Text style={s.jobTitle}>{next.title}</Text>
   {next.location?.trim()?<Text style={s.venue}>{next.location.trim()}</Text>:null}
   {next.workCity?.trim()?<Text style={s.place}>{next.workCity.trim()}</Text>:null}
   {next.payCents!=null?<View style={s.price}><Text style={s.priceValue}>{moneyShort(next.payCents)}</Text><Text style={s.priceUnit}>por turno</Text></View>:null}
  </>:<><Text style={s.jobTitle}>Nenhum trabalho agendado</Text><Text style={s.place}>Quando uma empresa confirmar você, ele aparece aqui.</Text></>}
 </Pressable></Link>:<View style={s.card}><Text style={data.assignments.status==='error'?s.error:s.place}>{data.assignments.status==='loading'?'Carregando…':'Não foi possível carregar seu próximo trabalho.'}</Text></View>}

 <View style={s.sectionRow}><Text style={s.section}>Oportunidades para você</Text><Link href="/trabalhos" style={s.seeAll}>Ver todas</Link></View>
 {cards.opportunities.status==='ready'?opportunity?<Link href={{pathname:'/oportunidade',params:{id:opportunity.id}}} asChild><Pressable style={s.card} accessibilityRole="button" accessibilityLabel={'Ver oportunidade: '+opportunity.title}>
   <View style={s.oppTop}><Text style={s.oppWhen}>{opportunityWhen(opportunity.startsAt,opportunity.endsAt,now)??'Data a confirmar'}</Text><Pressable accessibilityRole="button" accessibilityLabel="Ocultar esta oportunidade" hitSlop={10} onPress={()=>setHidden(list=>[...list,opportunity.id])}><Icon name="close" size={16} color={FIG.muted}/></Pressable></View>
   <Text style={s.jobTitle}>{opportunity.title}</Text>
   {opportunity.location?.trim()?<Text style={s.venue}>{opportunity.location.trim()}</Text>:null}
   {opportunity.workCity?.trim()?<Text style={s.place}>{opportunity.workCity.trim()}</Text>:null}
   {opportunity.payCents!=null?<View style={s.price}><Text style={s.priceValue}>{moneyShort(opportunity.payCents)}</Text><Text style={s.priceUnit}>por turno</Text></View>:null}
  </Pressable></Link>:<View style={s.card}><Text style={s.jobTitle}>Nenhuma oportunidade agora</Text><Text style={s.place}>Novos trabalhos aparecem aqui.</Text></View>
  :<View style={s.card}><Text style={cards.opportunities.status==='error'?s.error:s.place}>{cards.opportunities.status==='loading'?'Carregando…':'Não foi possível carregar oportunidades.'}</Text></View>}

 <Link href="/perfil" asChild><Pressable style={s.stats} accessibilityRole="button" accessibilityLabel="Abrir Work Passport">
  <View style={s.stat}><Icon name="shield-account-outline" size={24} color={FIG.muted}/><Text style={s.statTitle}>Work Passport</Text><Text style={s.statSub}>{passport?(passport.completedWorkCount===1?'1 trabalho':passport.completedWorkCount+' trabalhos'):cards.passport.status==='loading'?'…':'—'}</Text></View>
  <View style={s.stat}><View style={[s.statIcon,{backgroundColor:FIG.starBg}]}><Icon name="star-outline" size={18} color={FIG.star}/></View><Text style={[s.statValue,{color:FIG.orange}]}>{ratingLabel(passport?.averageRating)}</Text><Text style={s.statSub}>{passport?(passport.ratingCount===1?'1 avaliação':passport.ratingCount+' avaliações'):'—'}</Text></View>
  <View style={s.stat}><View style={[s.statIcon,{backgroundColor:FIG.greenBg}]}><Icon name="leaf" size={16} color={FIG.green}/></View><Text style={s.statValue}>{passport?.rehirePercent!=null?passport.rehirePercent+'%':'—'}</Text><Text style={s.statSub}>Voltaram a te chamar</Text></View>
 </Pressable></Link>

 <Link href="/ganhos" asChild><Pressable style={s.earnings} accessibilityRole="button" accessibilityLabel="Abrir ganhos">
  <View style={s.earningsText}><Text style={s.earningsLabel}>Ganhos desta semana</Text><Text style={s.earningsValue}>{week?moneyFull(week.totalCents):data.earnings.status==='loading'?'Carregando…':'—'}</Text><Text style={s.earningsLabel}>{week&&week.totalCents>0&&week.receivableCents===0?'Recebido':'A receber'}</Text></View>
  <Icon name="chevron-right" size={26} color="#FFF"/>
 </Pressable></Link>
 </ScrollView><ProfessionalNav/></SafeAreaView>
}
const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:FIG.screen},content:{paddingHorizontal:20,paddingTop:18,paddingBottom:20,gap:12},
 header:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',marginBottom:6},headerText:{flex:1},
 greeting:{fontSize:24,fontWeight:'800',color:FIG.ink},date:{fontSize:15,color:FIG.text,marginTop:4},
 section:{fontSize:14,fontWeight:'800',color:FIG.ink,marginTop:6},sectionRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},seeAll:{fontSize:14,fontWeight:'700',color:FIG.purple,marginTop:6},
 card:{backgroundColor:FIG.card,borderRadius:14,borderWidth:1,borderColor:FIG.border,padding:16,gap:4,shadowColor:'#1B1A4A',shadowOpacity:0.05,shadowRadius:8,shadowOffset:{width:0,height:2},elevation:1},
 chip:{alignSelf:'flex-start',backgroundColor:FIG.greenBg,borderRadius:6,paddingHorizontal:8,paddingVertical:3,marginBottom:6},chipText:{fontSize:12,fontWeight:'700',color:FIG.greenText},
 jobTitle:{fontSize:16,fontWeight:'800',color:FIG.ink},venue:{fontSize:15,fontWeight:'600',color:FIG.ink},place:{fontSize:13,color:FIG.muted},
 price:{alignSelf:'flex-end',alignItems:'flex-end',marginTop:2},priceValue:{fontSize:18,fontWeight:'800',color:FIG.purple},priceUnit:{fontSize:11,color:FIG.muted},
 oppTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:2},oppWhen:{fontSize:12,color:FIG.muted},
 stats:{flexDirection:'row',gap:8},stat:{flex:1,alignItems:'center',backgroundColor:FIG.card,borderRadius:12,borderWidth:1,borderColor:FIG.border,paddingVertical:12,paddingHorizontal:6,gap:3},
 statIcon:{width:28,height:28,borderRadius:14,alignItems:'center',justifyContent:'center'},statTitle:{fontSize:11,fontWeight:'800',color:FIG.ink,textAlign:'center'},statValue:{fontSize:15,fontWeight:'800',color:FIG.ink},statSub:{fontSize:11,color:FIG.muted,textAlign:'center'},
 earnings:{flexDirection:'row',alignItems:'center',backgroundColor:FIG.purple,borderRadius:14,paddingVertical:16,paddingHorizontal:18,marginTop:4},earningsText:{flex:1,gap:3},
 earningsLabel:{color:'#E6E3FA',fontSize:12,fontWeight:'600'},earningsValue:{color:'#FFF',fontSize:22,fontWeight:'800'},
 error:{color:'#B42318',fontSize:13},
});
