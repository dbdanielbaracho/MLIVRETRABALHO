import {useCallback,useRef,useState} from 'react';
import {router,useFocusEffect,useLocalSearchParams} from 'expo-router';
import {Pressable,SafeAreaView,ScrollView,Share,StyleSheet,Text,View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {FIG,Icon,type IconName} from '../components/figure';
import {authHeaders} from '../lib/session';
import {apiUrl} from '../lib/api';
import {runForSession} from '../lib/session-context';
import {loadJobs,readInterest,sendInterest,type Job} from '../lib/jobs';
import {dayWord,durationLabel,moneyShort,ratingLabel,shiftRange} from '../lib/figure-format';

type Interest='none'|'interested'|'confirmed'|'error';
type State={status:'loading'}|{status:'error'}|{status:'missing'}|{status:'ready';job:Job;interest:Interest};

// Professional › Oportunidade exactly as the master document (Figura 1, profissional › 2. Oportunidade):
// back and share, chips (day, hours, length), role, venue, place and pay, Pagamento, Sobre a empresa,
// and one action: QUERO TRABALHAR. Blocks whose data does not exist yet (photo, requirements) are not invented.
export default function Oportunidade(){
 const {id}=useLocalSearchParams<{id?:string}>();
 const insets=useSafeAreaInsets();
 const [state,setState]=useState<State>({status:'loading'}),[sending,setSending]=useState(false),[message,setMessage]=useState('');
 const generation=useRef(0);
 useFocusEffect(useCallback(()=>{
  const version=++generation.current,controller=new AbortController(),current=()=>version===generation.current&&!controller.signal.aborted;
  const timer=setTimeout(()=>{controller.abort();if(version===generation.current)setState({status:'error'});},15000);
  setState({status:'loading'});setMessage('');
  void runForSession(authHeaders,async headers=>{
   const request=(path:string,method?:'POST')=>fetch(apiUrl(path),{method,headers,signal:controller.signal});
   const jobs=await loadJobs(request);if(jobs.status!=='ready')return null;
   const job=jobs.data.find(j=>j.id===id);if(!job)return 'missing' as const;
   return {job,interest:await readInterest(request,job.id)};
  },current).then(result=>{
   clearTimeout(timer);if(!current())return;
   if(result.status!=='ready'||result.data===null)setState({status:'error'});
   else if(result.data==='missing')setState({status:'missing'});
   else setState({status:'ready',job:result.data.job,interest:result.data.interest});
  });
  return ()=>{clearTimeout(timer);controller.abort();};
 },[id]));

 async function want(){
  if(state.status!=='ready'||sending||state.interest==='interested'||state.interest==='confirmed')return;
  const job=state.job,version=generation.current,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  setSending(true);setMessage('');
  try{
   const result=await runForSession(authHeaders,headers=>sendInterest((path,method)=>fetch(apiUrl(path),{method,headers,signal:controller.signal}),job.id),()=>version===generation.current&&!controller.signal.aborted);
   if(version!==generation.current)return;
   if(result.status==='ready'&&(result.data==='interested'||result.data==='confirmed')){setState({status:'ready',job,interest:result.data});setMessage(result.data==='confirmed'?'Você já está confirmado neste trabalho.':'Interesse enviado. A empresa confirma e você recebe o aviso.');}
   else setMessage('Não foi possível enviar agora. Tente novamente.');
  }finally{clearTimeout(timer);if(version===generation.current)setSending(false);}
 }

 const back=()=>router.canGoBack()?router.back():router.replace('/profissional-inicio');
 const job=state.status==='ready'?state.job:null;
 function share(){if(!job)return;const when=job.startsAt?`${dayWord(job.startsAt,new Date())}, ${shiftRange(job.startsAt,job.endsAt)}`:'';void Share.share({message:[job.title,job.location,job.workCity,when,job.payCents!=null?moneyShort(job.payCents)+' por turno':'','Veja no app MLIVRETRABALHO.'].filter(Boolean).join('\n')});}

 const now=new Date();
 const chips:[IconName|null,string][]=job?[job.startsAt?[null,dayWord(job.startsAt,now)]:null,job.startsAt?['clock-outline',shiftRange(job.startsAt,job.endsAt)]:null,durationLabel(job.startsAt,job.endsAt)?['clock-outline',durationLabel(job.startsAt,job.endsAt)!]:null].filter((c):c is [IconName|null,string]=>!!c):[];
 const interest=state.status==='ready'?state.interest:'none';
 const label=sending?'ENVIANDO…':interest==='confirmed'?'TRABALHO CONFIRMADO':interest==='interested'?'INTERESSE ENVIADO':'QUERO TRABALHAR';

 return <SafeAreaView style={s.screen}>
  <View style={s.top}><Pressable accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12} onPress={back}><Icon name="arrow-left" size={26} color={FIG.ink}/></Pressable>{job?<Pressable accessibilityRole="button" accessibilityLabel="Compartilhar oportunidade" hitSlop={12} onPress={share}><Icon name="share-variant-outline" size={24} color={FIG.ink}/></Pressable>:null}</View>
  <ScrollView contentContainerStyle={s.content}>
   {state.status==='loading'?<Text style={s.muted}>Carregando…</Text>:null}
   {state.status==='error'?<Text style={s.error}>Não foi possível carregar esta oportunidade. Volte e tente novamente.</Text>:null}
   {state.status==='missing'?<Text style={s.muted}>Esta oportunidade não está mais aberta.</Text>:null}
   {job?<>
    {chips.length?<View style={s.chips}>{chips.map(([icon,text])=><View key={text} style={s.chip}>{icon?<Icon name={icon} size={15} color={FIG.greenText}/>:null}<Text style={s.chipText}>{text}</Text></View>)}</View>:null}
    <Text style={s.title}>{job.title}</Text>
    <View style={s.placeRow}>
     <View style={s.placeText}>{job.location?.trim()?<Text style={s.venue}>{job.location.trim()}</Text>:null}{job.workCity?.trim()?<Text style={s.place}>{job.workCity.trim()}</Text>:null}</View>
     {job.payCents!=null?<View style={s.price}><Text style={s.priceValue}>{moneyShort(job.payCents)}</Text><Text style={s.priceUnit}>por turno</Text></View>:null}
    </View>
    <View style={s.divider}/>
    <Text style={s.section}>Pagamento</Text>
    <View style={s.line}><Icon name="calendar-clock-outline" size={20} color={FIG.text}/><View><Text style={s.lineText}>Após o trabalho</Text><Text style={s.lineText}>via Pix</Text></View></View>
    <View style={s.divider}/>
    <Text style={s.section}>Sobre a empresa</Text>
    {job.companyRatingCount?<View style={s.line}><Icon name="office-building-outline" size={20} color={FIG.text}/><Text style={s.rating}>{ratingLabel(job.companyAverageRating)} </Text><Icon name="star" size={16} color={FIG.star}/><Text style={s.lineMuted}>   {job.companyRatingCount===1?'1 avaliação':job.companyRatingCount+' avaliações'}</Text></View>
     :<View style={s.line}><Icon name="office-building-outline" size={20} color={FIG.text}/><Text style={s.lineMuted}>Ainda sem avaliações</Text></View>}
    {job.companyReturnPercent!=null?<View style={s.line}><View style={s.greenDot}><Icon name="check" size={12} color="#FFF"/></View><Text style={s.lineText}><Text style={s.bold}>{job.companyReturnPercent}%</Text> voltaram a trabalhar</Text></View>:null}
    {message?<Text style={s.notice} accessibilityLiveRegion="polite">{message}</Text>:null}
   </>:null}
  </ScrollView>
  {job?<View style={[s.footer,{paddingBottom:Math.max(insets.bottom,12)}]}>
   <Pressable accessibilityRole="button" disabled={sending||interest==='interested'||interest==='confirmed'} accessibilityState={{disabled:sending||interest!=='none'&&interest!=='error',busy:sending}} onPress={()=>void want()} style={[s.button,(interest==='interested'||interest==='confirmed')&&s.buttonDone]}><Text style={s.buttonText}>{label}</Text></Pressable>
  </View>:null}
 </SafeAreaView>;
}

const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:FIG.screen},top:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',paddingHorizontal:20,paddingTop:14,paddingBottom:6},
 content:{paddingHorizontal:20,paddingBottom:24,gap:10},
 chips:{flexDirection:'row',flexWrap:'wrap',gap:8,marginTop:6},chip:{flexDirection:'row',alignItems:'center',gap:5,backgroundColor:FIG.greenBg,borderRadius:8,paddingHorizontal:10,paddingVertical:6},chipText:{fontSize:13,fontWeight:'700',color:FIG.greenText},
 title:{fontSize:18,fontWeight:'800',color:FIG.ink,marginTop:6},placeRow:{flexDirection:'row',alignItems:'flex-end',justifyContent:'space-between',gap:10},placeText:{flex:1,gap:4},
 venue:{fontSize:16,fontWeight:'600',color:FIG.ink},place:{fontSize:14,color:FIG.text},price:{alignItems:'flex-end'},priceValue:{fontSize:20,fontWeight:'800',color:FIG.purple},priceUnit:{fontSize:12,color:FIG.muted},
 divider:{height:1,backgroundColor:FIG.border,marginVertical:8},section:{fontSize:14,fontWeight:'800',color:FIG.ink},
 line:{flexDirection:'row',alignItems:'center',gap:10},lineText:{fontSize:14,color:FIG.text,lineHeight:22},lineMuted:{fontSize:14,color:FIG.muted},rating:{fontSize:14,fontWeight:'700',color:FIG.orange},bold:{fontWeight:'800',color:FIG.ink},
 greenDot:{width:18,height:18,borderRadius:9,backgroundColor:FIG.green,alignItems:'center',justifyContent:'center',marginHorizontal:1},
 notice:{backgroundColor:FIG.purpleSoft,color:FIG.purple,borderRadius:10,padding:12,fontSize:14,marginTop:8},
 footer:{paddingHorizontal:20,paddingTop:10,backgroundColor:FIG.screen},button:{backgroundColor:FIG.purple,borderRadius:12,paddingVertical:16,alignItems:'center'},buttonDone:{backgroundColor:'#8F86D9'},buttonText:{color:'#FFF',fontSize:16,fontWeight:'800',letterSpacing:0.3},
 muted:{fontSize:14,color:FIG.muted,marginTop:20},error:{fontSize:14,color:'#B42318',marginTop:20},
});
