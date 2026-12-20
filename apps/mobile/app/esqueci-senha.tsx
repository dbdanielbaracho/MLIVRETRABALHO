import {router} from 'expo-router';
import {useRef,useState} from 'react';
import {Pressable,SafeAreaView,ScrollView,StyleSheet,Text,TextInput} from 'react-native';
import {apiUrl} from '../lib/api';
import {confirmResetCode,newPasswordProblem,requestResetCode,resetCodeValid,resetMessages,verifyResetCode} from '../lib/password-reset';

// "Esqueci minha senha" in 3 steps: e-mail → code (checked by the API) → new password.
export default function EsqueciSenha(){
 const [step,setStep]=useState<'email'|'code'|'password'>('email'),[email,setEmail]=useState(''),[code,setCode]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState('');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const pending=useRef(false);
 const post=(path:string,body:unknown)=>fetch(apiUrl(path),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});

 async function sendCode(){
  if(pending.current)return;const value=email.trim();
  if(!/^[^\s@]+@[^\s@]+$/.test(value)){setError('Confira o e-mail digitado.');return;}
  pending.current=true;setBusy(true);setError('');setMessage('');
  try{const result=await requestResetCode(()=>post('/auth/password-reset/request',{email:value}));
   if(result==='sent'){setCode('');setStep('code');setMessage(resetMessages.sent);}else setError(resetMessages[result]);}
  finally{pending.current=false;setBusy(false);}
 }
 async function checkCode(){
  if(pending.current)return;setError('');setMessage('');
  if(!resetCodeValid(code)){setError('O código tem 6 dígitos.');return;}
  pending.current=true;setBusy(true);
  try{const result=await verifyResetCode(()=>post('/auth/password-reset/verify',{email:email.trim(),code:code.trim()}));
   if(result==='verified'){setStep('password');setMessage(resetMessages.verified);}else setError(resetMessages[result]);}
  finally{pending.current=false;setBusy(false);}
 }
 async function saveNewPassword(){
  if(pending.current)return;setError('');
  if(!resetCodeValid(code)){setStep('code');return;}
  const problem=newPasswordProblem(password,confirm);if(problem){setError(problem);return;}
  pending.current=true;setBusy(true);
  try{const result=await confirmResetCode(()=>post('/auth/password-reset/confirm',{email:email.trim(),code:code.trim(),newPassword:password}));
   if(result==='done'){setPassword('');setConfirm('');setCode('');setMessage(resetMessages.done);router.replace('/entrar');}
   else if(result==='expired'){setPassword('');setConfirm('');setCode('');setStep('code');setMessage('');setError(resetMessages.expired);}
   else setError(resetMessages[result]);}
  finally{pending.current=false;setBusy(false);}
 }

 return <SafeAreaView style={s.screen}><ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
  <Text style={s.brand}>MLIVRE<Text style={s.purple}>TRABALHO</Text></Text>
  <Text style={s.title}>Esqueci minha senha</Text>
  <Text style={s.subtitle}>{step==='email'?'Informe o e-mail da sua conta. Vamos enviar um código de 6 dígitos.':step==='code'?`Digite o código de 6 dígitos enviado para ${email.trim()}.`:'Crie a nova senha da sua conta.'}</Text>
  {step==='email'?<>
   <TextInput accessibilityLabel="E-mail" autoCapitalize="none" keyboardType="email-address" autoComplete="email" editable={!busy} maxLength={320} value={email} onChangeText={setEmail} placeholder="E-mail" placeholderTextColor="#7A8495" style={s.input}/>
   <Pressable disabled={busy} accessibilityRole="button" accessibilityState={{disabled:busy,busy}} onPress={()=>void sendCode()} style={s.button}><Text style={s.buttonText}>{busy?'Enviando…':'ENVIAR CÓDIGO'}</Text></Pressable>
  </>:step==='code'?<>
   <TextInput accessibilityLabel="Código de 6 dígitos" keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" editable={!busy} maxLength={6} value={code} onChangeText={setCode} placeholder="Código" placeholderTextColor="#7A8495" style={s.input}/>
   <Pressable disabled={busy} accessibilityRole="button" accessibilityState={{disabled:busy,busy}} onPress={()=>void checkCode()} style={s.button}><Text style={s.buttonText}>{busy?'Conferindo…':'CONFIRMAR CÓDIGO'}</Text></Pressable>
   <Pressable disabled={busy} accessibilityRole="button" onPress={()=>{setCode('');setStep('email');setMessage('');setError('');}}><Text style={s.link}>Enviar outro código</Text></Pressable>
  </>:<>
   <TextInput accessibilityLabel="Nova senha" secureTextEntry editable={!busy} maxLength={128} value={password} onChangeText={setPassword} placeholder="Nova senha (mínimo 8 caracteres)" placeholderTextColor="#7A8495" style={s.input}/>
   <TextInput accessibilityLabel="Confirmar nova senha" secureTextEntry editable={!busy} maxLength={128} value={confirm} onChangeText={setConfirm} placeholder="Confirmar nova senha" placeholderTextColor="#7A8495" style={s.input}/>
   <Pressable disabled={busy} accessibilityRole="button" accessibilityState={{disabled:busy,busy}} onPress={()=>void saveNewPassword()} style={s.button}><Text style={s.buttonText}>{busy?'Salvando…':'SALVAR NOVA SENHA'}</Text></Pressable>
   <Pressable disabled={busy} accessibilityRole="button" onPress={()=>{setCode('');setPassword('');setConfirm('');setStep('email');setMessage('');setError('');}}><Text style={s.link}>Enviar outro código</Text></Pressable>
  </>}
  {message?<Text style={s.notice} accessibilityLiveRegion="polite">{message}</Text>:null}
  {error?<Text style={s.error} accessibilityLiveRegion="polite">{error}</Text>:null}
  <Pressable accessibilityRole="button" disabled={busy} onPress={()=>router.canGoBack()?router.back():router.replace('/entrar')}><Text style={s.back}>Voltar para entrar</Text></Pressable>
 </ScrollView></SafeAreaView>;
}

const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:'#FFFFFF'},content:{flexGrow:1,justifyContent:'center',padding:24,gap:14},
 brand:{fontSize:20,fontWeight:'900',color:'#111A35',marginBottom:8},purple:{color:'#651FFF'},
 title:{fontSize:30,fontWeight:'900',color:'#111A35'},subtitle:{fontSize:15,lineHeight:22,color:'#53617A',marginBottom:6},
 input:{borderWidth:1,borderColor:'#DCD8E8',backgroundColor:'#FFFFFF',borderRadius:12,padding:14,fontSize:17,color:'#111A35'},
 button:{padding:16,backgroundColor:'#651FFF',borderRadius:12,alignItems:'center',marginTop:4},buttonText:{color:'#FFFFFF',fontSize:16,fontWeight:'900'},
 link:{color:'#651FFF',fontSize:15,fontWeight:'800'},notice:{backgroundColor:'#F0EBFF',color:'#3B2A85',borderRadius:10,padding:12,fontSize:14},
 error:{color:'#B42318',fontSize:14},back:{color:'#53617A',fontSize:15,fontWeight:'700',marginTop:6},
});
