import {useCallback,useRef,useState} from 'react';
import {router,useFocusEffect,useLocalSearchParams} from 'expo-router';
import {Pressable,SafeAreaView,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {FIG,Icon} from '../components/figure';
import {authHeaders} from '../lib/session';
import {apiUrl} from '../lib/api';
import {runForSession} from '../lib/session-context';
import {COMMENT_MAX,RATING_LABEL,submitCompanyRating,workedLabel} from '../lib/company-rating';
import {clockRange,moneyShort} from '../lib/figure-format';

type Work={id:string;tenantId:string;status:string;title:string;location?:string|null;startsAt?:string|null;endsAt?:string|null;checkedInAt?:string|null;checkedOutAt?:string|null;payCents?:number|null;companyRatingScore?:number|null};
type State={status:'loading'}|{status:'error'}|{status:'missing'}|{status:'ready';work:Work};
const MONTH=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);

// Professional › Concluído exactly as the master document (Figura 1, profissional › 5. Concluído):
// check with confetti, "Trabalho concluído!", job card with value, payment note, "Avalie a empresa"
// (5 stars, label, optional comment) and VER MEUS GANHOS.
export default function TrabalhoConcluido(){
 const {id}=useLocalSearchParams<{id?:string}>();
 const insets=useSafeAreaInsets();
 const [state,setState]=useState<State>({status:'loading'}),[score,setScore]=useState(0),[comment,setComment]=useState(''),[saving,setSaving]=useState(false),[saved,setSaved]=useState(false),[message,setMessage]=useState('');
 const generation=useRef(0);
 useFocusEffect(useCallback(()=>{
  const version=++generation.current,controller=new AbortController(),current=()=>version===generation.current&&!controller.signal.aborted;
  const timer=setTimeout(()=>{controller.abort();if(version===generation.current)setState({status:'error'});},15000);
  setState({status:'loading'});
  void runForSession(authHeaders,async headers=>{const r=await fetch(apiUrl('/assignments/mine'),{headers,signal:controller.signal});return r.ok?await r.json() as unknown:null;},current).then(result=>{
   clearTimeout(timer);if(!current())return;
   if(result.status!=='ready'||!Array.isArray(result.data)){setState({status:'error'});return;}
   const found=result.data.find(x=>record(x)&&x.id===id);
   if(!record(found)||typeof found.title!=='string'||typeof found.tenantId!=='string'){setState({status:'missing'});return;}
   const work=found as unknown as Work;setState({status:'ready',work});
   if(work.companyRatingScore){setScore(work.companyRatingScore);setSaved(true);}
  });
  return ()=>{clearTimeout(timer);controller.abort();};
 },[id]));

 async function rate(){
  if(state.status!=='ready'||saving||!score)return;
  const work=state.work,version=generation.current,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  setSaving(true);setMessage('');
  try{
   const result=await runForSession(authHeaders,headers=>submitCompanyRating((path,body)=>fetch(apiUrl(path),{method:'POST',headers:{...headers,'x-tenant-id':work.tenantId,'content-type':'application/json'},body:JSON.stringify(body),signal:controller.signal}),work.id,score,comment),()=>version===generation.current&&!controller.signal.aborted);
   if(version!==generation.current)return;
   if(result.status==='ready'&&result.data==='saved'){setSaved(true);setMessage('Avaliação enviada. Obrigado!');}
   else setMessage(result.status==='ready'&&result.data==='rejected'?'A avaliação não foi aceita. Confira o trabalho e tente de novo.':'Não foi possível enviar agora. Tente novamente.');
  }finally{clearTimeout(timer);if(version===generation.current)setSaving(false);}
 }

 const back=()=>router.canGoBack()?router.back():router.replace('/profissional-inicio');
 const work=state.status==='ready'?state.work:null;
 const when=work?.startsAt?(()=>{const d=new Date(work.startsAt);return `${d.getDate()} ${MONTH[d.getMonth()]}, ${clockRange(work.startsAt,work.endsAt).replace(/ \(.*\)$/,'')}`;})():null;
 const worked=work?workedLabel(work):null;
 const finished=work?.status==='completed';
 return <SafeAreaView style={s.screen}>
  <View style={s.top}><Pressable accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12} onPress={back}><Icon name="chevron-left" size={30} color={FIG.ink}/></Pressable></View>
  <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
   {state.status==='loading'?<Text style={s.muted}>Carregando…</Text>:null}
   {state.status==='error'?<Text style={s.error}>Não foi possível carregar este trabalho. Volte e tente novamente.</Text>:null}
   {state.status==='missing'?<Text style={s.muted}>Este trabalho não foi encontrado.</Text>:null}
   {work?<>
    <View style={s.hero}>
     {[['#7FC98B',-112,-6],['#9FD3A6',-66,-18],['#A9A3E8',-128,40],['#7FC98B',58,-20],['#F2A76B',100,-10],['#F2A76B',112,34],['#C7C3EE',80,20]].map(([color,x,y],i)=><View key={i} style={[s.confetti,{backgroundColor:color as string,transform:[{translateX:x as number},{translateY:y as number}]}]}/>)}
     <View style={s.check}><Icon name="check-bold" size={34} color="#FFF"/></View>
     <Text style={s.heroTitle}>{finished?'Trabalho concluído!':'Trabalho ainda não concluído'}</Text>
     <Text style={s.heroText}>{finished?'Obrigado pelo seu trabalho.':'Conclua o trabalho em Meu trabalho.'}</Text>
    </View>
    <View style={s.card}>
     <Text style={s.jobTitle}>{work.title}</Text>
     {work.location?.trim()?<Text style={s.venue}>{work.location.trim()}</Text>:null}
     {when?<Text style={s.when}>{when}</Text>:null}
     {worked?<Text style={s.worked}>{worked}</Text>:null}
     {work.payCents!=null?<><Text style={s.value}>{moneyShort(work.payCents)}</Text><Text style={s.valueLabel}>Valor do trabalho</Text></>:null}
    </View>
    {finished?<View style={s.payment}><Icon name="check-circle-outline" size={24} color={FIG.greenText}/><View style={s.paymentText}><Text style={s.paymentTitle}>Pagamento a receber</Text><Text style={s.paymentSub}>A empresa paga via Pix. Acompanhe em Ganhos.</Text></View></View>:null}
    {finished?<>
     <Text style={s.section}>Avalie a empresa</Text>
     <View style={s.stars} accessibilityRole="adjustable" accessibilityLabel={score?`Nota ${score} de 5`:'Escolha de 1 a 5 estrelas'}>
      {[1,2,3,4,5].map(n=><Pressable key={n} accessibilityRole="button" accessibilityLabel={`${n} estrela${n>1?'s':''}`} disabled={saving||saved} hitSlop={6} onPress={()=>setScore(n)}><Icon name={n<=score?'star':'star-outline'} size={40} color={n<=score?FIG.star:'#D5D3E0'}/></Pressable>)}
     </View>
     <Text style={s.scoreLabel}>{score?RATING_LABEL[score]:'Toque nas estrelas'}</Text>
     {!saved?<>
      <TextInput accessibilityLabel="Adicionar comentário (opcional)" placeholder="Adicionar comentário (opcional)" placeholderTextColor={FIG.muted} value={comment} onChangeText={setComment} maxLength={COMMENT_MAX} multiline style={s.comment} editable={!saving}/>
      {score?<Pressable accessibilityRole="button" disabled={saving} style={s.send} onPress={()=>void rate()}><Text style={s.sendText}>{saving?'Enviando…':'Enviar avaliação'}</Text></Pressable>:null}
     </>:null}
     {message?<Text style={saved?s.ok:s.error} accessibilityLiveRegion="polite">{message}</Text>:null}
    </>:null}
   </>:null}
  </ScrollView>
  {work?<View style={[s.footer,{paddingBottom:Math.max(insets.bottom,12)}]}><Pressable accessibilityRole="button" style={s.button} onPress={()=>router.replace('/ganhos')}><Text style={s.buttonText}>VER MEUS GANHOS</Text></Pressable></View>:null}
 </SafeAreaView>;
}

const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:FIG.screen},top:{paddingHorizontal:12,paddingTop:14},content:{paddingHorizontal:20,paddingBottom:24,gap:14},
 hero:{alignItems:'center',gap:6,paddingTop:10,marginBottom:4},confetti:{position:'absolute',top:30,width:7,height:7,borderRadius:4},
 check:{width:64,height:64,borderRadius:32,backgroundColor:'#2E8B3E',alignItems:'center',justifyContent:'center',marginBottom:10},heroTitle:{fontSize:19,fontWeight:'800',color:FIG.ink},heroText:{fontSize:15,color:FIG.text},
 card:{backgroundColor:'#F7F6FD',borderRadius:14,borderWidth:1,borderColor:FIG.border,padding:18,gap:6},jobTitle:{fontSize:16,fontWeight:'800',color:FIG.ink},venue:{fontSize:15,fontWeight:'700',color:FIG.ink},when:{fontSize:15,color:FIG.text},worked:{fontSize:13,color:FIG.muted},
 value:{fontSize:22,fontWeight:'800',color:FIG.purple,marginTop:10},valueLabel:{fontSize:13,color:FIG.muted},
 payment:{flexDirection:'row',gap:12,backgroundColor:FIG.greenBg,borderRadius:14,padding:16,alignItems:'flex-start'},paymentText:{flex:1,gap:3},paymentTitle:{fontSize:14,fontWeight:'800',color:FIG.greenText},paymentSub:{fontSize:13,color:FIG.greenText},
 section:{fontSize:14,fontWeight:'800',color:FIG.ink,marginTop:6},stars:{flexDirection:'row',justifyContent:'space-around',paddingHorizontal:8},scoreLabel:{fontSize:15,fontWeight:'700',color:FIG.ink,textAlign:'center'},
 comment:{borderWidth:1,borderColor:FIG.border,borderRadius:12,backgroundColor:FIG.card,padding:14,fontSize:14,color:FIG.ink,minHeight:52},
 send:{alignSelf:'center',paddingVertical:10,paddingHorizontal:18,borderRadius:10,backgroundColor:FIG.purpleSoft},sendText:{color:FIG.purple,fontWeight:'800',fontSize:14},
 ok:{fontSize:14,color:FIG.greenText,textAlign:'center'},
 footer:{paddingHorizontal:20,paddingTop:10,backgroundColor:FIG.screen},button:{backgroundColor:FIG.purple,borderRadius:12,paddingVertical:16,alignItems:'center'},buttonText:{color:'#FFF',fontSize:16,fontWeight:'800',letterSpacing:0.3},
 muted:{fontSize:14,color:FIG.muted,marginTop:20},error:{fontSize:14,color:'#B42318'},
});
