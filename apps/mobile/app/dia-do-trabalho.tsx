import {useCallback,useRef,useState} from 'react';
import {router,useFocusEffect,useLocalSearchParams} from 'expo-router';
import {Pressable,SafeAreaView,ScrollView,StyleSheet,Text,View} from 'react-native';
import {FIG,Icon,type IconName} from '../components/figure';
import {ProfessionalNav} from '../components/ProfessionalNav';
import {authHeaders} from '../lib/session';
import {apiUrl} from '../lib/api';
import {runForSession} from '../lib/session-context';
import {loadAgenda,submitAgendaAction,type Assignment} from '../lib/agenda';
import {optionalCoordinates} from '../lib/coordinates';
import {arriveBy,clockRange} from '../lib/figure-format';

type State={status:'loading'}|{status:'error'}|{status:'missing'}|{status:'ready';work:Assignment};

// One step per state, in the order of the drawing: check-in, start, check-out, finish.
const STEP:Record<string,{banner:string;bannerIcon:IconName;question:string;questionIcon:IconName;button:string}|undefined>={
 confirmed:{banner:'Trabalho confirmado',bannerIcon:'check-circle',question:'Chegou no local?',questionIcon:'map-marker-outline',button:'FAZER CHECK-IN'},
 checked_in:{banner:'Check-in feito',bannerIcon:'check-circle',question:'Vai começar agora?',questionIcon:'play-circle-outline',button:'MARCAR INÍCIO'},
 in_progress:{banner:'Em andamento',bannerIcon:'check-circle',question:'Terminou o trabalho?',questionIcon:'flag-checkered',button:'MARCAR FINAL'},
 checked_out:{banner:'Final marcado',bannerIcon:'check-circle',question:'Tudo certo por hoje?',questionIcon:'check-all',button:'CONCLUIR TRABALHO'},
};

// Professional › Dia do trabalho exactly as the master document (Figura 1, profissional › 4. Dia do trabalho):
// "Meu trabalho", status banner, role/venue/hours, "Chegue até", one-tap action, "Após o check-in", help, bar.
export default function DiaDoTrabalho(){
 const {id}=useLocalSearchParams<{id?:string}>();
 const [state,setState]=useState<State>({status:'loading'}),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const generation=useRef(0),pending=useRef(false);
 const load=useCallback(()=>{
  const version=++generation.current,controller=new AbortController(),current=()=>version===generation.current&&!controller.signal.aborted;
  const timer=setTimeout(()=>{controller.abort();if(version===generation.current)setState({status:'error'});},15000);
  setState(previous=>previous.status==='ready'?previous:{status:'loading'});
  void runForSession(authHeaders,headers=>loadAgenda(()=>fetch(apiUrl('/assignments/mine'),{headers,signal:controller.signal}),current),current).then(result=>{
   clearTimeout(timer);if(!current())return;
   if(result.status!=='ready'||result.data.status!=='ready'){setState({status:'error'});return;}
   const work=result.data.data.find(a=>a.id===id);setState(work?{status:'ready',work}:{status:'missing'});
  });
  return ()=>{clearTimeout(timer);controller.abort();};
 },[id]);
 useFocusEffect(useCallback(()=>{const stop=load();return ()=>{++generation.current;stop();};},[load]));

 async function act(){
  if(state.status!=='ready'||pending.current)return;
  const work=state.work,step=STEP[work.status];if(!step)return;
  pending.current=true;setBusy(true);setMessage('');
  const version=generation.current,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
   const coordinates=work.status==='confirmed'||work.status==='in_progress'?await optionalCoordinates():null;
   const result=await runForSession(authHeaders,headers=>submitAgendaAction(async(path,body)=>fetch(apiUrl(path),{method:'POST',headers:{...headers,'x-tenant-id':work.tenantId,...(body!==undefined?{'content-type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:controller.signal}),work,undefined,coordinates,()=>version===generation.current&&!controller.signal.aborted),()=>version===generation.current);
   if(version!==generation.current)return;
   if(result.status==='ready'&&result.data.status==='confirmed'){
    if(result.data.endpoint==='complete'){router.replace({pathname:'/trabalho-concluido',params:{id:work.id}});return;}
    load();
   }else setMessage(result.status==='ready'&&result.data.status==='rejected'?'Esta etapa não foi aceita agora. Atualize e confira o status.':'Não foi possível confirmar agora. Tente novamente.');
  }finally{clearTimeout(timer);pending.current=false;setBusy(false);}
 }

 const back=()=>router.canGoBack()?router.back():router.replace('/trabalhos');
 const work=state.status==='ready'?state.work:null,step=work?STEP[work.status]:undefined;
 return <SafeAreaView style={s.screen}>
  <View style={s.top}><Pressable accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12} onPress={back} style={s.backButton}><Icon name="chevron-left" size={30} color={FIG.ink}/></Pressable><Text style={s.topTitle}>Meu trabalho</Text><View style={s.backButton}/></View>
  <ScrollView contentContainerStyle={s.content}>
   {state.status==='loading'?<Text style={s.muted}>Carregando…</Text>:null}
   {state.status==='error'?<Pressable accessibilityRole="button" onPress={load}><Text style={s.error}>Não foi possível carregar. Toque para tentar novamente.</Text></Pressable>:null}
   {state.status==='missing'?<Text style={s.muted}>Este trabalho não está mais na sua agenda.</Text>:null}
   {work?<>
    {step?<View style={s.banner}><Icon name={step.bannerIcon} size={18} color={FIG.greenText}/><Text style={s.bannerText}>{step.banner}</Text></View>
     :work.status==='completed'?<Pressable accessibilityRole="button" style={s.banner} onPress={()=>router.replace({pathname:'/trabalho-concluido',params:{id:work.id}})}><Icon name="check-circle" size={18} color={FIG.greenText}/><Text style={s.bannerText}>Trabalho concluído</Text></Pressable>
     :<View style={[s.banner,s.bannerGray]}><Text style={s.bannerGrayText}>{work.status==='cancelled'?'Trabalho cancelado':'Status indisponível'}</Text></View>}
    <View style={s.job}><Text style={s.jobTitle}>{work.title}</Text>{work.location?.trim()?<Text style={s.venue}>{work.location.trim()}</Text>:null}{work.startsAt?<Text style={s.hours}>{clockRange(work.startsAt,work.endsAt).replace(/ \(.*\)$/,'')}</Text>:null}</View>
    {work.startsAt&&work.status==='confirmed'?<View style={s.card}><Text style={s.cardLabel}>Chegue até</Text><Text style={s.arrive}>{arriveBy(work.startsAt)}</Text></View>:null}
    {step?<View style={s.card}>
     <View style={s.question}><Icon name={step.questionIcon} size={18} color={FIG.text}/><Text style={s.questionText}>{step.question}</Text></View>
     <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{disabled:busy,busy}} style={[s.button,busy&&s.buttonBusy]} onPress={()=>void act()}><Text style={s.buttonText}>{busy?'ENVIANDO…':step.button}</Text></Pressable>
     <Text style={s.oneTap}>Apenas 1 toque</Text>
    </View>:null}
    {message?<Text style={s.error} accessibilityLiveRegion="polite">{message}</Text>:null}
    {work.status==='confirmed'||work.status==='checked_in'?<View style={s.after}>
     <Text style={s.afterTitle}>Após o check-in</Text>
     {['Marque o início do trabalho','Trabalhe tranquilo','Marque o final quando terminar'].map(line=><Text key={line} style={s.bullet}>•  {line}</Text>)}
    </View>:null}
    <Pressable accessibilityRole="button" style={s.help} onPress={()=>router.push('/ajuda-plataforma')}>
     <Icon name="headset" size={30}/><View style={s.helpText}><Text style={s.helpTitle}>Precisa de ajuda?</Text><Text style={s.helpSub}>Fale com o suporte</Text></View>
    </Pressable>
   </>:null}
  </ScrollView>
  <ProfessionalNav current="/trabalhos"/>
 </SafeAreaView>;
}

const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:FIG.screen},top:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:12,paddingTop:14,paddingBottom:8},backButton:{width:44},topTitle:{fontSize:18,fontWeight:'800',color:FIG.ink},
 content:{paddingHorizontal:20,paddingBottom:24,gap:14},
 banner:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,backgroundColor:FIG.greenBg,borderRadius:12,paddingVertical:14},bannerText:{fontSize:15,fontWeight:'700',color:FIG.greenText},
 bannerGray:{backgroundColor:'#F1F1F5'},bannerGrayText:{fontSize:15,fontWeight:'700',color:FIG.muted},
 job:{gap:5,paddingHorizontal:4},jobTitle:{fontSize:17,fontWeight:'800',color:FIG.ink},venue:{fontSize:16,fontWeight:'700',color:FIG.ink},hours:{fontSize:15,color:FIG.text},
 card:{backgroundColor:FIG.card,borderRadius:14,borderWidth:1,borderColor:FIG.border,padding:16,gap:8},cardLabel:{fontSize:13,color:FIG.muted},arrive:{fontSize:24,fontWeight:'800',color:FIG.ink},
 question:{flexDirection:'row',alignItems:'center',gap:8},questionText:{fontSize:14,color:FIG.text},
 button:{backgroundColor:FIG.purple,borderRadius:12,paddingVertical:17,alignItems:'center',marginTop:4},buttonBusy:{opacity:0.7},buttonText:{color:'#FFF',fontSize:17,fontWeight:'800',letterSpacing:0.3},oneTap:{fontSize:13,color:FIG.purple,textAlign:'center'},
 after:{gap:8,paddingHorizontal:4,marginTop:4},afterTitle:{fontSize:13,color:FIG.muted},bullet:{fontSize:14,color:FIG.ink},
 help:{flexDirection:'row',alignItems:'center',gap:14,backgroundColor:'#F4F3FC',borderRadius:14,padding:16,marginTop:8},helpText:{flex:1,gap:3},helpTitle:{fontSize:15,fontWeight:'800',color:FIG.purple},helpSub:{fontSize:13,color:FIG.text},
 muted:{fontSize:14,color:FIG.muted,marginTop:20},error:{fontSize:14,color:'#B42318'},
});
