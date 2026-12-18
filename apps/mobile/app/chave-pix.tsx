import {router,useFocusEffect} from 'expo-router';
import {useCallback,useRef,useState} from 'react';
import {Pressable,SafeAreaView,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import {authHeaders} from '../lib/session';
import {apiUrl} from '../lib/api';
import {PIX_KEY_TYPES,pixKeyDraft,readPixKey,writePixKey,type PixKey,type PixKeyType} from '../lib/pix';

type Phase='loading'|'ready'|'error'|'profile'|'session'|'saving'|'unknown'|'conflict';

export default function ChavePix(){
 const [phase,setPhase]=useState<Phase>('loading'),[saved,setSaved]=useState<PixKey|null>(null),[notice,setNotice]=useState('');
 const [keyType,setKeyType]=useState<PixKeyType>('cpf'),[pixKey,setPixKey]=useState(''),[holderName,setHolderName]=useState('');
 const owner=useRef<string|undefined>(undefined),generation=useRef(0),requestId=useRef(0),active=useRef<AbortController|null>(null),dirty=useRef(false),writing=useRef(false);
 const reset=useCallback(()=>{dirty.current=false;setSaved(null);setPixKey('');setHolderName('');setKeyType('cpf');setNotice('A sessão mudou. Carregue os dados da conta atual.');},[]);
 const load=useCallback(async()=>{
  const epoch=generation.current,id=++requestId.current;active.current?.abort();const controller=new AbortController();active.current=controller;setPhase('loading');
  const current=()=>generation.current===epoch&&id===requestId.current;
  const timer=setTimeout(()=>{controller.abort();if(current())setPhase('error');},15000);
  try{
   const headers=await authHeaders();if(!current()||controller.signal.aborted)return;
   if(owner.current!==headers.Authorization){const first=owner.current===undefined;reset();if(first)setNotice('');owner.current=headers.Authorization;}
   if(!headers.Authorization){setPhase('session');return;}
   const response=await fetch(apiUrl('/me/pix-key'),{headers,signal:controller.signal});
   const value:unknown=await response.json();
   const latest=await authHeaders();if(!current()||controller.signal.aborted)return;
   if(latest.Authorization!==headers.Authorization){reset();owner.current=latest.Authorization;setPhase('session');return;}
   if(response.status===401){reset();setPhase('session');return;}
   if(response.status===400&&value&&typeof value==='object'&&'message' in value&&value.message==='professional_profile_required'){setPhase('profile');return;}
   const data=readPixKey(value);if(!response.ok||!data)throw Error('pix_key_unavailable');
   setSaved(data);
   if(!dirty.current&&data.configured&&data.keyType){setKeyType(data.keyType);setPixKey(data.pixKey??'');setHolderName(data.holderName??'');}
   setPhase('ready');
  }catch{if(current()&&!controller.signal.aborted)setPhase('error');}
  finally{clearTimeout(timer);if(active.current===controller)active.current=null;}
 },[reset]);
 useFocusEffect(useCallback(()=>{++generation.current;void load();return()=>{++generation.current;++requestId.current;active.current?.abort();active.current=null;writing.current=false;};},[load]));

 async function save(){
  if(writing.current||phase!=='ready'||!saved)return;
  const input=pixKeyDraft(keyType,pixKey,holderName,saved.revision);
  if(!input){setNotice('Confira a chave para o tipo escolhido e informe o nome do titular da conta.');return;}
  writing.current=true;setPhase('saving');setNotice('');const epoch=generation.current,original=owner.current;
  const controller=new AbortController();active.current=controller;const current=()=>generation.current===epoch&&active.current===controller;
  const timer=setTimeout(()=>{controller.abort();if(current()){writing.current=false;setPhase('unknown');setNotice('O prazo de 15 segundos terminou. Consulte o estado salvo antes de tentar de novo.');}},15000);
  try{
   const headers=await authHeaders();if(!current()||controller.signal.aborted)return;
   if(!original||headers.Authorization!==original){reset();owner.current=headers.Authorization;setPhase('session');return;}
   const result=await writePixKey(()=>fetch(apiUrl('/me/pix-key'),{method:'PUT',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(input),signal:controller.signal}),input,()=>current()&&!controller.signal.aborted);
   const latest=await authHeaders();if(!current()||controller.signal.aborted)return;
   if(latest.Authorization!==original){reset();owner.current=latest.Authorization;setPhase('session');return;}
   if(result.status==='saved'){dirty.current=false;setSaved(result.data);setPixKey(result.data.pixKey??'');setHolderName(result.data.holderName??'');setPhase('ready');setNotice('Chave Pix salva. As empresas vão gerar o Pix dos seus trabalhos concluídos com esta chave.');}
   else if(result.status==='rejected'){setPhase('ready');setNotice('A chave foi recusada. Confira os números (CPF e CNPJ têm dígito verificador) e tente novamente.');}
   else if(result.status==='profile'){setPhase('profile');}
   else if(result.status==='session'){reset();setPhase('session');}
   else if(result.status==='conflict'){setPhase('conflict');setNotice('A chave foi alterada em outro aparelho. Recarregue antes de salvar.');}
   else{setPhase('unknown');setNotice('Não foi possível confirmar a gravação. Recarregue para ver a chave salva.');}
  }finally{clearTimeout(timer);writing.current=false;if(active.current===controller)active.current=null;}
 }

 const edit=(fn:()=>void)=>{dirty.current=true;fn();};
 const hint=PIX_KEY_TYPES.find(t=>t.value===keyType)?.hint??'';
 return <SafeAreaView style={s.screen}><ScrollView contentContainerStyle={s.content}>
  <Pressable accessibilityRole="button" onPress={()=>router.back()}><Text style={s.back}>‹ Voltar</Text></Pressable>
  <Text style={s.title}>Chave Pix</Text>
  <Text style={s.meta}>É para esta chave que as empresas pagam os seus trabalhos concluídos. O pagamento vai direto da empresa para você; a plataforma não guarda o dinheiro.</Text>
  {phase==='loading'?<Text style={s.meta}>Carregando…</Text>:null}
  {phase==='error'?<Pressable accessibilityRole="button" onPress={()=>void load()}><Text style={s.link}>Não foi possível carregar. Toque para tentar novamente.</Text></Pressable>:null}
  {phase==='session'?<Pressable accessibilityRole="button" onPress={()=>router.replace('/entrar')}><Text style={s.link}>Entre novamente para continuar.</Text></Pressable>:null}
  {phase==='profile'?<Pressable accessibilityRole="button" onPress={()=>router.push('/perfil')}><Text style={s.link}>Complete seu perfil profissional antes de cadastrar a chave Pix.</Text></Pressable>:null}
  {['ready','saving','unknown','conflict'].includes(phase)?<View style={s.card}>
   <Text style={s.label}>Tipo de chave</Text>
   <View style={s.types}>{PIX_KEY_TYPES.map(t=><Pressable key={t.value} accessibilityRole="radio" accessibilityState={{selected:keyType===t.value}} onPress={()=>edit(()=>setKeyType(t.value))} style={[s.type,keyType===t.value&&s.typeOn]}><Text style={[s.typeText,keyType===t.value&&s.typeTextOn]}>{t.label}</Text></Pressable>)}</View>
   <Text style={s.label}>Chave</Text>
   <TextInput value={pixKey} onChangeText={v=>edit(()=>setPixKey(v))} placeholder={hint} autoCapitalize="none" autoCorrect={false} keyboardType={keyType==='email'?'email-address':keyType==='random'?'default':'number-pad'} style={s.input} maxLength={100}/>
   <Text style={s.label}>Nome do titular da conta</Text>
   <TextInput value={holderName} onChangeText={v=>edit(()=>setHolderName(v))} placeholder="Como aparece no banco" style={s.input} maxLength={100}/>
   <Pressable accessibilityRole="button" disabled={phase!=='ready'} onPress={()=>void save()} style={[s.button,phase!=='ready'&&s.buttonOff]}><Text style={s.buttonText}>{phase==='saving'?'Salvando…':'Salvar chave Pix'}</Text></Pressable>
   {phase==='unknown'||phase==='conflict'?<Pressable accessibilityRole="button" onPress={()=>{dirty.current=false;void load();}}><Text style={s.link}>Recarregar chave salva</Text></Pressable>:null}
  </View>:null}
  {notice?<Text style={s.notice}>{notice}</Text>:null}
 </ScrollView></SafeAreaView>;
}

const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:'#FFF'},content:{padding:20,gap:12,paddingBottom:32},
 back:{color:'#2F55D4',fontWeight:'700'},title:{fontSize:28,fontWeight:'900',color:'#111A35'},
 meta:{color:'#5B6478',lineHeight:20},link:{color:'#2F55D4',fontWeight:'700'},notice:{color:'#111A35',fontWeight:'600'},
 card:{padding:16,borderRadius:14,borderWidth:1,borderColor:'#E7EAF0',gap:8},label:{fontWeight:'800',color:'#111A35',marginTop:6},
 types:{flexDirection:'row',flexWrap:'wrap',gap:8},type:{paddingVertical:8,paddingHorizontal:12,borderRadius:20,borderWidth:1,borderColor:'#C9D0DD'},
 typeOn:{backgroundColor:'#111A35',borderColor:'#111A35'},typeText:{color:'#111A35',fontWeight:'700'},typeTextOn:{color:'#FFF'},
 input:{borderWidth:1,borderColor:'#C9D0DD',borderRadius:10,padding:12,fontSize:16},
 button:{marginTop:10,backgroundColor:'#111A35',borderRadius:12,padding:14,alignItems:'center'},buttonOff:{opacity:.5},buttonText:{color:'#FFF',fontWeight:'800',fontSize:16},
});
