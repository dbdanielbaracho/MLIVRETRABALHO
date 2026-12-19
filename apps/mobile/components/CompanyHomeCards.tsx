import {useCallback,useRef,useState} from 'react';
import {router,useFocusEffect} from 'expo-router';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {authenticatedTenantHeaders} from '../lib/session';
import {apiUrl} from '../lib/api';
import {dayLabel,homeSummary,readCompanyName,readPlannerRows,timeRange,type PlannerRow} from '../lib/company-home';
import {invoicesRequest,money} from '../lib/invoices';

const PURPLE='#651FFF',INK='#111A35',MUTED='#788399',BORDER='#E7EAF0';
type Payment={amountCents:number;openInvoice:boolean;count:number};

// Company › Início cards as agreed in the master document (Figura 1, empresa › 1. Início):
// greeting with the company, "Próximos trabalhos", missing professionals, shortcuts, pending payment.
export function CompanyHomeCards(){
 const [company,setCompany]=useState<string|null>(null),[planner,setPlanner]=useState<PlannerRow[]|null>(null),[plannerFailed,setPlannerFailed]=useState(false),[payment,setPayment]=useState<Payment|null>(null);
 const generation=useRef(0);
 const load=useCallback(async()=>{
  const epoch=++generation.current,controller=new AbortController(),current=()=>epoch===generation.current&&!controller.signal.aborted;
  const timer=setTimeout(()=>controller.abort(),15000);
  try{
   const headers=await authenticatedTenantHeaders();if(!current()||!headers.Authorization||!headers['x-tenant-id'])return;
   const tenantId=headers['x-tenant-id'];
   const read=async(path:string)=>{const r=await fetch(apiUrl(path),{headers,signal:controller.signal});return r.ok?await r.json():null;};
   const [names,rows,invoices]=await Promise.all([
    read('/me/support-contexts').catch(()=>null),
    read('/company/planner').catch(()=>null),
    invoicesRequest(()=>fetch(apiUrl('/company/invoices'),{headers,signal:controller.signal}),current),
   ]);
   if(!current())return;
   setCompany(readCompanyName(names,tenantId));
   const parsed=readPlannerRows(rows);setPlanner(parsed);setPlannerFailed(!parsed);
   if(invoices.status==='ready'){const d=invoices.data;setPayment({amountCents:d.current?d.current.amountCents:d.pending.amountCents,openInvoice:!!d.current,count:d.current?d.current.itemCount:d.pending.count});}
   else setPayment(null);
  }catch{if(epoch===generation.current){setPlannerFailed(true);}}
  finally{clearTimeout(timer);}
 },[]);
 useFocusEffect(useCallback(()=>{void load();return()=>{++generation.current;};},[load]));

 const summary=planner?homeSummary(planner):null,missing=summary?.missing[0];
 return <View style={s.wrap}>
  <View style={s.header}>
   <View style={s.headerText}><Text style={s.hello}>Olá! 👋</Text>{company?<Text style={s.company}>{company}</Text>:null}</View>
   <Pressable accessibilityRole="button" accessibilityLabel="Notificações" onPress={()=>router.push('/empresa-notificacoes')}><Text style={s.bell}>🔔</Text></Pressable>
  </View>

  <View style={s.next}>
   <Text style={s.nextLabel}>Próximos trabalhos</Text>
   {!summary?<Text style={s.nextDate}>{plannerFailed?'Não foi possível carregar.':'Carregando…'}</Text>:summary.next?<>
    <Text style={s.nextDate}>{dayLabel(summary.next.startsAt)}</Text>
    <Text style={s.nextValue}>{summary.next.confirmed}</Text>
    <Text style={s.nextText}>{summary.next.confirmed===1?'Profissional confirmado':'Profissionais confirmados'}</Text>
   </>:<><Text style={s.nextDate}>Nenhum trabalho agendado</Text><Text style={s.nextText}>Publique um trabalho para começar.</Text></>}
   <Pressable accessibilityRole="button" style={s.nextButton} onPress={()=>router.push(summary?.next?'/planejamento':'/empresa')}><Text style={s.nextButtonText}>{summary&&!summary.next?'Publicar trabalho ›':'Ver detalhes ›'}</Text></Pressable>
  </View>

  {missing?<View style={s.card}>
   <Text style={s.cardTitle}>{summary!.missing.length===1?'Falta 1 profissional':`Faltam ${summary!.missing.length} profissionais`}</Text>
   <Text style={s.muted}>{missing.title}{missing.startsAt?' · '+timeRange(missing.startsAt,null):''}</Text>
   <Pressable accessibilityRole="button" style={s.primary} onPress={()=>router.push('/candidatos')}><Text style={s.primaryText}>COMPLETAR EQUIPE</Text></Pressable>
  </View>:null}

  <Text style={s.section}>Atalhos</Text>
  <View style={s.shortcuts}>
   {([['✎','Publicar trabalho','/empresa'],['♧','Meus profissionais','/talentos'],['♡','Favoritos','/talentos'],['◷','Histórico','/planejamento']] as const).map(([icon,label,path])=>
    <Pressable key={label} accessibilityRole="button" style={s.shortcut} onPress={()=>router.push(path)}><View style={s.shortcutIcon}><Text style={s.shortcutGlyph}>{icon}</Text></View><Text style={s.shortcutLabel}>{label}</Text></Pressable>)}
  </View>

  <Pressable accessibilityRole="button" style={[s.card,s.payment]} onPress={()=>router.push('/pagamentos')}>
   <View style={s.paymentInfo}><Text style={s.cardLabel}>Pagamento pendente</Text>
    {payment?<><Text style={s.paymentValue}>{money(payment.amountCents)}</Text><Text style={s.muted}>{payment.openInvoice?'1 fatura em aberto':payment.count===1?'1 trabalho a pagar':`${payment.count} trabalhos a pagar`}</Text></>:<Text style={s.muted}>Toque para ver pagamentos</Text>}
   </View>
   {payment&&payment.amountCents>0?<Text style={s.link}>PAGAR AGORA</Text>:<Text style={s.chevron}>›</Text>}
  </Pressable>
 </View>;
}

const s=StyleSheet.create({
 wrap:{gap:14},header:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between'},headerText:{flex:1},
 hello:{fontSize:24,fontWeight:'900',color:INK},company:{fontSize:15,fontWeight:'600',color:'#5B6475',marginTop:2},bell:{fontSize:20},
 next:{backgroundColor:PURPLE,borderRadius:16,padding:18,gap:2},nextLabel:{color:'#EDE8FF',fontSize:13,fontWeight:'800'},nextDate:{color:'#FFF',fontSize:15,fontWeight:'700'},
 nextValue:{color:'#FFF',fontSize:40,fontWeight:'900'},nextText:{color:'#EDE8FF',fontSize:14},
 nextButton:{alignSelf:'flex-end',backgroundColor:'#FFF',borderRadius:20,paddingHorizontal:14,paddingVertical:7,marginTop:6},nextButtonText:{color:PURPLE,fontWeight:'800',fontSize:13},
 card:{borderWidth:1,borderColor:BORDER,borderRadius:14,padding:16,gap:6,backgroundColor:'#FFF'},cardTitle:{fontSize:16,fontWeight:'900',color:INK},cardLabel:{fontSize:14,fontWeight:'900',color:INK},
 muted:{fontSize:13,color:MUTED},primary:{backgroundColor:PURPLE,borderRadius:10,paddingVertical:12,alignItems:'center',marginTop:6},primaryText:{color:'#FFF',fontWeight:'900',letterSpacing:0.4},
 section:{fontSize:15,fontWeight:'900',color:INK},shortcuts:{flexDirection:'row',justifyContent:'space-between'},shortcut:{alignItems:'center',width:'24%',gap:6},
 shortcutIcon:{width:48,height:48,borderRadius:24,backgroundColor:'#F0EBFF',alignItems:'center',justifyContent:'center'},shortcutGlyph:{color:PURPLE,fontSize:20},shortcutLabel:{fontSize:11,fontWeight:'700',color:'#26344D',textAlign:'center'},
 payment:{flexDirection:'row',alignItems:'center'},paymentInfo:{flex:1,gap:2},paymentValue:{fontSize:22,fontWeight:'900',color:INK},link:{color:PURPLE,fontWeight:'900',fontSize:12},chevron:{fontSize:22,color:MUTED},
});
