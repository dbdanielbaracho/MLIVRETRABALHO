import {useCallback,useRef,useState} from 'react';
import {router,useFocusEffect,useLocalSearchParams} from 'expo-router';
import {Pressable,StyleSheet,Text} from 'react-native';
import {FIG,FigScreen} from '../components/figure';
import {authHeaders} from '../lib/session';
import {apiUrl} from '../lib/api';
import {runForSession} from '../lib/session-context';
import {workView as viewFor} from '../lib/figure-format';
import TrabalhoConfirmado from './trabalho-confirmado';
import DiaDoTrabalho from './dia-do-trabalho';
import TrabalhoConcluido from './trabalho-concluido';

// Documento da Verdade 38.2 — "estados, não novas telas": one entry for a confirmed work that always shows
// its current state (Confirmado → Check-in → Em andamento → Finalizar → Concluído/Pagamento).
// Home cards and notifications open this; the drawn screens are the states (Figura 1, profissional › 3, 4, 5).
export default function Trabalho(){
 const {id}=useLocalSearchParams<{id?:string}>();
 const [status,setStatus]=useState<string|null>(null),[failed,setFailed]=useState(false);
 const generation=useRef(0);
 useFocusEffect(useCallback(()=>{
  const version=++generation.current,controller=new AbortController(),current=()=>version===generation.current&&!controller.signal.aborted;
  const timer=setTimeout(()=>{controller.abort();if(version===generation.current)setFailed(true);},15000);
  setFailed(false);
  void runForSession(authHeaders,async headers=>{const r=await fetch(apiUrl('/assignments/mine'),{headers,signal:controller.signal});const d:unknown=r.ok?await r.json():null;
   const found=Array.isArray(d)?d.find(x=>x&&typeof x==='object'&&(x as {id?:unknown}).id===id) as {status?:unknown}|undefined:undefined;return typeof found?.status==='string'?found.status:null;},current).then(result=>{
   clearTimeout(timer);if(!current())return;
   if(result.status==='ready'&&result.data)setStatus(result.data);else setFailed(true);
  });
  return ()=>{clearTimeout(timer);controller.abort();};
 },[id]));
 const view=status?viewFor(status):null;
 if(view==='confirmado')return <TrabalhoConfirmado/>;
 if(view==='dia')return <DiaDoTrabalho/>;
 if(view==='concluido')return <TrabalhoConcluido/>;
 return <FigScreen style={s.center}>
  {failed||view==='outro'?<><Text style={s.text}>{view==='outro'?'Este trabalho foi cancelado ou não está mais disponível.':'Não foi possível abrir este trabalho.'}</Text><Pressable accessibilityRole="button" onPress={()=>router.replace('/profissional-inicio')}><Text style={s.link}>Voltar ao início</Text></Pressable></>
   :<Text style={s.text}>Carregando…</Text>}
 </FigScreen>;
}
const s=StyleSheet.create({center:{alignItems:'center',justifyContent:'center',gap:14,padding:24},text:{fontSize:15,color:FIG.text,textAlign:'center'},link:{fontSize:15,fontWeight:'800',color:FIG.purple}});
