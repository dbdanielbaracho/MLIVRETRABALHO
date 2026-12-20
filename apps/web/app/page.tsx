'use client';

import {confirmsCandidateAssignment,confirmsTalentAddition,confirmsTalentRemoval} from './workforce-ack';
import {confirmsTeamMemberAddition,confirmsTeamMemberRemoval} from './team-membership-ack';
import {confirmsReplacementCreation,confirmsReplacementSelection} from './replacement-ack';
import {confirmSafetyStatus} from './safety-status-ack';
import {readStoredCompanySession,validateSigninCompanySession} from './stored-session';
import {publishCompanyTeam} from './team-publication';
import {publishCompanyJob} from './job-publication';
import {companySignupBody,companySignupError} from './company-signup';
import {PixPanel} from './pix-panel';
import {BillingProfilePanel,PaymentsPanel} from './invoices-panel';
import {CompanyNamesLoader,InicioPanel,type PaymentSummary} from './inicio-panel';
import {timeRange} from './inicio';
import {readSettledSection,failedSectionCount} from './independent-reads';
import { FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isAdminRole, isCompanyRole, localDateTimeToIso, reaisToCents, tenantHeaders, validateCompanyJobPreflight } from './web-contract';

type Membership={tenantId:string;role:string;displayName?:string;slug?:string};
type Session={accessToken:string;identity:{id:string;email:string};memberships:Membership[]};
type Dashboard={openJobs:number;confirmedWorkers:number;activeWorkers:number;completedAssignments:number};
type Analytics={jobsCreated:number;openJobs:number;jobsWithInterest:number;jobsWithConfirmation:number;completedAssignments:number;cancelledAssignments:number;interestToConfirmationRate:number|null;assignmentCompletionRate:number|null};
type Job={id:string;title:string;status:string;location?:string|null;workCity?:string|null;startsAt?:string|null;endsAt?:string|null;payCents?:number|null};
type Candidate={professionalId:string;displayName:string;homeCity?:string|null;primaryRole?:string|null;status?:string};
type Recommendation={professionalId:string;score:number;reasons?:string[]};
type Assignment={id:string;status:string;professionalId:string;professionalName:string;title:string;location?:string|null;startsAt?:string|null;endsAt?:string|null;replacementOpen?:boolean};
type CompletedAssignment={id:string;professionalId:string;professionalName:string;title:string;location?:string|null;completedAt?:string|null;ratingScore?:number|null;ratingComment?:string|null};
type PlannerRow={id:string;title:string;jobStatus:string;workCity?:string|null;startsAt?:string|null;interestCount:number;confirmedCount:number;activeCount:number;completedCount:number;cancelledCount:number};
type Team={id:string;name?:string;displayName?:string;memberCount?:number};
type TeamMember={professionalId:string;displayName:string;primaryRole?:string|null;homeCity?:string|null};
type Replacement={id:string;status:string;assignmentId?:string;reason?:string|null;createdAt?:string};
type ReplacementCandidate={professionalId:string;displayName:string;score:number;reasons?:string[]};
type TalentPool={pool:string;professionalId?:string;professionalName?:string};
type PaymentEvent={assignmentId:string;title:string;professionalName:string;payableCents:number|null;earningStatus:string|null;capturedCents:number;refundedCents:number;paidOutCents:number;reconciliationStatus:string};
type SafetyCase={id:string;status:string;createdAt?:string;category?:string};
type SafetyAppeal={id:string;safetyCaseId:string;status:string;createdAt?:string};
type Area='inicio'|'trabalhos'|'equipe'|'conta';
// Same four company areas, icons and subtitles as the agreed app layout (docs/referencias/baseline-mobile-original.png).
const AREAS:{key:Area;label:string;icon:string;hint:string}[]=[
  {key:'inicio',label:'Início',icon:'⌂',hint:'Visão geral e próximos trabalhos.'},
  {key:'trabalhos',label:'Trabalhos',icon:'▣',hint:'Publicar, gerenciar e acompanhar.'},
  {key:'equipe',label:'Equipe',icon:'♧',hint:'Profissionais e favoritos.'},
  {key:'conta',label:'Conta',icon:'☻',hint:'Pagamentos, faturas e configurações.'},
];
const ROLE_LABEL:Record<string,string>={owner:'Proprietário',admin:'Administrador',manager:'Gestor',professional:'Profissional'};
const initials=(name:string)=>name.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?';
const shortDate=(iso?:string|null)=>iso?new Date(iso).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'}):'—';
const brl=(c?:number|null)=>c==null?'—':(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const POOL_LABEL:Record<string,string>={preferred:'Favorito',network:'Rede',open:'Aberto'};
type TrabalhosView='vagas'|'publicar'|'completar'|'acompanhar'|'historico';
const JOB_STATUS:Record<string,string>={draft:'Rascunho',open:'Aberta',filled:'Preenchida',closed:'Encerrada',completed:'Concluída',cancelled:'Cancelada'};
const WORK_STATUS:Record<string,string>={confirmed:'Pendente',checked_in:'Check-in realizado',in_progress:'Trabalhando agora',checked_out:'Check-out realizado',completed:'Concluído',cancelled:'Cancelado'};
type ContaView='pagamentos'|'cobranca'|'seguranca';
type SectionReadState='loading'|'ready'|'unavailable'|'not_requested';
const API=(process.env.NEXT_PUBLIC_API_BASE_URL||'https://mlivretrabalho.predibeacon.com').replace(/\/$/,'');

const READ_TIMEOUT_MS=15000;
const MUTATION_TIMEOUT_MESSAGE='A operação não respondeu no prazo. O resultado pode ser desconhecido. Atualize os dados antes de qualquer novo envio.';

async function withinMutationDeadline<T>(operation:()=>Promise<T>):Promise<T>{
  let deadline:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([operation(),new Promise<never>((_,reject)=>{deadline=setTimeout(()=>reject(new Error(MUTATION_TIMEOUT_MESSAGE)),READ_TIMEOUT_MS)})]);}
  finally{if(deadline!==undefined)clearTimeout(deadline);}
}

async function remove(path:string,session:Session,tenantId:string):Promise<unknown>{
  const r=await fetch(`${API}${path}`,{method:'DELETE',headers:tenantHeaders(session.accessToken,tenantId)});
  if(!r.ok)throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function mutate<T>(path:string,session:Session,tenantId:string,body:unknown):Promise<T>{
  const r=await fetch(`${API}${path}`,{method:'POST',headers:{...tenantHeaders(session.accessToken,tenantId),'content-type':'application/json'},body:JSON.stringify(body)});
  if(!r.ok)throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

async function api<T>(path:string,session:Session,tenantId?:string):Promise<T>{
  const headers=tenantHeaders(session.accessToken,tenantId);
  const r=await fetch(`${API}${path}`,{headers,cache:'no-store'});
  if(!r.ok)throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

export default function Home(){
  const [session,setSession]=useState<Session|null>(null);
  const [tenantId,setTenantId]=useState('');
  const [dashboard,setDashboard]=useState<Dashboard|null>(null);
  const [analytics,setAnalytics]=useState<Analytics|null>(null);
  const [planner,setPlanner]=useState<PlannerRow[]>([]);
  const [jobs,setJobs]=useState<Job[]>([]);
  const [assignments,setAssignments]=useState<Assignment[]>([]);
  const [selectedJobId,setSelectedJobId]=useState('');
  const [candidates,setCandidates]=useState<Candidate[]>([]);
  const [recommendations,setRecommendations]=useState<Recommendation[]>([]);
  const [completed,setCompleted]=useState<CompletedAssignment[]>([]);
  const [teams,setTeams]=useState<Team[]>([]);
  const [selectedTeamId,setSelectedTeamId]=useState('');
  const [teamMembers,setTeamMembers]=useState<TeamMember[]>([]);
  const [replacements,setReplacements]=useState<Replacement[]>([]);
  const [selectedReplacementId,setSelectedReplacementId]=useState('');
  const [replacementCandidates,setReplacementCandidates]=useState<ReplacementCandidate[]>([]);
  const [talentPools,setTalentPools]=useState<TalentPool[]>([]);
  const [payments,setPayments]=useState<PaymentEvent[]>([]);
  const [safetyCases,setSafetyCases]=useState<SafetyCase[]>([]);
  const [safetyAppeals,setSafetyAppeals]=useState<SafetyAppeal[]>([]);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const [revision,setRevision]=useState(0);
  const [sectionReads,setSectionReads]=useState<{key:string;states:SectionReadState[]}>({key:'',states:[]});

  useEffect(()=>{let raw:string|null;try{raw=sessionStorage.getItem('mlivre:web:session');}catch{return;}if(!raw)return;const stored=readStoredCompanySession(raw);if(!stored){try{sessionStorage.removeItem('mlivre:web:session');}catch{}return;}setSession(stored);setTenantId(stored.memberships[0].tenantId);},[]);
  const membership=useMemo(()=>session?.memberships.find(m=>m.tenantId===tenantId),[session,tenantId]);
  const mutationContextKey=session?[session.accessToken,session.identity.id,tenantId,membership?.role||''].join('\u0000'):'';
  const mutationContext=useRef({key:mutationContextKey,mounted:false});
  const signinAttempt=useRef(0);
  useLayoutEffect(()=>{
    mutationContext.current={key:mutationContextKey,mounted:true};
    return()=>{if(mutationContext.current.key===mutationContextKey)mutationContext.current.mounted=false};
  },[mutationContextKey]);
  const isCurrentMutation=(key:string)=>mutationContext.current.mounted&&mutationContext.current.key===key;
  const readContextKey=mutationContextKey+'\u0000'+revision;
  const sectionReadState=(index:number):SectionReadState=>index>=9&&!isAdminRole(membership?.role)?'not_requested':sectionReads.key===readContextKey?(sectionReads.states[index]||'loading'):'loading';
  const sectionCount=(index:number,rows:unknown[])=>sectionReadState(index)==='ready'?rows.length:'—';
  const sectionEmptyMessage=(index:number,empty:string)=>{
    const state=sectionReadState(index);
    return state==='ready'?empty:state==='loading'?'Carregando dados…':state==='not_requested'?'Dados não consultados para este papel.':'Não foi possível carregar esta seção. Atualize os dados.';
  };

  useEffect(()=>{
    if(!session||!tenantId){setSectionReads({key:'',states:[]});setDashboard(null);setAnalytics(null);setPlanner([]);setJobs([]);setAssignments([]);setCompleted([]);setTeams([]);setReplacements([]);setTalentPools([]);setPayments([]);setSafetyCases([]);setSafetyAppeals([]);return;}
    let current=true;
    const admin=isAdminRole(membership?.role);
    const readStates=(state:SectionReadState):SectionReadState[]=>Array.from({length:12},(_,index)=>index>=9&&!admin?'not_requested':state);
    setSectionReads({key:readContextKey,states:readStates('loading')});
    setDashboard(null);setAnalytics(null);setPlanner([]);setJobs([]);setAssignments([]);setCompleted([]);setTeams([]);setReplacements([]);setTalentPools([]);setPayments([]);setSafetyCases([]);setSafetyAppeals([]);
    setLoading(true);setError('');
    const deadline=setTimeout(()=>{if(!current)return;current=false;setSectionReads({key:readContextKey,states:readStates('unavailable')});setError('O tempo de leitura da operação expirou. Use Atualizar dados para tentar novamente.');setLoading(false)},READ_TIMEOUT_MS);
    Promise.allSettled([
      api<Dashboard>('/v1/company/dashboard',session,tenantId),
      api<Analytics>('/v1/company/analytics',session,tenantId),
      api<PlannerRow[]>('/v1/company/planner',session,tenantId),
      api<Job[]>('/v1/company/jobs',session,tenantId),
      api<Assignment[]>('/v1/company/dashboard/assignments',session,tenantId),
      api<CompletedAssignment[]>('/v1/company/dashboard/completed',session,tenantId),
      api<Team[]>('/v1/company/teams',session,tenantId),
      api<Replacement[]>('/v1/company/replacements',session,tenantId),
      api<TalentPool[]>('/v1/company/talent-pools',session,tenantId),
      admin?api<PaymentEvent[]>('/v1/company/payment-events/reconciliation',session,tenantId):Promise.resolve([]),
      admin?api<SafetyCase[]>('/v1/company/safety-cases',session,tenantId):Promise.resolve([]),
      admin?api<SafetyAppeal[]>('/v1/company/safety-appeals',session,tenantId):Promise.resolve([])
    ]).then(results=>{if(!current)return;
      setSectionReads({key:readContextKey,states:results.map((result,index)=>index>=9&&!admin?'not_requested':result.status==='fulfilled'?'ready':'unavailable')});
      const read=<T,>(index:number,fallback:T)=>readSettledSection<T>(results,index,fallback);
      setDashboard(read<Dashboard|null>(0,null));setAnalytics(read<Analytics|null>(1,null));setPlanner(read<PlannerRow[]>(2,[]));setJobs(read<Job[]>(3,[]));setAssignments(read<Assignment[]>(4,[]));setCompleted(read<CompletedAssignment[]>(5,[]));setTeams(read<Team[]>(6,[]));setReplacements(read<Replacement[]>(7,[]));setTalentPools(read<TalentPool[]>(8,[]));setPayments(read<PaymentEvent[]>(9,[]));setSafetyCases(read<SafetyCase[]>(10,[]));setSafetyAppeals(read<SafetyAppeal[]>(11,[]));
      const failed=failedSectionCount(results);
      if(failed)setError(`${failed} seção(ões) da operação não puderam ser carregadas. Atualize os dados para tentar novamente.`);
    }).finally(()=>{clearTimeout(deadline);if(current)setLoading(false)});
    return()=>{current=false;clearTimeout(deadline)};
  },[session,tenantId,membership?.role,revision]);

  useEffect(()=>{
    if(!session||!tenantId||!selectedJobId){setCandidates([]);setRecommendations([]);return;}
    let current=true;setCandidates([]);setRecommendations([]);setError('');
    const deadline=setTimeout(()=>{if(!current)return;current=false;setError('O tempo de leitura de candidatos expirou. Use Atualizar dados para tentar novamente.')},READ_TIMEOUT_MS);
    Promise.allSettled([api<Candidate[]>(`/v1/company/jobs/${selectedJobId}/candidates`,session,tenantId),api<Recommendation[]>(`/v1/company/jobs/${selectedJobId}/recommendations`,session,tenantId)]).then(results=>{if(!current)return;setCandidates(readSettledSection<Candidate[]>(results,0,[]));setRecommendations(readSettledSection<Recommendation[]>(results,1,[]));const failed=failedSectionCount(results);if(failed)setError(`${failed} consulta(s) de candidatos ou recomendações falharam. Atualize os dados para tentar novamente.`);}).finally(()=>{clearTimeout(deadline)});
    return()=>{current=false;clearTimeout(deadline)};
  },[session,tenantId,selectedJobId,revision]);

  useEffect(()=>{
    if(!session||!tenantId||!selectedTeamId){setTeamMembers([]);return;}
    let current=true;setTeamMembers([]);setError('');
    const deadline=setTimeout(()=>{if(!current)return;current=false;setError('O tempo de leitura de membros da equipe expirou. Use Atualizar dados para tentar novamente.')},READ_TIMEOUT_MS);
    api<TeamMember[]>(`/v1/company/teams/${selectedTeamId}/members`,session,tenantId).then(rows=>{if(current)setTeamMembers(rows)}).catch(e=>{if(current)setError(e instanceof Error?e.message:'Falha ao carregar membros')}).finally(()=>{clearTimeout(deadline)});
    return()=>{current=false;clearTimeout(deadline)};
  },[session,tenantId,selectedTeamId,revision]);

  const [authMode,setAuthMode]=useState<'signin'|'signup'|'reset'>('signin');
  const [pixFor,setPixFor]=useState<CompletedAssignment|null>(null);
  const [area,setArea]=useState<Area>('inicio');
  const [contaView,setContaView]=useState<ContaView>('pagamentos');
  const [trabalhosView,setTrabalhosView]=useState<TrabalhosView>('vagas');
  const [teamTab,setTeamTab]=useState<'recomendados'|'disponiveis'>('recomendados');
  const [equipeView,setEquipeView]=useState<'profissionais'|'favoritos'|'equipes'>('profissionais');
  const [resetStep,setResetStep]=useState<'email'|'code'|'password'>('email');
  const [resetEmail,setResetEmail]=useState('');
  const [authNotice,setAuthNotice]=useState('');
  // "Esqueci minha senha" in 3 steps: e-mail → code (checked by the API) → new password.
  // The API answers the same for unknown e-mails, and the new password is accepted only with the right code.
  async function requestReset(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setError('');setAuthNotice('');const email=String(new FormData(event.currentTarget).get('email')??'').trim();
    setLoading(true);
    try{
      const response=await fetch(`${API}/v1/auth/password-reset/request`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email}),signal:AbortSignal.timeout(READ_TIMEOUT_MS)});
      if(response.status===202){setResetEmail(email);setResetCode('');setResetStep('code');setAuthNotice('Se houver uma conta com este e-mail, enviamos um código de 6 dígitos. Confira também a caixa de spam.');}
      else setError(response.status===400?'Confira o e-mail digitado.':response.status===503?'A recuperação de senha está indisponível no momento. Tente mais tarde.':'Não foi possível enviar agora. Tente novamente.');
    }catch{setError('Não foi possível enviar agora. Tente novamente.');}finally{setLoading(false);}
  }
  async function verifyReset(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setError('');setAuthNotice('');const code=String(new FormData(event.currentTarget).get('code')??'').trim();
    if(!/^\d{6}$/.test(code)){setError('O código tem 6 dígitos.');return;}
    setLoading(true);
    try{
      const response=await fetch(`${API}/v1/auth/password-reset/verify`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:resetEmail,code}),signal:AbortSignal.timeout(READ_TIMEOUT_MS)});
      if(response.ok){setResetCode(code);setResetStep('password');setAuthNotice('Código confirmado. Agora crie a nova senha.');}
      else setError('Código inválido ou vencido. Confira o e-mail ou peça um novo código.');
    }catch{setError('Não foi possível conferir o código agora. Tente novamente.');}finally{setLoading(false);}
  }
  async function confirmReset(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setError('');const fd=new FormData(event.currentTarget);const newPassword=String(fd.get('newPassword')??''),confirmPassword=String(fd.get('confirmPassword')??'');
    if(!/^\d{6}$/.test(resetCode)){setResetStep('code');return;}
    if(newPassword.length<8){setError('A nova senha precisa ter pelo menos 8 caracteres.');return;}
    if(newPassword!==confirmPassword){setError('As senhas não conferem.');return;}
    setLoading(true);
    try{
      const response=await fetch(`${API}/v1/auth/password-reset/confirm`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:resetEmail,code:resetCode,newPassword}),signal:AbortSignal.timeout(READ_TIMEOUT_MS)});
      if(response.ok){setResetCode('');setAuthMode('signin');setResetStep('email');setAuthNotice('Senha alterada. Entre com a nova senha.');}
      else{setResetCode('');setResetStep('code');setAuthNotice('');setError('O código venceu ou já foi usado. Peça um novo código.');}
    }catch{setError('Não foi possível salvar agora. Tente novamente.');}finally{setLoading(false);}
  }
  const [companyNames,setCompanyNames]=useState<Record<string,string>>({});
  const [paymentSummary,setPaymentSummary]=useState<PaymentSummary|null>(null);
  const [resetCode,setResetCode]=useState('');
  async function signin(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const fd=new FormData(e.currentTarget);
    await signinWith(fd.get('email'),fd.get('password'));
  }

  async function signup(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setError('');
    const fd=new FormData(e.currentTarget);
    const built=companySignupBody({email:fd.get('email'),password:fd.get('password'),confirmPassword:fd.get('confirmPassword'),workspaceName:fd.get('workspaceName')});
    if(!built.ok){setError(built.error);return;}
    setLoading(true);
    const attempt=++signinAttempt.current;
    let deadline:ReturnType<typeof setTimeout>|undefined;
    try{
      await Promise.race([
        (async()=>{
          const r=await fetch(`${API}/v1/auth/signup`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(built.body)});
          if(!r.ok){let message:unknown;try{message=((await r.json()) as {message?:unknown}).message;}catch{}throw new Error(companySignupError(r.status,message));}
        })(),
        new Promise<never>((_,reject)=>{deadline=setTimeout(()=>reject(new Error('O cadastro não respondeu no prazo. Tente entrar com o e-mail e a senha antes de tentar de novo.')),READ_TIMEOUT_MS)})
      ]);
    }catch(e){clearTimeout(deadline);if(attempt===signinAttempt.current&&mutationContext.current.mounted){setError(e instanceof Error?e.message:'Falha no cadastro');setLoading(false);}return;}
    clearTimeout(deadline);
    if(attempt!==signinAttempt.current||!mutationContext.current.mounted)return;
    await signinWith(built.body.email,built.body.password);
  }

  async function signinWith(email:FormDataEntryValue|string|null,password:FormDataEntryValue|string|null){
    setLoading(true);setError('');
    const attempt=++signinAttempt.current;
    let deadline:ReturnType<typeof setTimeout>|undefined;
    try{
      const response:unknown=await Promise.race([
        (async()=>{
          const r=await fetch(`${API}/v1/auth/signin`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password})});
          if(attempt!==signinAttempt.current||!mutationContext.current.mounted)return;
          if(!r.ok)throw new Error(r.status===429?'Muitas tentativas. Tente novamente mais tarde.':r.status===401?'E-mail ou senha inválidos.':`Não foi possível concluir o login (HTTP ${r.status}). Tente novamente.`);
          return r.json();
        })(),
        new Promise<never>((_,reject)=>{deadline=setTimeout(()=>reject(new Error('O tempo de login expirou. Tente novamente.')),READ_TIMEOUT_MS)})
      ]);
      if(attempt!==signinAttempt.current||!mutationContext.current.mounted)return;
      const normalized=validateSigninCompanySession(response);
      if(!normalized)throw new Error('Não foi possível validar a sessão empresarial. Entre novamente.');
      try{sessionStorage.setItem('mlivre:web:session',JSON.stringify(normalized));}catch{/* Valid API session remains usable in memory when browser storage is unavailable. */}
      setSession(normalized);setTenantId(normalized.memberships[0].tenantId);
    }catch(e){if(attempt===signinAttempt.current&&mutationContext.current.mounted)setError(e instanceof Error?e.message:'Falha no login');}finally{clearTimeout(deadline);if(attempt===signinAttempt.current&&mutationContext.current.mounted)setLoading(false);}
  }

  async function createJob(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!session||!tenantId)return;setLoading(true);setError('');
    const context=mutationContextKey;const form=e.currentTarget;const fd=new FormData(form);
    try{
      // "Publicar trabalho" (documento mestre): Função, Data, Horário (fim antes do início = dia seguinte), Quantidade.
      const day=String(fd.get('date')??''),from=String(fd.get('startTime')??''),to=String(fd.get('endTime')??'');
      let startsLocal=fd.get('startsAt'),endsLocal=fd.get('endsAt');
      if(day&&from&&to){const next=new Date(day+'T00:00');next.setDate(next.getDate()+1);const nextDay=next.getFullYear()+'-'+String(next.getMonth()+1).padStart(2,'0')+'-'+String(next.getDate()).padStart(2,'0');startsLocal=day+'T'+from;endsLocal=(to<=from?nextDay:day)+'T'+to;}
      const role=fd.get('requiredRole'),title=String(fd.get('title')??'').trim()?fd.get('title'):role;
      const body={title,requiredRole:role,location:fd.get('location'),workCity:fd.get('workCity'),startsAt:localDateTimeToIso(startsLocal),endsAt:localDateTimeToIso(endsLocal),payCents:reaisToCents(fd.get('payReais'))};
      const validationError=validateCompanyJobPreflight(body);
      if(validationError)throw new Error(validationError);
      const quantity=Math.min(20,Math.max(1,Math.trunc(Number(fd.get('quantity')??1))||1));
      // One vaga per professional: quantity N publishes N vagas with the same data, one at a time.
      for(let published=0;published<quantity;published++){
        const result=await withinMutationDeadline(()=>publishCompanyJob(payload=>fetch(`${API}/v1/company/jobs`,{method:'POST',headers:{...tenantHeaders(session.accessToken,tenantId),'content-type':'application/json'},body:JSON.stringify(payload)}),body));
        if(!isCurrentMutation(context))return;
        if(result.status!=='created'){if(published>0){setRevision(x=>x+1);throw new Error(`${published} de ${quantity} vagas publicadas. A seguinte não foi confirmada; confira as vagas antes de publicar de novo.`);}throw new Error(result.httpStatus?`HTTP ${result.httpStatus}`:'A publicação não foi confirmada. Seus dados foram mantidos. Atualize os dados e confira as vagas antes de qualquer novo envio.');}
      }
      form.reset();setRevision(x=>x+1);setTrabalhosView('vagas');
    }catch(err){if(isCurrentMutation(context))setError(err instanceof Error?err.message:'Falha ao criar vaga');}finally{if(isCurrentMutation(context))setLoading(false);}
  }

  async function createTeam(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!session||!tenantId)return;setLoading(true);setError('');
    const context=mutationContextKey;const form=e.currentTarget;const fd=new FormData(form);
    try{
      const result=await withinMutationDeadline(()=>publishCompanyTeam(body=>fetch(`${API}/v1/company/teams`,{method:'POST',headers:{...tenantHeaders(session.accessToken,tenantId),'content-type':'application/json'},body:JSON.stringify(body)}),{name:fd.get('name')}));
      if(!isCurrentMutation(context))return;
      if(result.status!=='created')throw new Error(result.httpStatus?`HTTP ${result.httpStatus}`:'A criação da equipe não foi confirmada. Seus dados foram mantidos. Atualize os dados e confira as equipes antes de qualquer novo envio.');
      form.reset();setRevision(x=>x+1);
    }
    catch(err){if(isCurrentMutation(context))setError(err instanceof Error?err.message:'Falha ao criar equipe');}finally{if(isCurrentMutation(context))setLoading(false);}
  }

  async function addTeamMember(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!session||!tenantId||!selectedTeamId)return;const fd=new FormData(e.currentTarget);const professionalId=String(fd.get('professionalId')||'');if(!professionalId)return;
    const context=mutationContextKey;setLoading(true);setError('');try{const result=await withinMutationDeadline(()=>mutate(`/v1/company/teams/${selectedTeamId}/members`,session,tenantId,{professionalId}));if(!isCurrentMutation(context))return;if(!confirmsTeamMemberAddition(result,selectedTeamId,professionalId))throw new Error('A inclusão do membro não foi confirmada. Atualize os dados e confira a equipe antes de qualquer novo envio.');setRevision(x=>x+1);}catch(err){if(isCurrentMutation(context))setError(err instanceof Error?err.message:'Falha ao adicionar membro');}finally{if(isCurrentMutation(context))setLoading(false);}
  }

  async function removeTeamMember(professionalId:string){
    if(!session||!tenantId||!selectedTeamId)return;const context=mutationContextKey;setLoading(true);setError('');try{const result=await withinMutationDeadline(async()=>{const response=await fetch(`${API}/v1/company/teams/${selectedTeamId}/members/${encodeURIComponent(professionalId)}`,{method:'DELETE',headers:tenantHeaders(session.accessToken,tenantId)});if(!response.ok)throw new Error(`HTTP ${response.status}`);return response.json() as Promise<unknown>});if(!isCurrentMutation(context))return;if(!confirmsTeamMemberRemoval(result))throw new Error('A remoção do membro não foi confirmada. Atualize os dados e confira a equipe antes de qualquer novo envio.');setRevision(x=>x+1);}catch(err){if(isCurrentMutation(context))setError(err instanceof Error?err.message:'Falha ao remover membro');}finally{if(isCurrentMutation(context))setLoading(false);}
  }

  useEffect(()=>{
    if(!session||!tenantId||!selectedReplacementId){setReplacementCandidates([]);return;}
    let current=true;setReplacementCandidates([]);setError('');
    const deadline=setTimeout(()=>{if(!current)return;current=false;setError('O tempo de leitura de candidatos à substituição expirou. Use Atualizar dados para tentar novamente.')},READ_TIMEOUT_MS);
    api<ReplacementCandidate[]>(`/v1/company/replacements/${selectedReplacementId}/candidates`,session,tenantId).then(rows=>{if(current)setReplacementCandidates(rows)}).catch(e=>{if(current)setError(e instanceof Error?e.message:'Falha ao carregar candidatos')}).finally(()=>{clearTimeout(deadline)});
    return()=>{current=false;clearTimeout(deadline)};
  },[session,tenantId,selectedReplacementId,revision]);

  async function confirmCandidate(professionalId:string){
    if(!session||!tenantId||!selectedJobId)return;const context=mutationContextKey;setLoading(true);setError('');try{const result=await withinMutationDeadline(()=>mutate(`/v1/company/jobs/${selectedJobId}/confirm`,session,tenantId,{professionalId}));if(!isCurrentMutation(context))return;if(!confirmsCandidateAssignment(result,selectedJobId,professionalId,tenantId))throw new Error('A alocação do profissional não foi confirmada. Atualize os dados e confira os trabalhos antes de qualquer novo envio.');setRevision(x=>x+1);}catch(err){if(isCurrentMutation(context))setError(err instanceof Error?err.message:'Falha ao confirmar profissional');}finally{if(isCurrentMutation(context))setLoading(false);}
  }

  async function updateSafetyCase(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!session||!tenantId||!isAdminRole(membership?.role))return;const form=e.currentTarget;const fd=new FormData(form);const id=String(fd.get('caseId')||'');if(!id)return;
    const context=mutationContextKey;setLoading(true);setError('');try{
      const result=await withinMutationDeadline(()=>confirmSafetyStatus(body=>fetch(`${API}/v1/company/safety-cases/${id}/status`,{method:'POST',headers:{...tenantHeaders(session.accessToken,tenantId),'content-type':'application/json'},body:JSON.stringify(body)}),id,{status:fd.get('status'),note:fd.get('note')}));
      if(!isCurrentMutation(context))return;
      if(result.status!=='confirmed')throw new Error(result.httpStatus?`HTTP ${result.httpStatus}`:'A revisão do caso não foi confirmada. Seus dados foram mantidos. Atualize os dados e confira os registros antes de qualquer novo envio.');
      form.reset();setRevision(x=>x+1);
    }catch(err){if(isCurrentMutation(context))setError(err instanceof Error?err.message:'Falha ao revisar caso');}finally{if(isCurrentMutation(context))setLoading(false);}
  }

  async function updateSafetyAppeal(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!session||!tenantId||!isAdminRole(membership?.role))return;const form=e.currentTarget;const fd=new FormData(form);const id=String(fd.get('appealId')||'');if(!id)return;
    const context=mutationContextKey;setLoading(true);setError('');try{
      const result=await withinMutationDeadline(()=>confirmSafetyStatus(body=>fetch(`${API}/v1/company/safety-appeals/${id}/status`,{method:'POST',headers:{...tenantHeaders(session.accessToken,tenantId),'content-type':'application/json'},body:JSON.stringify(body)}),id,{status:fd.get('status'),note:fd.get('note')}));
      if(!isCurrentMutation(context))return;
      if(result.status!=='confirmed')throw new Error(result.httpStatus?`HTTP ${result.httpStatus}`:'A revisão do recurso não foi confirmada. Seus dados foram mantidos. Atualize os dados e confira os registros antes de qualquer novo envio.');
      form.reset();setRevision(x=>x+1);
    }catch(err){if(isCurrentMutation(context))setError(err instanceof Error?err.message:'Falha ao revisar recurso');}finally{if(isCurrentMutation(context))setLoading(false);}
  }

  async function requestReplacement(assignmentId:string){
    if(!session||!tenantId)return;const context=mutationContextKey;setLoading(true);setError('');try{const r=await withinMutationDeadline(()=>mutate<Replacement>(`/v1/company/replacements/${assignmentId}`,session,tenantId,{reason:'Solicitação operacional via console Web'}));if(!isCurrentMutation(context))return;if(!confirmsReplacementCreation(r,assignmentId))throw new Error('A solicitação de substituição não foi confirmada. Atualize os dados e confira os pedidos antes de qualquer novo envio.');setSelectedReplacementId(r.id);setRevision(x=>x+1);}catch(err){if(isCurrentMutation(context))setError(err instanceof Error?err.message:'Falha ao abrir substituição');}finally{if(isCurrentMutation(context))setLoading(false);}
  }

  async function selectReplacement(professionalId:string){
    if(!session||!tenantId||!selectedReplacementId)return;const context=mutationContextKey;const originalAssignmentId=replacements.find(r=>r.id===selectedReplacementId)?.assignmentId;setLoading(true);setError('');try{const result=await withinMutationDeadline(()=>mutate(`/v1/company/replacements/${selectedReplacementId}/select`,session,tenantId,{professionalId}));if(!isCurrentMutation(context))return;if(!confirmsReplacementSelection(result,selectedReplacementId,originalAssignmentId,professionalId))throw new Error('A seleção de substituto não foi confirmada. Atualize os dados e confira os pedidos antes de qualquer novo envio.');setSelectedReplacementId('');setRevision(x=>x+1);}catch(err){if(isCurrentMutation(context))setError(err instanceof Error?err.message:'Falha ao confirmar substituto');}finally{if(isCurrentMutation(context))setLoading(false);}
  }

  async function addTalentPool(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!session||!tenantId)return;const context=mutationContextKey;const fd=new FormData(e.currentTarget);setLoading(true);setError('');try{const body={professionalId:fd.get('professionalId'),pool:fd.get('pool')};const result=await withinMutationDeadline(()=>mutate('/v1/company/talent-pools',session,tenantId,body));if(!isCurrentMutation(context))return;if(!confirmsTalentAddition(result,body.professionalId,body.pool))throw new Error('A inclusão no talent pool não foi confirmada. Atualize os dados e confira os registros antes de qualquer novo envio.');setRevision(x=>x+1);}catch(err){if(isCurrentMutation(context))setError(err instanceof Error?err.message:'Falha ao atualizar talent pool');}finally{if(isCurrentMutation(context))setLoading(false);}
  }

  async function removeTalentPool(pool:string,professionalId:string){
    if(!session||!tenantId)return;const context=mutationContextKey;setLoading(true);setError('');try{const result=await withinMutationDeadline(()=>remove(`/v1/company/talent-pools/${encodeURIComponent(pool)}/${encodeURIComponent(professionalId)}`,session,tenantId));if(!isCurrentMutation(context))return;if(!confirmsTalentRemoval(result))throw new Error('A remoção do talent pool não foi confirmada. Atualize os dados e confira os registros antes de qualquer novo envio.');setRevision(x=>x+1);}catch(err){if(isCurrentMutation(context))setError(err instanceof Error?err.message:'Falha ao remover talent pool');}finally{if(isCurrentMutation(context))setLoading(false);}
  }

  async function signout(){
    const token=session?.accessToken;signinAttempt.current++;
    try{sessionStorage.removeItem('mlivre:web:session');}catch{}setSession(null);setTenantId('');setDashboard(null);setAnalytics(null);setPlanner([]);setJobs([]);setAssignments([]);setSelectedJobId('');setCandidates([]);setRecommendations([]);setCompleted([]);setTeams([]);setSelectedTeamId('');setTeamMembers([]);setReplacements([]);setSelectedReplacementId('');setReplacementCandidates([]);setTalentPools([]);setPayments([]);setSafetyCases([]);setSafetyAppeals([]);setArea('inicio');setContaView('pagamentos');setTrabalhosView('vagas');setEquipeView('profissionais');setPaymentSummary(null);setCompanyNames({});setError('');setLoading(false);
    if(token){void fetch(`${API}/v1/auth/signout`,{method:'POST',headers:{Authorization:`Bearer ${token}`}}).catch(()=>undefined);}
  }

  if(!session)return <main className="authPage"><section className="authCard">
    <p className="brand">MLIVRE<span>TRABALHO</span></p>
    <h1>{authMode==='signin'?'Entrar':authMode==='signup'?'Criar conta de empresa':'Esqueci minha senha'}</h1>
    <p className="muted">{authMode==='reset'?(resetStep==='email'?'Informe o e-mail da sua conta. Vamos enviar um código de 6 dígitos.':resetStep==='code'?`Digite o código de 6 dígitos enviado para ${resetEmail}.`:'Crie a nova senha da sua conta.'):'Console da empresa'}</p>
    {authMode==='signin'?<form onSubmit={signin}><label>E-mail<input name="email" type="email" required autoComplete="username"/></label><label>Senha<input name="password" type="password" required minLength={8} autoComplete="current-password"/></label><button className="appButton" disabled={loading}>{loading?'ENTRANDO…':'ENTRAR'}</button></form>
    :authMode==='signup'?<form onSubmit={signup}><label>Nome da empresa<input name="workspaceName" required maxLength={120} autoComplete="organization"/></label><label>E-mail<input name="email" type="email" required autoComplete="username"/></label><label>Senha<input name="password" type="password" required minLength={8} autoComplete="new-password"/></label><label>Confirmar senha<input name="confirmPassword" type="password" required minLength={8} autoComplete="new-password"/></label><button className="appButton" disabled={loading}>{loading?'CRIANDO CONTA…':'CRIAR CONTA DE EMPRESA'}</button></form>
    :resetStep==='email'?<form onSubmit={requestReset}><label>E-mail<input name="email" type="email" required autoComplete="username" defaultValue={resetEmail}/></label><button className="appButton" disabled={loading}>{loading?'ENVIANDO…':'ENVIAR CÓDIGO'}</button></form>
    :resetStep==='code'?<form onSubmit={verifyReset}><label>Código<input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code" placeholder="000000"/></label><button className="appButton" disabled={loading}>{loading?'CONFERINDO…':'CONFIRMAR CÓDIGO'}</button></form>
    :<form onSubmit={confirmReset}><label>Nova senha<input name="newPassword" type="password" required minLength={8} autoComplete="new-password"/></label><label>Confirmar nova senha<input name="confirmPassword" type="password" required minLength={8} autoComplete="new-password"/></label><button className="appButton" disabled={loading}>{loading?'SALVANDO…':'SALVAR NOVA SENHA'}</button></form>}
    {authNotice&&<p className="notice" aria-live="polite">{authNotice}</p>}{error&&<p role="alert" className="error">{error}</p>}
    <div className="authLinks">
      {authMode==='signin'?<button type="button" className="textButton" disabled={loading} onClick={()=>{setError('');setAuthNotice('');setResetCode('');setResetStep('email');setAuthMode('reset');}}>Esqueci minha senha</button>:null}
      {authMode==='reset'&&resetStep!=='email'?<button type="button" className="textButton" disabled={loading} onClick={()=>{setError('');setAuthNotice('');setResetCode('');setResetStep('email');}}>Enviar outro código</button>:null}
      <button type="button" className="textButton" disabled={loading} onClick={()=>{setError('');setAuthNotice('');setAuthMode(authMode==='signin'?'signup':'signin');}}>{authMode==='signin'?'Não tem conta? Criar conta de empresa':'Voltar para entrar'}</button>
    </div>
  </section></main>;

  return <main className="app">
    <CompanyNamesLoader api={API} token={session.accessToken} onNames={setCompanyNames}/>
    <aside className="sidebar" aria-label="Áreas da empresa">
      <p className="brand">MLIVRE<span>TRABALHO</span></p>
      <p className="areasTitle">4 áreas principais</p>
      <nav>{AREAS.map(a=><button type="button" key={a.key} className={'areaLink'+(area===a.key?' active':'')} aria-current={area===a.key?'page':undefined} onClick={()=>setArea(a.key)}><span className="areaIcon" aria-hidden="true">{a.icon}</span><span><b>{a.label}</b><small>{a.hint}</small></span></button>)}</nav>
    </aside>
    <div className="shell content">
    <header className="top"><div><h1>{AREAS.find(a=>a.key===area)?.label}</h1><p>{session.identity.email} · {ROLE_LABEL[membership?.role??'']??membership?.role}</p></div><div className="actions"><select aria-label="Empresa ativa" value={tenantId} onChange={e=>{const nextTenantId=e.target.value;if(nextTenantId===tenantId)return;setSelectedJobId('');setCandidates([]);setRecommendations([]);setSelectedTeamId('');setTeamMembers([]);setSelectedReplacementId('');setReplacementCandidates([]);setTenantId(nextTenantId);}}>{session.memberships.map(m=><option value={m.tenantId} key={m.tenantId}>{companyNames[m.tenantId]||m.displayName||'Empresa'} · {ROLE_LABEL[m.role]??m.role}</option>)}</select><button className="secondary" disabled={loading} onClick={()=>setRevision(x=>x+1)}>Atualizar dados</button><button className="secondary" onClick={signout}>Sair</button></div></header>
    {error&&<p role="alert" className="error">{error}</p>}
    {loading&&<p>Atualizando dados…</p>}
    <div className="area" hidden={area!=='inicio'}>
    <InicioPanel companyName={companyNames[tenantId]??null} planner={planner} jobs={jobs} plannerReady={sectionReadState(2)==='ready'} payment={paymentSummary}
      onOpenJobs={()=>{setTrabalhosView('acompanhar');setArea('trabalhos');}} onPublish={()=>{setTrabalhosView('publicar');setArea('trabalhos');}} onTeam={()=>{setEquipeView('profissionais');setArea('equipe');}} onFavorites={()=>{setEquipeView('favoritos');setArea('equipe');}} onHistory={()=>{setTrabalhosView('historico');setArea('trabalhos');}}
      onPay={()=>{setContaView('pagamentos');setArea('conta');}} onCompleteTeam={jobId=>{setSelectedJobId(jobId);setTrabalhosView('completar');setArea('trabalhos');}}/>
    <h2 className="sectionTitle">Resumo da operação</h2>
    <section className="grid metrics">
      <article className="card"><span>Vagas abertas</span><strong>{dashboard?.openJobs??'—'}</strong></article>
      <article className="card"><span>Confirmados</span><strong>{dashboard?.confirmedWorkers??'—'}</strong></article>
      <article className="card"><span>Em atividade</span><strong>{dashboard?.activeWorkers??'—'}</strong></article>
      <article className="card"><span>Concluídos</span><strong>{dashboard?.completedAssignments??'—'}</strong></article>
    </section>
    <section className="grid">
      <article className="card"><h2>Conversão operacional</h2><p>Vagas com interesse: <b>{analytics?.jobsWithInterest??'—'}</b></p><p>Com confirmação: <b>{analytics?.jobsWithConfirmation??'—'}</b></p><p>Interesse → confirmação: <b>{sectionReadState(1)!=='ready'||!analytics?'—':analytics.interestToConfirmationRate==null?'Sem denominador':analytics.interestToConfirmationRate+'%'}</b></p></article>
      <article className="card"><h2>Conclusão</h2><p>Assignments concluídos: <b>{analytics?.completedAssignments??'—'}</b></p><p>Cancelados: <b>{analytics?.cancelledAssignments??'—'}</b></p><p>Taxa de conclusão: <b>{sectionReadState(1)!=='ready'||!analytics?'—':analytics.assignmentCompletionRate==null?'Sem denominador':analytics.assignmentCompletionRate+'%'}</b></p></article>
      <article className="card"><h2>Equipes</h2><p>Equipes visíveis: <b>{sectionCount(6,teams)}</b></p><p>Gestão continua autorizada pela API; a Web não amplia papéis.</p></article>
      <article className="card"><h2>Substituições</h2><p>Solicitações: <b>{sectionCount(7,replacements)}</b></p><p>A seleção continua uma ação humana explícita.</p></article>
      <article className="card"><h2>Talent pools</h2><p>Registros: <b>{sectionCount(8,talentPools)}</b></p><p>Preferência operacional não é classificação empregatícia ou punição.</p></article>
      <article className="card"><h2>Financeiro</h2><p>Eventos de reconciliação: <b>{sectionCount(9,payments)}</b></p><p>Somente leitura enquanto FIN-RISK estiver aberto. Nenhuma ação de dinheiro é criada pela Web.</p></article>
      <article className="card"><h2>Trust & Safety</h2><p>Casos autorizados visíveis: <b>{sectionCount(10,safetyCases)}</b> · Recursos: <b>{sectionCount(11,safetyAppeals)}</b></p><p>Casos e recursos permanecem sujeitos à autorização da API e revisão humana; nenhuma punição automática é aplicada pela interface.</p></article>
    </section>
    </div>
    <div className="area" hidden={area!=='trabalhos'}>
    <div className="tabs subTabs" role="tablist">{([['vagas','Vagas'],['publicar','Publicar trabalho'],['completar','Completar equipe'],['acompanhar','Acompanhar'],['historico','Histórico']] as const).map(([key,label])=><button key={key} type="button" role="tab" aria-selected={trabalhosView===key} className={'tab'+(trabalhosView===key?' active':'')} onClick={()=>setTrabalhosView(key)}>{label}</button>)}</div>
    <div className="trabalhosView" hidden={trabalhosView!=='vagas'}>
    <section className="card tableCard"><h2>Vagas</h2>{sectionReadState(3)!=='ready'||jobs.length===0?<p className="muted">{sectionEmptyMessage(3,'Nenhuma vaga cadastrada.')}</p>:<div className="tableWrap"><table><thead><tr><th>Vaga</th><th>Data</th><th>Horário</th><th>Local</th><th>Valor</th><th>Status</th><th/></tr></thead><tbody>{jobs.map(x=><tr key={x.id}><td>{x.title}</td><td>{shortDate(x.startsAt)}</td><td>{timeRange(x.startsAt,x.endsAt)||'—'}</td><td>{x.location||x.workCity||'—'}</td><td>{brl(x.payCents)}</td><td><span className={'badge '+(x.status==='open'?'due':'open')}>{JOB_STATUS[x.status]??x.status}</span></td><td>{x.status==='open'?<button type="button" className="textButton" onClick={()=>{setSelectedJobId(x.id);setTrabalhosView('completar');}}>Completar equipe</button>:null}</td></tr>)}</tbody></table></div>}</section>
    </div>
    <div className="trabalhosView" hidden={trabalhosView!=='publicar'}>
      <article className="appCard publishCard"><h2>Publicar trabalho</h2><form onSubmit={createJob}>
        <label>Função<input name="requiredRole" required maxLength={120} placeholder="Ex.: Garçom"/></label>
        <div className="formRow"><label>Data<input name="date" type="date" required/></label><label>Início<input name="startTime" type="time" required/></label><label>Fim<input name="endTime" type="time" required/></label></div>
        <label>Quantidade<input name="quantity" type="number" min={1} max={20} defaultValue={1} required/><small className="muted">Uma vaga para cada profissional.</small></label>
        <label>Local<input name="location" maxLength={200} placeholder="Ex.: Hotel Blue Tree"/></label>
        <label>Cidade<input name="workCity" maxLength={120} placeholder="Ex.: São Paulo"/></label>
        <label>Valor por profissional (R$)<input name="payReais" type="number" min="0" step="0.01" required placeholder="280,00"/></label>
        <button className="appButton" disabled={loading}>PUBLICAR TRABALHO</button>
      </form></article>
    </div>
    <div className="trabalhosView" hidden={trabalhosView!=='completar'}>
    <section className="appCard"><h2>Completar equipe</h2><label>Vaga<select value={selectedJobId} onChange={e=>setSelectedJobId(e.target.value)}><option value="">Selecione</option>{jobs.filter(j=>j.status==='open').map(j=><option key={j.id} value={j.id}>{j.title} · {shortDate(j.startsAt)} {timeRange(j.startsAt,j.endsAt)}</option>)}</select></label>
    {selectedJobId?(()=>{const scored=candidates.map(x=>({...x,score:recommendations.find(y=>y.professionalId===x.professionalId)?.score})),recommended=scored.filter(x=>x.score!=null).sort((a,b)=>(b.score??0)-(a.score??0)),list=teamTab==='recomendados'?recommended:scored;return <>
      <p className="muted">A plataforma ordena os interessados pela compatibilidade com a vaga. Você confirma.</p>
      <div className="tabs" role="tablist"><button type="button" role="tab" aria-selected={teamTab==='recomendados'} className={'tab'+(teamTab==='recomendados'?' active':'')} onClick={()=>setTeamTab('recomendados')}>Recomendados ({recommended.length})</button><button type="button" role="tab" aria-selected={teamTab==='disponiveis'} className={'tab'+(teamTab==='disponiveis'?' active':'')} onClick={()=>setTeamTab('disponiveis')}>Disponíveis ({scored.length})</button></div>
      {list.length===0?<p className="muted">{teamTab==='recomendados'?'Ainda não há interessados recomendados para esta vaga.':'Ainda não há interessados nesta vaga.'}</p>:<ul className="peopleList">{list.map(x=><li key={x.professionalId}><span className="avatar" aria-hidden="true">{initials(x.displayName)}</span><span className="personInfo"><b>{x.displayName}</b><small>{[x.primaryRole,x.homeCity].filter(Boolean).join(' · ')||'—'}</small></span>{x.score!=null?<span className="score">Compatibilidade {x.score}</span>:<span/>}<button type="button" className="appButton small" onClick={()=>confirmCandidate(x.professionalId)} disabled={loading}>CONFIRMAR</button></li>)}</ul>}
    </>;})():<p className="muted">Escolha uma vaga aberta para ver os interessados.</p>}
    </section>
    </div>
    <div className="trabalhosView" hidden={trabalhosView!=='acompanhar'}>
    <div className="counters"><div className="counter"><span>Confirmados</span><b>{sectionReadState(4)==='ready'?assignments.length:'—'}</b></div><div className="counter"><span>Check-in</span><b>{sectionReadState(4)==='ready'?assignments.filter(a=>a.status!=='confirmed').length:'—'}</b></div><div className="counter warn"><span>Pendentes</span><b>{sectionReadState(4)==='ready'?assignments.filter(a=>a.status==='confirmed').length:'—'}</b></div></div>
    <section className="card tableCard"><h2>Check-ins em tempo real</h2>{sectionReadState(4)!=='ready'||assignments.length===0?<p className="muted">{sectionEmptyMessage(4,'Nenhum profissional confirmado agora.')}</p>:<ul className="peopleList">{assignments.map(x=><li key={x.id}><span className="avatar" aria-hidden="true">{initials(x.professionalName)}</span><span className="personInfo"><b>{x.professionalName}</b><small>{x.title} · {shortDate(x.startsAt)} {timeRange(x.startsAt,x.endsAt)}</small></span><span className={'statusDot '+(x.status==='confirmed'?'pending':'ok')}>{WORK_STATUS[x.status]??x.status}</span>{x.replacementOpen?<span className="muted">Substituição aberta</span>:<button type="button" className="textButton" onClick={()=>requestReplacement(x.id)} disabled={loading}>Solicitar substituição</button>}</li>)}</ul>}</section>
    <section className="card tableCard"><h2>Substituições</h2>{sectionReadState(7)!=='ready'||replacements.length===0?<p className="muted">{sectionEmptyMessage(7,'Nenhuma solicitação.')}</p>:<><label>Solicitação<select value={selectedReplacementId} onChange={e=>setSelectedReplacementId(e.target.value)}><option value="">Selecione</option>{replacements.filter(r=>r.status==='open').map(r=><option key={r.id} value={r.id}>{(r.assignmentId&&assignments.find(a=>a.id===r.assignmentId)?.professionalName)||r.reason||'Substituição'}</option>)}</select></label>{selectedReplacementId&&<ul className="peopleList">{replacementCandidates.map(x=><li key={x.professionalId}><span className="avatar" aria-hidden="true">{initials(x.displayName)}</span><span className="personInfo"><b>{x.displayName}</b></span><span className="score">Compatibilidade {x.score}</span><button type="button" className="appButton small" onClick={()=>selectReplacement(x.professionalId)} disabled={loading}>CONFIRMAR SUBSTITUTO</button></li>)}</ul>}</>}</section>
    </div>
    <div className="trabalhosView" hidden={trabalhosView!=='historico'}>
    <section className="card tableCard"><h2>Concluídos recentes</h2>{sectionReadState(5)!=='ready'||completed.length===0?<p className="muted">{sectionEmptyMessage(5,'Nenhum trabalho concluído.')}</p>:<div className="tableWrap"><table><thead><tr><th>Trabalho</th><th>Profissional</th><th>Conclusão</th><th>Avaliação</th><th>Pagamento</th></tr></thead><tbody>{completed.map(x=><tr key={x.id}><td>{x.title}</td><td>{x.professionalName}</td><td>{x.completedAt?new Date(x.completedAt).toLocaleString('pt-BR'):'—'}</td><td>{x.ratingScore?x.ratingScore+' ★':'Pendente'}</td><td><button type="button" className="textButton" onClick={()=>{setPixFor(x);setContaView('pagamentos');setArea('conta');}}>Pagar por Pix</button></td></tr>)}</tbody></table></div>}</section>
    <section className="card tableCard"><h2>Agenda das vagas</h2>{sectionReadState(2)!=='ready'||planner.length===0?<p className="muted">{sectionEmptyMessage(2,'Nenhuma vaga na agenda.')}</p>:<div className="tableWrap"><table><thead><tr><th>Vaga</th><th>Data</th><th>Status</th><th>Cidade</th><th>Interessados</th><th>Confirmados</th><th>Trabalhando</th><th>Concluídos</th></tr></thead><tbody>{planner.map(x=><tr key={x.id}><td>{x.title}</td><td>{shortDate(x.startsAt)}</td><td>{JOB_STATUS[x.jobStatus]??x.jobStatus}</td><td>{x.workCity||'—'}</td><td>{x.interestCount}</td><td>{x.confirmedCount}</td><td>{x.activeCount}</td><td>{x.completedCount}</td></tr>)}</tbody></table></div>}</section>
    </div>
    </div>
    <div className="area" hidden={area!=='equipe'}>
    <div className="tabs subTabs" role="tablist">{([['profissionais','Meus profissionais'],['favoritos','Favoritos'],['equipes','Equipes']] as const).map(([key,label])=><button key={key} type="button" role="tab" aria-selected={equipeView===key} className={'tab'+(equipeView===key?' active':'')} onClick={()=>setEquipeView(key)}>{label}</button>)}</div>
    {(()=>{
      // Professionals the company already knows: confirmed or working now, and recently completed.
      const known=new Map<string,{name:string;last:string;status:string}>();
      for(const a of assignments)known.set(a.professionalId,{name:a.professionalName,last:a.title,status:WORK_STATUS[a.status]??a.status});
      for(const c of completed)if(!known.has(c.professionalId))known.set(c.professionalId,{name:c.professionalName,last:c.title,status:'Já trabalhou'});
      const favorite=new Set(talentPools.filter(x=>x.pool==='preferred'&&x.professionalId).map(x=>x.professionalId));
      const options=Array.from(known.entries());
      return <>
    <div className="trabalhosView" hidden={equipeView!=='profissionais'}>
    <section className="appCard"><h2>Meus profissionais</h2><p className="muted">Profissionais que sua empresa já conhece e pode chamar novamente.</p>
      {options.length===0?<p className="muted">Ainda não há profissionais confirmados ou concluídos com a sua empresa.</p>:<ul className="peopleList">{options.map(([id,x])=><li key={id}><span className="avatar" aria-hidden="true">{initials(x.name)}</span><span className="personInfo"><b>{x.name}</b><small>{x.last} · {x.status}</small></span><span/>{favorite.has(id)?<span className="badge open">♥ Favorito</span>:<form onSubmit={addTalentPool}><input type="hidden" name="professionalId" value={id}/><input type="hidden" name="pool" value="preferred"/><button className="appButton small" disabled={loading}>♡ FAVORITAR</button></form>}</li>)}</ul>}
    </section>
    </div>
    <div className="trabalhosView" hidden={equipeView!=='favoritos'}>
    <article className="appCard"><h2>Favoritos</h2>
      {talentPools.length===0?<p className="muted">Nenhum profissional favorito ainda. Use ♡ Favoritar em Meus profissionais.</p>:<ul className="peopleList">{talentPools.map(x=><li key={`${x.pool}:${x.professionalId}`}><span className="avatar" aria-hidden="true">{initials(x.professionalName||'?')}</span><span className="personInfo"><b>{x.professionalName||'Profissional'}</b><small>{POOL_LABEL[x.pool]??x.pool}</small></span><span/><button type="button" className="textButton" onClick={()=>x.professionalId&&removeTalentPool(x.pool,x.professionalId)} disabled={loading}>Remover</button></li>)}</ul>}
      <form className="inlineForm" onSubmit={addTalentPool}><label>Profissional<select name="professionalId" required><option value="">Selecione</option>{options.map(([id,x])=><option key={id} value={id}>{x.name}</option>)}</select></label><label>Lista<select name="pool"><option value="preferred">Favoritos</option><option value="network">Rede</option><option value="open">Aberto</option></select></label><button className="appButton small" disabled={loading}>ADICIONAR</button></form>
    </article>
    </div>
    <div className="trabalhosView" hidden={equipeView!=='equipes'}>
    <section className="grid">
      <article className="appCard"><h2>Nova equipe</h2><p className="muted">Monte grupos com profissionais que já trabalharam ou estão confirmados com sua empresa.</p><form className="inlineForm" onSubmit={createTeam}><label>Nome<input name="name" required maxLength={120} placeholder="Ex.: Garçons de fim de semana"/></label><button className="appButton small" disabled={loading}>CRIAR EQUIPE</button></form></article>
      <article className="appCard"><h2>Suas equipes</h2><label>Equipe<select value={selectedTeamId} onChange={e=>setSelectedTeamId(e.target.value)}><option value="">Selecione</option>{teams.map(t=><option key={t.id} value={t.id}>{t.name||t.displayName||'Equipe'}</option>)}</select></label>{selectedTeamId&&<>{teamMembers.length===0?<p className="muted">Esta equipe ainda não tem membros.</p>:<ul className="peopleList">{teamMembers.map(m=><li key={m.professionalId}><span className="avatar" aria-hidden="true">{initials(m.displayName)}</span><span className="personInfo"><b>{m.displayName}</b><small>{[m.primaryRole,m.homeCity].filter(Boolean).join(' · ')||'—'}</small></span><span/><button type="button" className="textButton" onClick={()=>removeTeamMember(m.professionalId)} disabled={loading}>Remover da equipe</button></li>)}</ul>}<form className="inlineForm" onSubmit={addTeamMember}><label>Profissional<select name="professionalId" required><option value="">Selecione</option>{options.map(([id,x])=><option key={id} value={id}>{x.name}</option>)}</select></label><button className="appButton small" disabled={loading}>ADICIONAR À EQUIPE</button></form></>}</article>
    </section>
    </div>
      </>;
    })()}
    </div>
    <div className="area" hidden={area!=='conta'}>
    <div className="contaLayout">
      <nav className="appCard contaMenu" aria-label="Conta">
        <p className="menuSection">Empresa</p>
        {([['pagamentos','Pagamentos'],['cobranca','Dados de cobrança']] as const).map(([key,label])=><button key={key} type="button" className={'menuRow'+(contaView===key?' active':'')} aria-current={contaView===key?'page':undefined} onClick={()=>setContaView(key)}><span>{label}</span><span aria-hidden="true">›</span></button>)}
        {isAdminRole(membership?.role)?<><p className="menuSection">Suporte</p><button type="button" className={'menuRow'+(contaView==='seguranca'?' active':'')} aria-current={contaView==='seguranca'?'page':undefined} onClick={()=>setContaView('seguranca')}><span>Relatos de segurança</span><span aria-hidden="true">›</span></button></>:null}
      </nav>
      <div className="contaScreen">
      <div hidden={contaView!=='pagamentos'}>
      <h2 className="screenTitle">Pagamentos</h2>
    {pixFor&&session&&tenantId?<PixPanel api={API} token={session.accessToken} tenantId={tenantId} assignmentId={pixFor.id} title={pixFor.title} professionalName={pixFor.professionalName} onClose={()=>setPixFor(null)}/>:null}
    {session&&tenantId?<PaymentsPanel api={API} token={session.accessToken} tenantId={tenantId} history={payments} historyReady={sectionReadState(9)==='ready'} onBillingProfile={()=>setContaView('cobranca')} onInvoices={d=>setPaymentSummary({amountCents:d.current?d.current.amountCents:d.pending.amountCents,openInvoice:!!d.current,count:d.current?d.current.itemCount:d.pending.count})} onDirectPix={item=>setPixFor(completed.find(c=>c.id===item.id)??{id:item.id,title:item.title,professionalName:item.professionalName,professionalId:''})}/>:null}
      </div>
      <div hidden={contaView!=='cobranca'}>
      <h2 className="screenTitle">Dados de cobrança</h2>
      {session&&tenantId?<BillingProfilePanel api={API} token={session.accessToken} tenantId={tenantId}/>:null}
      </div>
      <div hidden={contaView!=='seguranca'}>
    {isAdminRole(membership?.role)&&<section className="grid">
      <article className="card"><h2>Revisão Safety</h2>{safetyCases.length===0?<p className="muted">Nenhum caso de segurança para revisar. Os casos aparecem aqui quando um profissional relata um problema pelo aplicativo.</p>:<form onSubmit={updateSafetyCase}><label>Caso<select name="caseId" required><option value="">Selecione</option>{safetyCases.map(x=><option key={x.id} value={x.id}>{x.category||'Caso'} · {x.status}</option>)}</select></label><label>Novo status<select name="status"><option value="reviewing">Em revisão</option><option value="resolved">Resolvido</option><option value="dismissed">Descartado</option><option value="open">Reabrir</option></select></label><label>Nota de revisão<textarea name="note" maxLength={2000} required/></label><button disabled={loading}>Registrar decisão humana</button></form>}</article>
      <article className="card"><h2>Revisão de recurso</h2>{safetyAppeals.length===0?<p className="muted">Nenhum recurso para revisar. Os recursos aparecem aqui quando um profissional contesta a decisão de um caso.</p>:<form onSubmit={updateSafetyAppeal}><label>Recurso<select name="appealId" required><option value="">Selecione</option>{safetyAppeals.map(x=><option key={x.id} value={x.id}>{x.safetyCaseId} · {x.status}</option>)}</select></label><label>Novo status<select name="status"><option value="reviewing">Em revisão</option><option value="upheld">Mantido</option><option value="modified">Modificado</option><option value="reversed">Revertido</option></select></label><label>Nota de revisão<textarea name="note" maxLength={2000} required/></label><button disabled={loading}>Registrar revisão humana</button></form>}</article>
    </section>}
      </div>
      </div>
    </div>
    </div>
    </div>
  </main>;
}


