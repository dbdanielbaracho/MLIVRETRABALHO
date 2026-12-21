import {useCallback,useRef,useState} from 'react';
import {router,useFocusEffect} from 'expo-router';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {FIG,Icon,NotificationBell,type IconName} from './figure';
import {companyDayLabel,moneyFull,shiftRange} from '../lib/figure-format';
import {authenticatedTenantHeaders} from '../lib/session';
import {apiUrl} from '../lib/api';
import {homeSummary,readCompanyName,readPlannerRows,type PlannerRow} from '../lib/company-home';
import {invoicesRequest} from '../lib/invoices';

type Payment={amountCents:number;openInvoice:boolean;count:number;invoices:number};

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
   if(invoices.status==='ready'){const d=invoices.data;setPayment({amountCents:d.current?d.current.amountCents:d.pending.amountCents,openInvoice:!!d.current,count:d.current?d.current.itemCount:d.pending.count,invoices:d.current?1:0});}
   else setPayment(null);
  }catch{if(epoch===generation.current){setPlannerFailed(true);}}
  finally{clearTimeout(timer);}
 },[]);
 useFocusEffect(useCallback(()=>{void load();return()=>{++generation.current;};},[load]));

 const summary=planner?homeSummary(planner):null,missing=summary?.missing[0];
 const shortcuts:[IconName,string,string][]=[['send-outline','Publicar\ntrabalho','/empresa'],['account-multiple-outline','Meus\nprofissionais','/talentos'],['heart-outline','Favoritos','/talentos'],['timer-outline','Histórico','/planejamento']];
 return <View style={s.wrap}>
  <View style={s.header}>
   <View style={s.headerText}><Text style={s.hello}>Olá! 👋</Text>{company?<Text style={s.company}>{company}</Text>:null}</View>
   <NotificationBell href="/empresa-notificacoes" headers={authenticatedTenantHeaders}/>
  </View>

  <View style={s.next}>
   <Text style={s.nextLabel}>Próximos trabalhos</Text>
   {!summary?<Text style={s.nextDate}>{plannerFailed?'Não foi possível carregar.':'Carregando…'}</Text>:summary.next?<>
    <Text style={s.nextDate}>{companyDayLabel(summary.next.startsAt,new Date())}</Text>
    <Text style={s.nextValue}>{summary.next.confirmed}</Text>
    <Text style={s.nextText}>{summary.next.confirmed===1?'Profissional confirmado':'Profissionais confirmados'}</Text>
   </>:<><Text style={s.nextDate}>Nenhum trabalho agendado</Text><Text style={s.nextText}>Publique um trabalho para começar.</Text></>}
   <Pressable accessibilityRole="button" style={s.nextButton} onPress={()=>router.push(summary?.next?'/planejamento':'/empresa')}><Text style={s.nextButtonText}>{summary&&!summary.next?'Publicar trabalho':'Ver detalhes'}</Text><Icon name="chevron-right" size={16} color={FIG.purple}/></Pressable>
  </View>

  {missing?<View style={s.card}>
   <Text style={s.cardTitle}>{summary!.missing.length===1?'Falta 1 profissional':`Faltam ${summary!.missing.length} profissionais`}</Text>
   <Text style={s.muted}>{missing.title}{missing.startsAt?' • '+shiftRange(missing.startsAt,missing.endsAt):''}</Text>
   <Pressable accessibilityRole="button" style={s.primary} onPress={()=>router.push({pathname:'/candidatos',params:{jobId:missing.id}})}><Text style={s.primaryText}>COMPLETAR EQUIPE</Text></Pressable>
  </View>:null}

  <Text style={s.section}>Atalhos</Text>
  <View style={s.shortcuts}>
   {shortcuts.map(([icon,label,path])=><Pressable key={label} accessibilityRole="button" accessibilityLabel={label.replace('\n',' ')} style={s.shortcut} onPress={()=>router.push(path as never)}><Icon name={icon} size={30}/><Text style={s.shortcutLabel}>{label}</Text></Pressable>)}
  </View>

  <Pressable accessibilityRole="button" style={[s.card,s.payment]} onPress={()=>router.push('/pagamentos')}>
   <View style={s.paymentInfo}><Text style={s.cardLabel}>Pagamento pendente</Text>
    {payment?<><Text style={s.paymentValue}>{moneyFull(payment.amountCents)}</Text><Text style={s.muted}>{payment.openInvoice?(payment.invoices===1?'1 fatura':payment.invoices+' faturas'):payment.count===1?'1 trabalho a faturar':`${payment.count} trabalhos a faturar`}</Text></>:<Text style={s.muted}>Toque para ver pagamentos</Text>}
   </View>
   <View style={s.paymentSide}><Icon name="chevron-right" size={22} color={FIG.muted}/>{payment&&payment.openInvoice&&payment.amountCents>0?<View style={s.payPill}><Text style={s.payPillText}>PAGAR AGORA</Text></View>:null}</View>
  </Pressable>
 </View>;
}

const s=StyleSheet.create({
 wrap:{gap:14},header:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',marginBottom:4},headerText:{flex:1},
 hello:{fontSize:24,fontWeight:'800',color:FIG.ink},company:{fontSize:16,fontWeight:'600',color:FIG.text,marginTop:4},
 next:{backgroundColor:FIG.purple,borderRadius:14,padding:18,gap:3},nextLabel:{color:'#E6E3FA',fontSize:13,fontWeight:'700'},nextDate:{color:'#E6E3FA',fontSize:13,fontWeight:'600'},
 nextValue:{color:'#FFF',fontSize:34,fontWeight:'800',marginTop:4},nextText:{color:'#E6E3FA',fontSize:13,fontWeight:'600'},
 nextButton:{flexDirection:'row',alignItems:'center',gap:2,alignSelf:'flex-end',backgroundColor:'#FFF',borderRadius:20,paddingLeft:14,paddingRight:8,paddingVertical:6,marginTop:4},nextButtonText:{color:FIG.purple,fontWeight:'700',fontSize:13},
 card:{borderWidth:1,borderColor:FIG.border,borderRadius:14,padding:16,gap:6,backgroundColor:FIG.card,shadowColor:'#1B1A4A',shadowOpacity:0.05,shadowRadius:8,shadowOffset:{width:0,height:2},elevation:1},
 cardTitle:{fontSize:14,fontWeight:'800',color:FIG.ink},cardLabel:{fontSize:14,fontWeight:'700',color:FIG.ink},muted:{fontSize:13,color:FIG.muted},
 primary:{backgroundColor:FIG.purple,borderRadius:10,paddingVertical:12,alignItems:'center',marginTop:6},primaryText:{color:'#FFF',fontWeight:'800',fontSize:14,letterSpacing:0.3},
 section:{fontSize:14,fontWeight:'800',color:FIG.ink,marginTop:4},shortcuts:{flexDirection:'row',justifyContent:'space-between'},shortcut:{alignItems:'center',width:'25%',gap:6},
 shortcutLabel:{fontSize:11,color:FIG.text,textAlign:'center',lineHeight:14},
 payment:{flexDirection:'row',alignItems:'stretch'},paymentInfo:{flex:1,gap:3},paymentValue:{fontSize:20,fontWeight:'800',color:FIG.purple},
 paymentSide:{alignItems:'flex-end',justifyContent:'space-between'},payPill:{backgroundColor:FIG.purpleSoft,borderRadius:8,paddingHorizontal:10,paddingVertical:5},payPillText:{color:FIG.purple,fontWeight:'800',fontSize:11},
});
