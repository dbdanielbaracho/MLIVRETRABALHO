import {useCallback,useRef,useState} from 'react';
import {router,useFocusEffect} from 'expo-router';
import {Pressable,SafeAreaView,ScrollView,StyleSheet,Text,View} from 'react-native';
import {authenticatedTenantHeaders} from '../lib/session';
import {runForSession} from '../lib/session-context';
import {apiUrl} from '../lib/api';
import {loadReconciliation,moneyOrMissing} from '../lib/company-readonly';
import {InvoicesPanel} from '../components/InvoicesPanel';
import {CompanyNav} from '../components/CompanyNav';
import {FIG,Icon} from '../components/figure';
import type {Reconciliation,ReadResult} from '../lib/company-readonly';
const statusLabel: Record<Reconciliation['reconciliationStatus'], string> = {
  no_earning: 'Sem lançamento de ganho',
  pending: 'Pendente',
  reconciled: 'Reconciliado',
  overpaid: 'Pago acima do devido'
};


export default function Pagamentos(){
 const [result,setResult]=useState<ReadResult<Reconciliation>>({status:'loading'}),[retry,setRetry]=useState(0),generation=useRef(0);
 const items=result.status==='ready'?result.data:[];
 useFocusEffect(useCallback(()=>{
  const version=++generation.current,controller=new AbortController(),timer=setTimeout(()=>{controller.abort();if(version===generation.current)setResult({status:'error'});},15000);setResult({status:'loading'});
  void (async()=>{const headers=await authenticatedTenantHeaders();if(!headers['x-tenant-id'])throw Error('tenant_required');return runForSession(authenticatedTenantHeaders,origin=>loadReconciliation(path=>fetch(apiUrl(path),{headers:origin,signal:controller.signal})),()=>version===generation.current&&!controller.signal.aborted,headers.Authorization,headers['x-tenant-id']);})().then(next=>{if(version===generation.current&&!controller.signal.aborted)setResult(next.status==='ready'?next.data:{status:'error'});}).catch(()=>{if(version===generation.current)setResult({status:'error'});}).finally(()=>clearTimeout(timer));
  return ()=>{++generation.current;clearTimeout(timer);controller.abort();setResult({status:'loading'});};
 },[retry]));
 const [tab,setTab]=useState<'faturas'|'historico'>('faturas');
  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12} onPress={()=>router.canGoBack()?router.back():router.replace('/empresa-conta')}><Icon name="chevron-left" size={30} color={FIG.ink}/></Pressable>
          <Text style={s.title}>Pagamentos</Text>
          <View style={s.backSpace}/>
        </View>
        <View style={s.tabs} accessibilityRole="tablist">
          {([['faturas','Faturas'],['historico','Histórico']] as const).map(([key,label])=><Pressable key={key} accessibilityRole="tab" accessibilityState={{selected:tab===key}} style={[s.tab,tab===key&&s.tabActive]} onPress={()=>setTab(key)}><Text style={[s.tabText,tab===key&&s.tabTextActive]}>{label}</Text></Pressable>)}
        </View>
        {tab==='faturas'?<InvoicesPanel/>:<>
        <Text style={s.muted}>Todos os trabalhos com valores do provedor (somente leitura). Pagamentos por Pix direto em andamento continuam em "Pagar por Pix".</Text>
        {result.status==='loading'?<Text>Carregando reconciliação…</Text>:result.status==='error'?<><Text>{result.forbidden?'Somente proprietário ou administrador pode ver a reconciliação.':'Não foi possível carregar a reconciliação.'}</Text><Pressable accessibilityRole="button" onPress={()=>setRetry(x=>x+1)}><Text>Tentar novamente</Text></Pressable></>:items.length===0?<Text>Nenhum trabalho financeiro para reconciliar.</Text>:null}
        {items.map(item => (
          <View key={item.assignmentId} style={s.card}>
            <Text style={s.name}>{item.professionalName}</Text>
            <Text style={s.bold}>{item.title}</Text>
            <Text>A pagar: {moneyOrMissing(item.payableCents)}</Text>
            <Text>Capturado: {moneyOrMissing(item.capturedCents)}</Text>
            <Text>Reembolsado: {moneyOrMissing(item.refundedCents)}</Text>
            <Text>Pago ao profissional: {moneyOrMissing(item.paidOutCents)}</Text>
            <Text style={s.bold}>Status: {statusLabel[item.reconciliationStatus]}</Text>
            {typeof item.payableCents==='number'&&item.payableCents>0?<Pressable accessibilityRole="button" style={s.pix} onPress={()=>router.push({pathname:'/pix-pagamento',params:{assignmentId:item.assignmentId,title:item.title,professionalName:item.professionalName}})}><Text style={s.pixText}>Pagar por Pix</Text></Pressable>:null}
          </View>
        ))}
        </>}
      </ScrollView>
      <CompanyNav current="/empresa-conta"/>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: FIG.screen },
  content: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 24, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { fontSize: 30, color: '#111A35', width: 28 },
  backSpace: { width: 30 },
  title: { fontSize: 18, fontWeight: '800', color: FIG.ink },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: FIG.border },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: FIG.purple },
  tabText: { fontSize: 15, fontWeight: '600', color: FIG.text },
  tabTextActive: { color: FIG.purple, fontWeight: '800' },
  muted: { fontSize: 13, color: '#788399' },
  card: { borderWidth: 1, borderColor: FIG.border, borderRadius: 14, padding: 16, gap: 6, backgroundColor: FIG.card },
  name: { fontSize: 19, fontWeight: '800' },
  bold: { fontWeight: '800' },
  pix: { marginTop: 6, backgroundColor: '#111A35', borderRadius: 12, padding: 12, alignItems: 'center' },
  pixText: { color: '#fff', fontWeight: '800' }
});
