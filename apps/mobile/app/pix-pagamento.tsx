import {router,useFocusEffect,useLocalSearchParams} from 'expo-router';
import {useCallback,useRef,useState} from 'react';
import {Pressable,SafeAreaView,ScrollView,Share,StyleSheet,Text,View} from 'react-native';
import {authenticatedTenantHeaders} from '../lib/session';
import {apiUrl} from '../lib/api';
import {pixSettlementRequest,type PixSettlement,type PixSettlementResult} from '../lib/pix';

const money=(v:number)=>'R$ '+(v/100).toFixed(2).replace('.',',');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const single=(v:string|string[]|undefined)=>typeof v==='string'?v:undefined;
const messages:Record<Exclude<PixSettlementResult['status'],'ready'>,string>={
 not_found:'',
 key_missing:'O profissional ainda não cadastrou a chave Pix. Peça para ele cadastrar em Perfil › Chave Pix.',
 not_completed:'O Pix só pode ser gerado depois que o trabalho for concluído.',
 amount_missing:'Este trabalho não tem valor a pagar registrado.',
 not_paid:'',
 invoiced:'Este trabalho já está na fatura do Pix pela plataforma. Pague a fatura em Pagamentos › Faturas.',
 forbidden:'Somente proprietário ou administrador da empresa pode gerar e marcar pagamentos.',
 session:'Sua sessão expirou. Entre novamente.',
 unknown:'Não foi possível confirmar a operação. Toque em recarregar antes de tentar de novo.',
};

export default function PixPagamento(){
 const params=useLocalSearchParams<{assignmentId?:string|string[];title?:string|string[];professionalName?:string|string[]}>();
 const assignmentId=single(params.assignmentId),title=single(params.title),professionalName=single(params.professionalName);
 const [settlement,setSettlement]=useState<PixSettlement|null>(null),[phase,setPhase]=useState<'loading'|'ready'|'missing'|'busy'>('loading'),[notice,setNotice]=useState('');
 const generation=useRef(0),busy=useRef(false);

 const run=useCallback(async(method:'GET'|'POST',suffix:''|'/paid')=>{
  if(!assignmentId||!UUID.test(assignmentId)){setPhase('missing');setNotice('Trabalho inválido.');return;}
  const epoch=generation.current,controller=new AbortController(),current=()=>epoch===generation.current&&!controller.signal.aborted;
  const timer=setTimeout(()=>controller.abort(),15000);
  try{
   const headers=await authenticatedTenantHeaders();if(!current())return;
   if(!headers.Authorization||!headers['x-tenant-id']){setPhase('missing');setNotice(messages.session);return;}
   const result=await pixSettlementRequest(()=>fetch(apiUrl('/company/assignments/'+assignmentId+'/pix'+suffix),{method,headers,signal:controller.signal}),current);
   if(epoch!==generation.current)return;
   if(result.status==='ready'){setSettlement(result.data);setPhase('ready');setNotice(suffix==='/paid'?'Pagamento informado. O profissional vai confirmar quando o valor cair.':'');return;}
   if(result.status==='not_found'){setSettlement(null);setPhase('missing');setNotice('');return;}
   setPhase(settlement?'ready':'missing');setNotice(controller.signal.aborted?messages.unknown:messages[result.status]);
  }finally{clearTimeout(timer);}
 },[assignmentId,settlement]);

 useFocusEffect(useCallback(()=>{++generation.current;setPhase('loading');void run('GET','');return()=>{++generation.current;busy.current=false;};},[assignmentId]));

 async function act(method:'POST',suffix:''|'/paid'){
  if(busy.current)return;busy.current=true;setPhase('busy');setNotice('');
  try{await run(method,suffix);}finally{busy.current=false;}
 }

 return <SafeAreaView style={s.screen}><ScrollView contentContainerStyle={s.content}>
  <Pressable accessibilityRole="button" onPress={()=>router.back()}><Text style={s.back}>‹ Voltar</Text></Pressable>
  <Text style={s.title}>Pagar por Pix</Text>
  {title?<Text style={s.bold}>{title}</Text>:null}{professionalName?<Text style={s.meta}>Profissional: {professionalName}</Text>:null}
  <Text style={s.meta}>O pagamento vai direto da sua conta para a do profissional. A plataforma não recebe nem guarda o valor.</Text>
  {phase==='loading'?<Text style={s.meta}>Carregando…</Text>:null}
  {phase==='missing'&&!settlement?<Pressable accessibilityRole="button" onPress={()=>void act('POST','')} style={s.button}><Text style={s.buttonText}>Gerar Pix</Text></Pressable>:null}
  {settlement?<View style={s.card}>
   <Text style={s.amount}>{money(settlement.amountCents)}</Text>
   {settlement.holderName?<Text style={s.meta}>Recebedor: {settlement.holderName}</Text>:null}
   {settlement.pixKey?<Text style={s.meta}>Chave: {settlement.pixKey}</Text>:null}
   <Text style={s.label}>Pix copia e cola</Text>
   {settlement.brcode?<Text selectable style={s.code}>{settlement.brcode}</Text>:<Text style={s.meta}>Código indisponível.</Text>}
   {settlement.brcode?<Pressable accessibilityRole="button" onPress={()=>void Share.share({message:settlement.brcode??''})} style={s.secondary}><Text style={s.secondaryText}>Compartilhar / copiar código</Text></Pressable>:null}
   <Text style={s.meta}>No app do seu banco, escolha Pix › Pix copia e cola e cole o código.</Text>
   <Text style={s.bold}>{settlement.status==='confirmed'?'✓ Recebimento confirmado pelo profissional':settlement.status==='company_paid'?'Pagamento informado — aguardando confirmação do profissional':'Aguardando pagamento'}</Text>
   {settlement.status==='issued'?<Pressable accessibilityRole="button" disabled={phase==='busy'} onPress={()=>void act('POST','/paid')} style={[s.button,phase==='busy'&&s.off]}><Text style={s.buttonText}>{phase==='busy'?'Enviando…':'Marquei como pago'}</Text></Pressable>:null}
  </View>:null}
  {notice?<Text style={s.notice}>{notice}</Text>:null}
  {notice===messages.unknown?<Pressable accessibilityRole="button" onPress={()=>{setPhase('loading');void run('GET','');}}><Text style={s.link}>Recarregar</Text></Pressable>:null}
 </ScrollView></SafeAreaView>;
}

const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:'#FFF'},content:{padding:20,gap:12,paddingBottom:32},
 back:{color:'#2F55D4',fontWeight:'700'},title:{fontSize:28,fontWeight:'900',color:'#111A35'},
 bold:{fontWeight:'800',color:'#111A35'},meta:{color:'#5B6478',lineHeight:20},link:{color:'#2F55D4',fontWeight:'700'},notice:{color:'#111A35',fontWeight:'600'},
 card:{padding:16,borderRadius:14,borderWidth:1,borderColor:'#E7EAF0',gap:8},amount:{fontSize:30,fontWeight:'900',color:'#111A35'},label:{fontWeight:'800',color:'#111A35',marginTop:6},
 code:{fontFamily:'monospace',fontSize:13,padding:10,borderRadius:8,backgroundColor:'#F3F5F9',color:'#111A35'},
 button:{marginTop:6,backgroundColor:'#111A35',borderRadius:12,padding:14,alignItems:'center'},off:{opacity:.5},buttonText:{color:'#FFF',fontWeight:'800',fontSize:16},
 secondary:{borderWidth:1,borderColor:'#111A35',borderRadius:12,padding:12,alignItems:'center'},secondaryText:{color:'#111A35',fontWeight:'800'},
});
