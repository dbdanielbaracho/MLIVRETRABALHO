import {useCallback,useRef,useState} from 'react';
import {router,useFocusEffect} from 'expo-router';
import {Image,Pressable,Share,StyleSheet,Text,View} from 'react-native';
import {authenticatedTenantHeaders} from '../lib/session';
import {apiUrl} from '../lib/api';
import {invoiceMessages,invoicesRequest,money,type Invoices,type InvoicesResult} from '../lib/invoices';
import {FIG} from './figure';

// Colors of the master document (Figura 1, empresa › 5. Pagamento).
const PURPLE=FIG.purple,INK=FIG.ink,MUTED=FIG.muted,BORDER=FIG.border,GREEN=FIG.greenText;
const date=(iso:string)=>new Date(iso).toLocaleDateString('pt-BR');

// "Faturas" tab of Pagamentos (layout: docs/referencias/baseline-mobile-original.png,
// empresa › 5. Pagamento). PAGAR AGORA offers the two separate methods.
export function InvoicesPanel(){
 const [data,setData]=useState<Invoices|null>(null),[phase,setPhase]=useState<'loading'|'ready'|'error'|'busy'>('loading');
 const [notice,setNotice]=useState<Exclude<InvoicesResult['status'],'ready'>|null>(null),[mode,setMode]=useState<'summary'|'choose'|'direct'>('summary'),[all,setAll]=useState(false);
 const generation=useRef(0),busy=useRef(false),loaded=useRef(false);

 const run=useCallback(async(method:'GET'|'POST')=>{
  const epoch=++generation.current,controller=new AbortController(),current=()=>epoch===generation.current&&!controller.signal.aborted;
  const timer=setTimeout(()=>controller.abort(),15000);
  if(method==='GET')setPhase(p=>p==='ready'?'ready':'loading');
  try{
   const headers=await authenticatedTenantHeaders();if(!current())return;
   if(!headers.Authorization||!headers['x-tenant-id']){setNotice('session');setPhase('error');return;}
   const result=await invoicesRequest(()=>fetch(apiUrl('/company/invoices'),{method,headers,signal:controller.signal}),current);
   if(epoch!==generation.current)return;
   if(result.status==='ready'){loaded.current=true;setData(result.data);setNotice(null);setPhase('ready');if(result.data.current)setMode('summary');return;}
   setNotice(controller.signal.aborted?'unknown':result.status);setPhase(method==='GET'&&!loaded.current?'error':'ready');
  }finally{clearTimeout(timer);}
 },[]);

 useFocusEffect(useCallback(()=>{void run('GET');return()=>{++generation.current;};},[run]));

 async function payByPlatform(){
  if(busy.current)return;busy.current=true;setPhase('busy');
  try{await run('POST');}finally{busy.current=false;setPhase(p=>p==='busy'?'ready':p);}
 }

 if(phase==='loading')return <Text style={s.muted}>Carregando faturas…</Text>;
 if(phase==='error'||!data)return <View style={s.gap}><Text>{invoiceMessages[notice??'unknown']}</Text><Pressable accessibilityRole="button" onPress={()=>void run('GET')}><Text style={s.link}>Tentar novamente</Text></Pressable></View>;

 const open=data.current,amount=open?open.amountCents:data.pending.amountCents,count=open?open.itemCount:data.pending.count;
 const history=all?data.history:data.history.slice(0,3);
 return <View style={s.gap}>
  <View style={s.card}>
   <View style={s.row}>
    <View><Text style={s.cardLabel}>Fatura atual</Text>{open?<Text style={s.number}>#{open.number}</Text>:null}</View>
    {open?<Text style={[s.badge,s.badgeOpen]}>Aberta</Text>:count>0?<Text style={[s.badge,s.badgeDue]}>A pagar</Text>:null}
   </View>
   {open?.pixExpiresAt?<Text style={s.muted}>Vencimento: {date(open.pixExpiresAt)}</Text>:null}
   <Text style={s.amount}>{money(amount)}</Text>
   <Text style={s.muted}>{count===1?'1 trabalho':count+' trabalhos'}</Text>

   {open?<View style={s.gap}>
    {open.pixQrPngBase64?<Image accessibilityLabel="QR Code Pix da fatura" style={s.qr} source={{uri:'data:image/png;base64,'+open.pixQrPngBase64}}/>:null}
    {open.pixPayload?<Pressable accessibilityRole="button" style={s.primary} onPress={()=>void Share.share({message:open.pixPayload??''})}><Text style={s.primaryText}>COPIAR CÓDIGO PIX</Text></Pressable>:null}
    <Text style={s.muted}>Pague com o app do seu banco. Quando o pagamento cair, a fatura muda para Paga e cada profissional recebe o repasse por Pix.</Text>
    <Pressable accessibilityRole="button" onPress={()=>void run('GET')}><Text style={s.link}>Atualizar</Text></Pressable>
   </View>:count===0?<Text style={s.muted}>Nenhum trabalho concluído a pagar.</Text>:mode==='summary'?
    <Pressable accessibilityRole="button" style={s.primary} onPress={()=>{setNotice(null);setMode('choose');}}><Text style={s.primaryText}>PAGAR AGORA</Text></Pressable>
   :mode==='choose'?<View style={s.gap}>
    <Text style={s.cardLabel}>Como você quer pagar?</Text>
    <Pressable accessibilityRole="button" disabled={!data.platformPixAvailable||phase==='busy'} accessibilityState={{disabled:!data.platformPixAvailable||phase==='busy',busy:phase==='busy'}} style={[s.option,!data.platformPixAvailable&&s.optionOff]} onPress={()=>void payByPlatform()}>
     <Text style={s.optionTitle}>Pix pela plataforma</Text>
     <Text style={s.muted}>{data.platformPixAvailable?'Uma cobrança só. A plataforma repassa a cada profissional.':'Indisponível no momento.'}</Text>
     {phase==='busy'?<Text style={s.link}>Gerando cobrança…</Text>:null}
    </Pressable>
    <Pressable accessibilityRole="button" style={s.option} onPress={()=>setMode('direct')}>
     <Text style={s.optionTitle}>Pix direto ao profissional</Text>
     <Text style={s.muted}>Você paga cada profissional pela chave Pix dele.</Text>
    </Pressable>
    <Pressable accessibilityRole="button" onPress={()=>setMode('summary')}><Text style={s.link}>Voltar</Text></Pressable>
   </View>:<View style={s.gap}>
    <Text style={s.cardLabel}>Pix direto ao profissional</Text>
    {data.pending.items.map(item=><View key={item.assignmentId} style={s.item}>
     <View style={s.itemInfo}><Text style={s.itemName}>{item.professionalName}</Text><Text style={s.muted}>{item.title}</Text></View>
     <View style={s.itemRight}><Text style={s.itemAmount}>{money(item.amountCents)}</Text><Pressable accessibilityRole="button" onPress={()=>router.push({pathname:'/pix-pagamento',params:{assignmentId:item.assignmentId,title:item.title,professionalName:item.professionalName}})}><Text style={s.link}>Pagar por Pix</Text></Pressable></View>
    </View>)}
    <Pressable accessibilityRole="button" onPress={()=>setMode('choose')}><Text style={s.link}>Voltar</Text></Pressable>
   </View>}
   {notice?<View style={s.gap}><Text accessibilityLiveRegion="polite">{invoiceMessages[notice]}</Text>{notice==='profile_required'?<Pressable accessibilityRole="button" onPress={()=>router.push('/dados-cobranca')}><Text style={s.link}>Cadastrar dados de cobrança</Text></Pressable>:null}</View>:null}
  </View>

  <View style={s.row}><Text style={s.section}>Faturas anteriores</Text>{data.history.length>3?<Pressable accessibilityRole="button" onPress={()=>setAll(x=>!x)}><Text style={s.link}>{all?'Ver menos':'Ver todas'}</Text></Pressable>:null}</View>
  {history.length===0?<Text style={s.muted}>Nenhuma fatura paga ainda.</Text>:history.map(h=><View key={h.id} style={s.historyRow}>
   <Text style={s.historyNumber}>#{h.number}</Text><Text style={s.historyAmount}>{money(h.amountCents)}</Text><Text style={[s.badge,s.badgePaid]}>Pago</Text>
  </View>)}
 </View>;
}

const s=StyleSheet.create({
 gap:{gap:10},muted:{fontSize:13,color:MUTED,lineHeight:19},link:{color:PURPLE,fontWeight:'800',fontSize:13},
 card:{borderWidth:1,borderColor:BORDER,borderRadius:16,padding:20,gap:10,backgroundColor:'#F8F7FD'},
 row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
 cardLabel:{fontSize:15,fontWeight:'700',color:INK},number:{fontSize:15,fontWeight:'800',color:INK,marginTop:6},
 badge:{fontSize:12,fontWeight:'700',paddingHorizontal:10,paddingVertical:5,borderRadius:8,overflow:'hidden'},
 badgeOpen:{color:GREEN,backgroundColor:FIG.greenBg},badgeDue:{color:PURPLE,backgroundColor:FIG.purpleSoft},badgePaid:{color:GREEN,backgroundColor:FIG.greenBg},
 amount:{fontSize:28,fontWeight:'800',color:INK,marginTop:2},
 primary:{backgroundColor:PURPLE,borderRadius:12,paddingVertical:16,alignItems:'center',marginTop:8},primaryText:{color:'#FFF',fontWeight:'800',fontSize:16,letterSpacing:0.3},
 option:{borderWidth:1,borderColor:'#D6D1F2',backgroundColor:'#FFF',borderRadius:12,padding:14,gap:4},optionOff:{opacity:0.55},optionTitle:{fontSize:15,fontWeight:'900',color:INK},
 qr:{width:220,height:220,alignSelf:'center'},
 item:{flexDirection:'row',alignItems:'center',borderTopWidth:1,borderTopColor:'#EEF0F4',paddingTop:10,gap:10},itemInfo:{flex:1},itemName:{fontWeight:'800',color:INK},itemRight:{alignItems:'flex-end',gap:4},itemAmount:{fontWeight:'800',color:INK},
 section:{fontSize:15,fontWeight:'800',color:INK,marginTop:10},
 historyRow:{flexDirection:'row',alignItems:'center',borderTopWidth:1,borderTopColor:BORDER,paddingVertical:16},historyNumber:{flex:1,fontWeight:'700',fontSize:14,color:INK},historyAmount:{flex:1.4,fontWeight:'700',fontSize:14,color:INK,textAlign:'right',marginRight:16},
});
