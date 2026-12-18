import {router,useFocusEffect} from 'expo-router';
import {useCallback,useRef,useState} from 'react';
import {Pressable,SafeAreaView,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import {authenticatedTenantHeaders} from '../lib/session';
import {apiUrl} from '../lib/api';
import {billingProfileDraft,formatDocument,readBillingProfile,type BillingProfile} from '../lib/invoices';

type Phase='loading'|'ready'|'error'|'forbidden'|'session'|'saving';

// Company billing data used on the Pix invoice issued through the platform.
export default function DadosCobranca(){
 const [phase,setPhase]=useState<Phase>('loading'),[saved,setSaved]=useState<BillingProfile|null>(null),[notice,setNotice]=useState('');
 const [legalName,setLegalName]=useState(''),[document,setDocument]=useState(''),[email,setEmail]=useState('');
 const generation=useRef(0),writing=useRef(false),dirty=useRef(false);

 const load=useCallback(async()=>{
  const epoch=++generation.current,controller=new AbortController(),current=()=>epoch===generation.current&&!controller.signal.aborted;
  const timer=setTimeout(()=>{controller.abort();if(epoch===generation.current)setPhase('error');},15000);setPhase('loading');
  try{
   const headers=await authenticatedTenantHeaders();if(!current())return;
   if(!headers.Authorization||!headers['x-tenant-id']){setPhase('session');return;}
   const response=await fetch(apiUrl('/company/billing-profile'),{headers,signal:controller.signal});const value:unknown=await response.json();if(!current())return;
   if(response.status===401){setPhase('session');return;}
   if(response.status===403){setPhase('forbidden');return;}
   const data=readBillingProfile(value);if(!response.ok||!data)throw Error('billing_profile_unavailable');
   setSaved(data);if(!dirty.current&&data.configured){setLegalName(data.legalName??'');setDocument(formatDocument(data.document??''));setEmail(data.email??'');}
   setPhase('ready');
  }catch{if(epoch===generation.current&&!controller.signal.aborted)setPhase('error');}
  finally{clearTimeout(timer);}
 },[]);
 useFocusEffect(useCallback(()=>{void load();return()=>{++generation.current;writing.current=false;};},[load]));

 async function save(){
  if(writing.current||phase!=='ready'||!saved)return;
  const input=billingProfileDraft(legalName,document,email,saved.revision);
  if(!input){setNotice('Confira a razão social, o CNPJ ou CPF (com dígitos verificadores) e o e-mail.');return;}
  writing.current=true;setPhase('saving');setNotice('');
  const epoch=++generation.current,controller=new AbortController(),current=()=>epoch===generation.current&&!controller.signal.aborted;
  const timer=setTimeout(()=>{controller.abort();if(epoch===generation.current){setPhase('ready');setNotice('O prazo de 15 segundos terminou. Recarregue antes de tentar de novo.');}},15000);
  try{
   const headers=await authenticatedTenantHeaders();if(!current())return;
   const response=await fetch(apiUrl('/company/billing-profile'),{method:'PUT',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(input),signal:controller.signal});
   const value:unknown=await response.json();if(!current())return;
   const data=response.status===200?readBillingProfile(value):null;
   if(data&&data.configured&&data.revision===input.expectedRevision+1){dirty.current=false;setSaved(data);setDocument(formatDocument(data.document??''));setPhase('ready');setNotice('Dados de cobrança salvos.');}
   else if(response.status===409){setPhase('ready');setNotice('Os dados foram alterados por outra pessoa. Recarregue antes de salvar.');}
   else if(response.status===400){setPhase('ready');setNotice('Os dados foram recusados. Confira o CNPJ ou CPF.');}
   else if(response.status===401){setPhase('session');}
   else if(response.status===403){setPhase('forbidden');}
   else{setPhase('ready');setNotice('Não foi possível confirmar a gravação. Recarregue para ver os dados salvos.');}
  }catch{if(epoch===generation.current&&!controller.signal.aborted){setPhase('ready');setNotice('Não foi possível salvar agora. Tente novamente.');}}
  finally{clearTimeout(timer);writing.current=false;}
 }
 const edit=(fn:()=>void)=>{dirty.current=true;fn();};

 return <SafeAreaView style={s.screen}><ScrollView contentContainerStyle={s.content}>
  <Pressable accessibilityRole="button" onPress={()=>router.canGoBack()?router.back():router.replace('/empresa-conta')}><Text style={s.back}>‹ Voltar</Text></Pressable>
  <Text style={s.title}>Dados de cobrança</Text>
  <Text style={s.meta}>Usados na fatura quando você paga pelo Pix da plataforma. O Pix direto ao profissional não precisa destes dados.</Text>
  {phase==='loading'?<Text style={s.meta}>Carregando…</Text>:null}
  {phase==='error'?<Pressable accessibilityRole="button" onPress={()=>void load()}><Text style={s.link}>Não foi possível carregar. Toque para tentar novamente.</Text></Pressable>:null}
  {phase==='session'?<Pressable accessibilityRole="button" onPress={()=>router.replace('/entrar')}><Text style={s.link}>Entre novamente para continuar.</Text></Pressable>:null}
  {phase==='forbidden'?<Text style={s.meta}>Somente proprietário ou administrador da empresa pode alterar os dados de cobrança.</Text>:null}
  {phase==='ready'||phase==='saving'?<View style={s.card}>
   <Text style={s.label}>Razão social</Text>
   <TextInput value={legalName} onChangeText={v=>edit(()=>setLegalName(v))} placeholder="Como no cartão CNPJ" style={s.input} maxLength={120}/>
   <Text style={s.label}>CNPJ (ou CPF)</Text>
   <TextInput value={document} onChangeText={v=>edit(()=>setDocument(v))} placeholder="00.000.000/0000-00" keyboardType="number-pad" style={s.input} maxLength={18}/>
   <Text style={s.label}>E-mail financeiro (opcional)</Text>
   <TextInput value={email} onChangeText={v=>edit(()=>setEmail(v))} placeholder="financeiro@empresa.com.br" autoCapitalize="none" keyboardType="email-address" style={s.input} maxLength={254}/>
   <Pressable accessibilityRole="button" disabled={phase!=='ready'} onPress={()=>void save()} style={[s.button,phase!=='ready'&&s.buttonOff]}><Text style={s.buttonText}>{phase==='saving'?'Salvando…':'SALVAR'}</Text></Pressable>
  </View>:null}
  {notice?<Text style={s.notice} accessibilityLiveRegion="polite">{notice}</Text>:null}
 </ScrollView></SafeAreaView>;
}

const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:'#FFF'},content:{padding:20,gap:12,paddingBottom:32},
 back:{color:'#651FFF',fontWeight:'700'},title:{fontSize:26,fontWeight:'900',color:'#111A35'},
 meta:{color:'#5B6478',lineHeight:20},link:{color:'#651FFF',fontWeight:'700'},notice:{color:'#111A35',fontWeight:'600'},
 card:{padding:16,borderRadius:14,borderWidth:1,borderColor:'#E7EAF0',gap:8},label:{fontWeight:'800',color:'#111A35',marginTop:6},
 input:{borderWidth:1,borderColor:'#C9D0DD',borderRadius:10,padding:12,fontSize:16},
 button:{marginTop:10,backgroundColor:'#651FFF',borderRadius:10,padding:14,alignItems:'center'},buttonOff:{opacity:.5},buttonText:{color:'#FFF',fontWeight:'900',fontSize:15},
});
