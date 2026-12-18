import {useCallback,useRef,useState} from 'react';
import {router,useFocusEffect} from 'expo-router';
import {Pressable,SafeAreaView,ScrollView,StyleSheet,Text,View} from 'react-native';
import {authenticatedTenantHeaders} from '../lib/session';
import {runForSession} from '../lib/session-context';
import {apiUrl} from '../lib/api';
import {loadReconciliation,moneyOrMissing} from '../lib/company-readonly';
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
  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.title}>Pagamentos</Text>
        <Text>Os fatos financeiros do provedor são somente leitura. O pagamento ao profissional é feito por Pix direto da sua conta: toque em "Pagar por Pix" em cada trabalho.</Text>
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
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 24, gap: 12 },
  title: { fontSize: 30, fontWeight: '800' },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 6 },
  name: { fontSize: 19, fontWeight: '800' },
  bold: { fontWeight: '800' },
  pix: { marginTop: 6, backgroundColor: '#111A35', borderRadius: 12, padding: 12, alignItems: 'center' },
  pixText: { color: '#fff', fontWeight: '800' }
});
