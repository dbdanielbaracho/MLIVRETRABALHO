import {useCallback,useRef,useState} from 'react';
import {router,useFocusEffect,useLocalSearchParams} from 'expo-router';
import {Linking,Pressable,SafeAreaView,ScrollView,StyleSheet,Text,View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {FIG,Icon} from '../components/figure';
import {authHeaders} from '../lib/session';
import {apiUrl} from '../lib/api';
import {runForSession} from '../lib/session-context';
import {readCompanyName} from '../lib/company-home';
import {arriveBy,calendarUrl,clockRange,dateWithWord,seeYou} from '../lib/figure-format';

type Work={id:string;tenantId:string;title:string;status:string;location?:string|null;workCity?:string|null;startsAt?:string|null;endsAt?:string|null};
type State={status:'loading'}|{status:'error'}|{status:'missing'}|{status:'ready';work:Work;company:string|null};
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);

// Professional › Confirmado exactly as the master document (Figura 1, profissional › 3. Confirmado):
// check mark, "Trabalho confirmado!", "Nos vemos amanhã.", job card, Data, Horário, Chegue até, Endereço,
// Adicionar ao calendário, Responsável with chat, payment note and VER DETALHES.
export default function TrabalhoConfirmado(){
 const {id}=useLocalSearchParams<{id?:string}>();
 const insets=useSafeAreaInsets();
 const [state,setState]=useState<State>({status:'loading'});
 const generation=useRef(0);
 useFocusEffect(useCallback(()=>{
  const version=++generation.current,controller=new AbortController(),current=()=>version===generation.current&&!controller.signal.aborted;
  const timer=setTimeout(()=>{controller.abort();if(version===generation.current)setState({status:'error'});},15000);
  setState({status:'loading'});
  void runForSession(authHeaders,async headers=>{
   const read=async(path:string)=>{const r=await fetch(apiUrl(path),{headers,signal:controller.signal});return r.ok?await r.json() as unknown:null;};
   const [mine,contexts]=await Promise.all([read('/assignments/mine'),read('/me/support-contexts').catch(()=>null)]);
   if(!Array.isArray(mine))return null;
   const found=mine.find(x=>record(x)&&x.id===id);
   if(!record(found)||typeof found.title!=='string'||typeof found.tenantId!=='string')return 'missing' as const;
   const work=found as unknown as Work;
   return {work,company:readCompanyName(contexts,work.tenantId)};
  },current).then(result=>{
   clearTimeout(timer);if(!current())return;
   if(result.status!=='ready'||result.data===null)setState({status:'error'});
   else if(result.data==='missing')setState({status:'missing'});
   else setState({status:'ready',...result.data});
  });
  return ()=>{clearTimeout(timer);controller.abort();};
 },[id]));

 const back=()=>router.canGoBack()?router.back():router.replace('/profissional-inicio');
 const now=new Date(),work=state.status==='ready'?state.work:null,company=state.status==='ready'?state.company:null;
 const address=work?[work.location?.trim(),work.workCity?.trim()].filter(Boolean):[];
 function addToCalendar(){if(!work?.startsAt)return;void Linking.openURL(calendarUrl({title:work.title+(work.location?' — '+work.location:''),startsAt:work.startsAt,endsAt:work.endsAt,place:address.join(', '),details:'Trabalho confirmado pelo MLIVRETRABALHO.'}));}

 return <SafeAreaView style={s.screen}>
  <View style={s.top}><Pressable accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12} onPress={back}><Icon name="arrow-left" size={26} color={FIG.ink}/></Pressable></View>
  <ScrollView contentContainerStyle={s.content}>
   {state.status==='loading'?<Text style={s.muted}>Carregando…</Text>:null}
   {state.status==='error'?<Text style={s.error}>Não foi possível carregar este trabalho. Volte e tente novamente.</Text>:null}
   {state.status==='missing'?<Text style={s.muted}>Este trabalho não está mais na sua agenda.</Text>:null}
   {work?<>
    <View style={s.hero}><View style={s.check}><Icon name="check-bold" size={34} color="#FFF"/></View>
     <Text style={s.heroTitle}>Trabalho confirmado! 🎉</Text>{work.startsAt?<Text style={s.heroText}>{seeYou(work.startsAt,now)}</Text>:null}</View>
    <View style={s.jobCard}><Text style={s.jobTitle}>{work.title}</Text>{work.location?.trim()?<Text style={s.venue}>{work.location.trim()}</Text>:null}{work.workCity?.trim()?<Text style={s.place}>{work.workCity.trim()}</Text>:null}</View>
    {work.startsAt?<>
     <View style={s.row}><Text style={s.rowLabel}>Data</Text><Text style={s.rowValue}>{dateWithWord(work.startsAt,now)}</Text></View>
     <View style={s.row}><Text style={s.rowLabel}>Horário</Text><Text style={s.rowValueStrong}>{clockRange(work.startsAt,work.endsAt)}</Text></View>
     <View style={s.row}><Text style={s.rowLabel}>Chegue até</Text><Text style={s.rowValueStrong}>{arriveBy(work.startsAt)}</Text></View>
    </>:null}
    {address.length?<View style={s.address}><Text style={s.rowLabel}>Endereço</Text>{address.map(line=><Text key={line} style={s.addressLine}>{line}</Text>)}</View>:null}
    {work.startsAt?<Pressable accessibilityRole="button" style={s.calendar} onPress={addToCalendar}><Icon name="calendar-month-outline" size={22}/><Text style={s.calendarText}>Adicionar ao calendário</Text></Pressable>:null}
    <View style={s.divider}/>
    <View style={s.owner}>
     <View style={s.avatar}><Text style={s.avatarText}>{(company??work.title).trim().charAt(0).toUpperCase()}</Text></View>
     <View style={s.ownerText}><Text style={s.ownerLabel}>Responsável</Text><Text style={s.ownerName}>{company??'Empresa'}</Text></View>
     <Pressable accessibilityRole="button" accessibilityLabel="Conversar com a empresa" style={s.chat} onPress={()=>router.push({pathname:'/conversa',params:{assignmentId:work.id,tenantId:work.tenantId}})}><Icon name="message-text-outline" size={22}/></Pressable>
    </View>
    <View style={s.divider}/>
    <View style={s.payment}><Icon name="check-circle-outline" size={24} color={FIG.greenText}/><View style={s.paymentText}><Text style={s.paymentTitle}>Pagamento após o trabalho</Text><Text style={s.paymentSub}>Você recebe via Pix depois do check-out.</Text></View></View>
   </>:null}
  </ScrollView>
  {work?<View style={[s.footer,{paddingBottom:Math.max(insets.bottom,12)}]}><Pressable accessibilityRole="button" style={s.button} onPress={()=>router.push({pathname:'/dia-do-trabalho',params:{id:work.id}})}><Text style={s.buttonText}>VER DETALHES</Text></Pressable></View>:null}
 </SafeAreaView>;
}

const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:FIG.screen},top:{paddingHorizontal:20,paddingTop:14,paddingBottom:4},content:{paddingHorizontal:20,paddingBottom:24,gap:12},
 hero:{alignItems:'center',gap:6,marginBottom:6},check:{width:64,height:64,borderRadius:32,backgroundColor:'#2E8B3E',alignItems:'center',justifyContent:'center',marginBottom:6},
 heroTitle:{fontSize:18,fontWeight:'800',color:FIG.ink},heroText:{fontSize:15,color:FIG.text},
 jobCard:{backgroundColor:'#F4F3FC',borderRadius:14,padding:16,gap:5},jobTitle:{fontSize:16,fontWeight:'800',color:FIG.ink},venue:{fontSize:15,fontWeight:'700',color:FIG.ink},place:{fontSize:14,color:FIG.text},
 row:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',paddingVertical:4},rowLabel:{fontSize:13,color:FIG.muted},rowValue:{fontSize:14,color:FIG.ink},rowValueStrong:{fontSize:15,fontWeight:'800',color:FIG.ink},
 address:{gap:4},addressLine:{fontSize:15,color:FIG.ink},
 calendar:{flexDirection:'row',alignItems:'center',gap:12,borderWidth:1,borderColor:FIG.border,borderRadius:12,paddingVertical:14,paddingHorizontal:16,backgroundColor:FIG.card},calendarText:{fontSize:15,fontWeight:'700',color:FIG.purple},
 divider:{height:1,backgroundColor:FIG.border,marginVertical:4},
 owner:{flexDirection:'row',alignItems:'center',gap:12},avatar:{width:44,height:44,borderRadius:22,backgroundColor:FIG.purpleSoft,alignItems:'center',justifyContent:'center'},avatarText:{fontSize:18,fontWeight:'800',color:FIG.purple},
 ownerText:{flex:1},ownerLabel:{fontSize:12,color:FIG.muted},ownerName:{fontSize:15,fontWeight:'800',color:FIG.ink},
 chat:{width:46,height:46,borderRadius:12,borderWidth:1,borderColor:FIG.border,backgroundColor:FIG.card,alignItems:'center',justifyContent:'center'},
 payment:{flexDirection:'row',gap:12,backgroundColor:FIG.greenBg,borderRadius:14,padding:16,alignItems:'flex-start'},paymentText:{flex:1,gap:3},paymentTitle:{fontSize:14,fontWeight:'800',color:FIG.greenText},paymentSub:{fontSize:13,color:FIG.greenText},
 footer:{paddingHorizontal:20,paddingTop:10,backgroundColor:FIG.screen},button:{backgroundColor:FIG.purple,borderRadius:12,paddingVertical:16,alignItems:'center'},buttonText:{color:'#FFF',fontSize:16,fontWeight:'800',letterSpacing:0.3},
 muted:{fontSize:14,color:FIG.muted,marginTop:20},error:{fontSize:14,color:'#B42318',marginTop:20},
});
