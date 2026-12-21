#!/usr/bin/env python3
"""Drive the installed synthetic-only package through native UI; retain original screenshots/XML."""
import base64,hashlib,json,os,re,subprocess,sys,time,xml.etree.ElementTree as ET
from pathlib import Path

assert os.environ.get('CI')=='true'
assert os.environ.get('GITHUB_REPOSITORY')=='dbdanielbaracho/MLIVRETRABALHO'
ROOT=Path('/tmp/mlivre-support-native');OUT=Path('artifacts/platform-support-native');OUT.mkdir(parents=True,exist_ok=True)
PRIVATE=json.loads((ROOT/'private.json').read_text());PUBLIC=json.loads((ROOT/'public.json').read_text())
PACKAGE='com.predibeacon.mlivretrabalho.supportfixture';assert PUBLIC['package']==PACKAGE
assert re.fullmatch(r'http://10\.0\.2\.2:\d+/v1',PUBLIC['api'])
devices=subprocess.check_output(['adb','devices'],text=True)
serials=re.findall(r'^(emulator-\d+)\s+device$',devices,re.M);assert len(serials)==1
ADB=['adb','-s',serials[0]];stage='device';states=[]
def adb(*args,binary=False,timeout=20):
    return subprocess.check_output(ADB+list(args),timeout=timeout,text=not binary,stderr=subprocess.STDOUT)
from platform_support_native_window_readiness import read_window_size
SCREEN_W,SCREEN_H=read_window_size(adb)
APP_TOP,APP_BOTTOM=SCREEN_H*.04,SCREEN_H*.96
from platform_support_native_dump import record_dump_failure

layout_sequence=0
def system_anr(t):
    return any(n.attrib.get('resource-id')=='android:id/alertTitle' and re.search(r'isn.t responding',n.attrib.get('text',''),re.I) for n in t.iter('node'))
def _dump_tree():
    global APP_TOP,APP_BOTTOM,layout_sequence
    layout_sequence+=1
    layout_path='/data/local/tmp/mlivre-support-layout-'+str(layout_sequence)+'.xml'
    try:
        dump=adb('shell','uiautomator','dump',layout_path,timeout=60)
    except subprocess.TimeoutExpired as error:
        # Preserve partial output and fail closed; never read XML after timeout.
        record_dump_failure(error.output or b'',layout_path,OUT,None)
        raise
    except subprocess.CalledProcessError as error:
        record_dump_failure(error.output or '',layout_path,OUT,error.returncode)
        raise
    # Never reuse a previous hierarchy when uiautomator returns an idle/dump error.
    if 'dumped to' not in dump.lower() or layout_path not in dump:
        record_dump_failure(dump,layout_path,OUT,0)
        raise AssertionError('fresh_native_hierarchy_not_confirmed')
    t=ET.fromstring(adb('exec-out','cat',layout_path))
    nav=[bounds(n)[1] for n in t.iter('node') if n.attrib.get('resource-id')=='android:id/navigationBarBackground']
    status=[bounds(n)[3] for n in t.iter('node') if n.attrib.get('resource-id')=='android:id/statusBarBackground']
    APP_TOP=max([SCREEN_H*.04]+status);APP_BOTTOM=min([SCREEN_H*.96]+nav)
    return t
def anr_title(t):
    for n in t.iter('node'):
        if n.attrib.get('resource-id')=='android:id/alertTitle' and re.search(r'isn.t responding',n.attrib.get('text',''),re.I):return n.attrib.get('text','')
    return None
def tree(allow_blocked=False):
    # An ANR of the app under test always fails. The launcher behind the app (it
    # has no focused window while the app is foreground) can keep timing out on a
    # cold CI emulator; it is not part of the journey (the app is started by
    # activity intent), so it is closed and disabled for this disposable AVD.
    for attempt in range(6):
        t=_dump_tree()
        title=anr_title(t)
        if allow_blocked or title is None:return t
        if re.search(r'mlivre',title,re.I):raise AssertionError('app_anr_blocks_native_journey')
        if attempt==5:raise AssertionError('system_anr_blocks_native_journey')
        buttons=[n for n in t.iter('node') if n.attrib.get('resource-id') in ('android:id/aerr_close','android:id/aerr_wait')]
        buttons.sort(key=lambda n:0 if n.attrib.get('resource-id')=='android:id/aerr_close' else 1)
        if not buttons:raise AssertionError('system_anr_blocks_native_journey')
        x,y,r,b=bounds(buttons[0]);adb('shell','input','tap',str((x+r)//2),str((y+b)//2))
        try:adb('shell','pm','disable-user','--user','0','com.android.launcher3')
        except subprocess.CalledProcessError:pass
        print('NATIVE_SYSTEM_ANR_HANDLED '+json.dumps({'attempt':attempt+1,'system':True,'action':buttons[0].attrib.get('resource-id','').split('/')[-1]}),flush=True)
        time.sleep(4)
def label(n):return n.attrib.get('text','')+' '+n.attrib.get('content-desc','')
def bounds(n):
    nums=[int(x) for x in re.findall(r'-?\d+',n.attrib.get('bounds',''))]
    return nums if len(nums)==4 else [0,0,0,0]
def visible(n):
    x,y,r,b=bounds(n);return r>x and b>y and x<SCREEN_W and r>0 and y<APP_BOTTOM and b>APP_TOP and n.attrib.get('visible-to-user','true')!='false'
def safe_tap(n):
    x,y,r,b=bounds(n);cx,cy=(x+r)//2,(y+b)//2
    return n.attrib.get('package')==PACKAGE and 0<cx<SCREEN_W and APP_TOP<cy<APP_BOTTOM
def matching(t,text):return [n for n in t.iter('node') if n.attrib.get('package')==PACKAGE and text in label(n) and visible(n)]
def wait(text,timeout=35,scroll=False):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        t=tree()
        if matching(t,text):return t
        targets=[n for n in t.iter('node') if text in label(n) and n.attrib.get('package')==PACKAGE]
        if targets:
            y=bounds(targets[0])[1]
            if y<APP_TOP:swipe(True)
            elif y>=APP_BOTTOM:swipe()
        elif scroll:swipe()
        time.sleep(.5)
    raise AssertionError('expected_native_text_missing')
def action(t,text):
    parents={child:parent for parent in t.iter() for child in parent}
    for n in matching(t,text):
        while n is not None:
            if n.attrib.get('clickable')=='true' and visible(n) and n.attrib.get('package')==PACKAGE:return n
            n=parents.get(n)
    return None
def tap(text,scroll=False,up=False):
    for _ in range(20 if scroll else 2):
        t=tree();n=action(t,text)
        if n is not None and safe_tap(n):
            print('NATIVE_ACTION '+json.dumps({'text':text,'bounds':bounds(n),'package':PACKAGE}),flush=True)
            assert n.attrib.get('enabled')!='false'
            if text=='Voltar ao perfil':
                # Read-only diagnosis before input; no alternate touch or system action.
                screenshot('diagnostic-before-profile-return',hierarchy=t)
                geometry=adb('shell','dumpsys','window','displays')
                (OUT/'before-profile-return-window-displays.txt').write_text(geometry)
                for line in geometry.splitlines():
                    if re.search(r'cutout|insets|DisplayFrames|rotation',line,re.I):
                        print('NATIVE_RETURN_WINDOW_GEOMETRY '+line[:1600],flush=True)
            x,y,r,b=bounds(n);adb('shell','input','tap',str((x+r)//2),str((y+b)//2));time.sleep(.4);return
        if not scroll:time.sleep(.5)
        else:
            low=next((node for node in matching(t,text) if node.attrib.get('package')==PACKAGE),None)
            swipe(up or low is not None and bounds(low)[1]<APP_TOP)
    raise AssertionError('native_action_missing')
def swipe(up=False):
    size=adb('shell','wm','size');w,h=map(int,re.search(r'(\d+)x(\d+)',size).groups())
    adb('shell','input','swipe',str(w//2),str(int(h*(.25 if up else .8))),str(w//2),str(int(h*(.8 if up else .28))),'350');time.sleep(.3)
def scroll_fully_into_view(text,max_swipes=16):
    initial=None
    for _ in range(max_swipes+1):
        t=tree()
        candidates=[n for n in t.iter('node') if text in label(n) and n.attrib.get('package')==PACKAGE]
        assert candidates,'font_scale_submit_control_missing'
        n=next((candidate for candidate in candidates if candidate.attrib.get('clickable')=='true'),candidates[0])
        x,y,r,b=bounds(n)
        if initial is None:initial=[x,y,r,b]
        if y>=APP_TOP and b<=APP_BOTTOM:
            print('NATIVE_FONT_SCROLL_VISIBILITY '+json.dumps({'label':text,'initialBounds':initial,'finalBounds':[x,y,r,b],'appTop':APP_TOP,'appBottom':APP_BOTTOM,'fontScale':adb('shell','settings','get','system','font_scale').strip()}),flush=True)
            return t
        swipe(y<APP_TOP)
    raise AssertionError('font_scale_submit_control_not_fully_visible_after_scroll')

def input_text(accessible,value,replace=False):
    assert re.fullmatch(r'[A-Za-z0-9@._+-]+',value)
    for _ in range(12):
        nodes=[n for n in tree().iter('node') if n.attrib.get('class')=='android.widget.EditText' and accessible in label(n) and n.attrib.get('package')==PACKAGE]
        usable=[n for n in nodes if visible(n) and safe_tap(n)]
        if usable:
            nodes=usable
            x,y,r,b=bounds(nodes[0]);adb('shell','input','tap',str((x+r)//2),str((y+b)//2));adb('shell','input','keyevent','KEYCODE_MOVE_END')
            if replace:
                old=nodes[0].attrib.get('text','');assert len(old)<100
                if old:adb('shell','input','keyevent',*(['67']*len(old)))
            adb('shell','input','text',value);return
        swipe(bool(nodes and bounds(nodes[0])[1]<APP_TOP))
    raise AssertionError('native_input_missing')
def open_route(route):
    # Bound cold activity startup separately from ordinary ADB operations.
    # Keep a single launch attempt and all subsequent UI assertions.
    adb('shell','am','start','-W','-a','android.intent.action.VIEW','-d','mlivre-support-fixture:///'+route,'-p',PACKAGE,timeout=90)
    time.sleep(.5)
def screenshot(name,preview=True,hierarchy=None):
    t=hierarchy if hierarchy is not None else tree(allow_blocked=True);xml=ET.tostring(t,encoding='utf-8');png=adb('exec-out','screencap','-p',binary=True)
    assert png.startswith(b'\x89PNG\r\n\x1a\n')
    (OUT/(name+'.png')).write_bytes(png);(OUT/(name+'.xml')).write_bytes(xml)
    meta={'name':name,'pngSHA256':hashlib.sha256(png).hexdigest(),'xmlSHA256':hashlib.sha256(xml).hexdigest(),'native':True,'synthetic':True}
    states.append(meta);print('NATIVE_SCREENSHOT_META '+json.dumps(meta),flush=True)
    if preview:
        encoded=base64.b64encode(png).decode();parts=[encoded[i:i+16000] for i in range(0,len(encoded),16000)]
        for i,part in enumerate(parts):print('NATIVE_SCREENSHOT_CHUNK '+json.dumps({'name':name,'index':i,'total':len(parts),'data':part}),flush=True)
def command(name):subprocess.run(['node','scripts/platform-support-native-api.cjs','command',name],check=True,timeout=60)
def fault(**kwargs):(ROOT/'fault.json').write_text(json.dumps(kwargs))
def traffic():return json.loads((ROOT/'traffic.json').read_text())
def submits():return sum(x['method']=='POST' and x['route']=='/v1/me/platform-support' for x in traffic())
def hide_keyboard():
    info=adb('shell','dumpsys','input_method')
    if re.search(r'mInputShown=true|isInputViewShown=true|mIsInputViewShown=true',info):adb('shell','input','keyevent','4')
def visible_ids(t):
    return list(dict.fromkeys(i for n in t.iter('node') if visible(n) for i in re.findall(r'(?<![a-f0-9-])[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}(?![a-f0-9-])',label(n))))
def signin(kind):
    account=PRIVATE['accounts'][kind];assert account['email'].endswith('@example.test')
    open_route('entrar');wait('E-mail');input_text('E-mail',account['email']);input_text('Senha',account['password']);hide_keyboard();before=len(traffic());tap('Entrar',True)
    end=time.monotonic()+20
    while time.monotonic()<end:
        signed=[r for r in traffic()[before:] if r['method']=='POST' and r['route']=='/v1/auth/signin' and 'status' in r]
        if signed and signed[-1]['status']==201 and not matching(tree(),'E-mail'):break
        time.sleep(.5)
    else:raise AssertionError('native_signin_not_confirmed')
    open_route('perfil');wait('sem vínculo com empresa');tap('sem vínculo com empresa');wait('Ajuda à plataforma')
try:
    assert adb('shell','getprop','sys.boot_completed').strip()=='1'
    try:
        boot_log=adb('logcat','-d')
    except subprocess.CalledProcessError as error:
        # Before installation/authentication: preserve the exact failed read response.
        # No retry, alternative log source, ignored exit, or permission change.
        output=error.output or ''
        if isinstance(output,bytes):output=output.decode('utf-8',errors='replace')
        (OUT/'emulator-bootstrap-read-failure.txt').write_text(output)
        print('NATIVE_BOOTSTRAP_READ_FAILURE '+json.dumps({'command':'logcat -d','returncode':error.returncode,'outputSHA256':hashlib.sha256(output.encode()).hexdigest(),'outputBytes':len(output.encode()),'responseArtifact':'emulator-bootstrap-read-failure.txt','retry':False}),flush=True)
        raise
    (OUT/'emulator-bootstrap-logcat.txt').write_text(boot_log)
    boot_rows=boot_log.splitlines()
    for i,line in enumerate(boot_rows):
        if re.search(r'ANR in |am_anr|Input dispatching timed out',line):
            for row in boot_rows[max(0,i-2):i+35]:print('NATIVE_BOOTSTRAP_DIAGNOSTIC '+row,flush=True)
    assert adb('shell','pm','list','packages',PACKAGE).strip()=='','fixture_package_must_be_absent'
    from platform_support_native_install import install_fixture
    # Software-only API 35 emulators can need longer for first package dexopt.
    # One installation attempt only; timeout remains bounded and fail-closed.
    install_fixture(adb, OUT/'SupportFixture.apk', OUT, timeout=300)
    stage='unlinked-navigation';signin('pro')
    wait('Atendimento da plataforma indisponível');screenshot('01-disabled-empty',True)
    n=None
    for _ in range(12):
        n=next((node for node in matching(tree(),'Enviar à plataforma') if node.attrib.get('enabled')=='false'),None)
        if n is not None:break
        swipe()
    assert n is not None and n.attrib.get('enabled')=='false'
    stage='loading-focus';fault(delayListOnce=True);tap('Atualizar solicitações',True);wait('Verificando a conta');screenshot('02-loading')
    open_route('perfil');wait('sem vínculo com empresa');tap('sem vínculo com empresa');wait('Atendimento da plataforma indisponível')
    stage='enabled-form';command('enable');tap('Atualizar solicitações',True);wait('Mensagem')
    input_text('Mensagem para a plataforma','Native_first_request');hide_keyboard();screenshot('03-form',True)
    tap('Enviar à plataforma',True);wait('Solicitação confirmada');screenshot('04-confirmed')
    tap('Encerrar tentativa neste aparelho',True);wait('Tentativa encerrada neste aparelho');tap('Atualizar solicitações',True);wait('Seu histórico na plataforma',scroll=True)
    for _ in range(12):
        t=tree();ids=visible_ids(t)
        if ids:tap(ids[0]);break
        swipe()
    wait('Detalhe da solicitação');wait('Native_first_request');screenshot('05-detail-empty-response')
    stage='authorized-response';command('reply');tap('Atualizar solicitações',True);wait('Seu histórico na plataforma',scroll=True)
    # Open the only persisted row by its visible native UUID.
    for _ in range(12):
        t=tree();ids=visible_ids(t)
        if ids:tap(ids[0]);break
        swipe()
    wait('Native platform reply',scroll=True);screenshot('06-authorized-response',True)
    stage='withdraw';tap('Retirar esta solicitação',True);wait('Retirada confirmada');screenshot('07-withdrawn')
    tap('Atualizar solicitações',True);wait('Mensagem');input_text('Mensagem para a plataforma','Native_recovery_request');hide_keyboard()
    stage='timeout-no-resend';before=submits();fault(delaySubmitOnce=True);tap('Enviar à plataforma',True);wait('Resultado não confirmado',timeout=30);screenshot('08-timeout-preserved',True)
    assert submits()==before+1;time.sleep(3);assert submits()==before+1
    stage='durable-reopen';adb('shell','am','force-stop',PACKAGE);open_route('ajuda-plataforma');wait('Solicitação confirmada');assert submits()==before+1;command('check-recovery');screenshot('09-durable-recovery')
    tap('Encerrar tentativa neste aparelho',True);wait('Atualizar solicitações');tap('Atualizar solicitações',True);wait('Seu histórico na plataforma',scroll=True)
    stage='prepared-no-auto-retry';before_prepared=submits();input_text('Mensagem para a plataforma','Native_retry_request');hide_keyboard();fault(rejectSubmitOnce=True);tap('Enviar à plataforma',True);wait('O atendimento da plataforma está indisponível');assert submits()==before_prepared+1;screenshot('16-unavailable-pending')
    tap('Atualizar solicitações',True);wait('Esta chave está preparada');assert submits()==before_prepared+1;screenshot('17-prepared')
    input_text('Mensagem para a plataforma','_changed');hide_keyboard();tap('Reenviar a mesma tentativa',True);wait('Resultado não confirmado');assert submits()==before_prepared+2;screenshot('18-conflict')
    tap('Consultar resultado da tentativa',True);wait('Esta chave está preparada');input_text('Mensagem para a plataforma','Native_retry_request',replace=True);hide_keyboard();tap('Reenviar a mesma tentativa',True);wait('Solicitação confirmada');assert submits()==before_prepared+3
    attempts=[x for x in traffic() if x['method']=='POST' and x['route']=='/v1/me/platform-support'][-3:];assert len({x['keyHash'] for x in attempts})==1 and [x['status'] for x in attempts]==[503,409,201];screenshot('19-explicit-retry-same-key')
    tap('Encerrar tentativa neste aparelho',True);wait('Tentativa encerrada neste aparelho');screenshot('20-cleared');tap('Atualizar solicitações',True);wait('Mensagem')
    stage='expired-preparation';command('short-intent');input_text('Mensagem para a plataforma','Native_expiry_request');hide_keyboard();fault(rejectSubmitOnce=True);tap('Enviar à plataforma',True);wait('O atendimento da plataforma está indisponível');time.sleep(13);tap('Atualizar solicitações',True);wait('A janela de recuperação expirou');command('check-expired');screenshot('21-expired');tap('Encerrar tentativa neste aparelho',True);wait('Tentativa encerrada neste aparelho');command('normal-intent');tap('Atualizar solicitações',True);wait('Mensagem')
    stage='resolved-minimized';command('resolve-minimize');tap('Atualizar solicitações',True);wait('Seu histórico na plataforma',scroll=True)
    for _ in range(12):
        t=tree();ids=visible_ids(t)
        if ids:tap(ids[0]);break
        swipe()
    wait('Resolvida');wait('Conteúdo minimizado conforme a política de retenção');assert not matching(tree(),'Retirar esta solicitação');screenshot('22-resolved-minimized');tap('Atualizar solicitações',True);wait('Mensagem')
    stage='error-private-hidden';fault(listErrorOnce=True);tap('Atualizar solicitações',True);wait('Não foi possível confirmar a operação');t=tree();assert not matching(t,'Native_first_request') and not matching(t,'Native_recovery_request');screenshot('10-error-private-hidden')
    tap('Atualizar solicitações',True);wait('Mensagem')
    stage='pagination';command('seed-history');tap('Atualizar solicitações',True);wait('Seu histórico na plataforma',scroll=True);tap('Carregar mais solicitações',True);time.sleep(1);assert any(x['cursor'] for x in traffic())
    for _ in range(10):swipe()
    screenshot('11-history-pagination')
    # Font settings changed through adb do not supply the normal Settings/activity lifecycle.
    # Start only our package cold at each scale; retain its real session and SecureStore.
    # This proves launch-time accessibility layout, not an in-place hot-font transition.
    # Professional screens for the visual audit against the master document (Figura 1, profissional).
    stage='professional-screens';command('seed-company-job')
    open_route('profissional-inicio');time.sleep(3);screenshot('41-professional-home',True)
    open_route('trabalhos');time.sleep(2);screenshot('42-professional-jobs',True)
    open_route('ganhos');time.sleep(2);screenshot('43-professional-earnings',True)
    open_route('perfil');wait('sem vínculo com empresa',scroll=True);screenshot('44-professional-profile',True)
    command('seed-professional-assignment')
    open_route('profissional-inicio');wait('Bartender',scroll=True);screenshot('45-professional-home-confirmed',True)
    wait('Voltaram a te chamar',scroll=True);wait('Ganhos desta semana',scroll=True);screenshot('47-professional-home-bottom',True)
    open_route('agenda');wait('Bartender');screenshot('46-professional-day-of-work',True)
    # Confirmado and Dia do trabalho (Figura 1, profissional › 3 and 4): from the Próximo trabalho card.
    open_route('profissional-inicio');wait('Bartender',scroll=True);tap('Bartender',True);wait('Trabalho confirmado!');wait('Adicionar ao calendário',scroll=True);screenshot('50-professional-confirmed',True)
    tap('VER DETALHES',True);wait('Meu trabalho');wait('FAZER CHECK-IN');screenshot('51-professional-work-day',True)
    # Concluído (Figura 1, profissional › 5): a work finished through the real API.
    done=next(x for x in subprocess.run(['node','scripts/platform-support-native-api.cjs','command','seed-professional-completed'],check=True,timeout=60,capture_output=True,text=True).stdout.split() if re.fullmatch(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',x))
    open_route('trabalho-concluido?id='+done);wait('Trabalho concluído!');wait('Avalie a empresa',scroll=True);screenshot('52-professional-done',True)
    # Interest for Completar equipe is sent now, while the professional session is still the active one (company sign-in ends it).
    command('seed-garcom-interest')
    # Oportunidade (Figura 1, profissional › 2): opened from the Início card, as a person would.
    open_route('profissional-inicio');wait('Oportunidades para você',scroll=True);tap('Garçom',True);wait('QUERO TRABALHAR');wait('Sobre a empresa');screenshot('48-professional-opportunity',True)
    stage='large-font';adb('shell','settings','put','system','font_scale','1.3')
    assert adb('shell','settings','get','system','font_scale').strip()=='1.3'
    adb('shell','am','force-stop',PACKAGE);open_route('ajuda-plataforma');wait('Ajuda à plataforma');screenshot('12-large-font')
    font_submit_tree=scroll_fully_into_view('Enviar à plataforma')
    screenshot('12-large-font-submit-visible',hierarchy=font_submit_tree)
    adb('shell','settings','put','system','font_scale','1.0')
    assert adb('shell','settings','get','system','font_scale').strip()=='1.0'
    adb('shell','am','force-stop',PACKAGE);open_route('ajuda-plataforma');wait('Ajuda à plataforma')
    stage='session-expired';before_expiry=len(traffic());before_expiry_posts=submits();command('expire')
    # Reopening an already-focused deep link is not a focus transition or a refresh.
    # Use the real visible refresh action and require a new authenticated API rejection.
    tap('Atualizar solicitações',True);wait('A sessão mudou ou expirou')
    assert any(x['method']=='GET' and x['route']=='/v1/me' and x.get('status')==401 for x in traffic()[before_expiry:])
    assert submits()==before_expiry_posts
    assert not matching(tree(),'Native_recovery_request');screenshot('13-session-expired')
    stage='company-isolation';signin('company');wait('Nenhuma solicitação registrada nesta conta',scroll=True);assert not matching(tree(),'Native_first_request');screenshot('14-company-own-empty')
    tap('Voltar ao perfil',True,up=True);wait('sem vínculo com empresa',scroll=True);wait('Ajuda e suporte',scroll=True);tap('Ajuda e suporte',True);screenshot('15-company-legacy-preserved')
    # Company Início in the agreed app layout (documento mestre, Figura 1, empresa › 1. Início).
    stage='company-home-layout';command('seed-company-job');open_route('empresa-inicio');wait('Próximos trabalhos');wait('Falta 1 profissional');wait('Native synthetic company');screenshot('31-company-home-app-layout',True)
    wait('Atalhos',scroll=True);wait('Pagamento pendente',scroll=True);screenshot('32-company-home-shortcuts-payment',True)
    open_route('empresa');wait('Publicar trabalho');wait('Valor por profissional',scroll=True);screenshot('33-company-publish-app-layout',True)
    open_route('candidatos');wait('Completar equipe');wait('Garçom');wait('Recepcionista');tap('Recepcionista',True);wait('Disponíveis (1)');tap('Disponíveis (1)',True);wait('Native Professional');tap('Native Professional',True);wait('CONFIRMAR (1)');screenshot('34-company-complete-team-app-layout',True)
    # Acompanhar and Pagamento (Figura 1, empresa › 4 and 5).
    open_route('acompanhar');wait('Check-ins em tempo real');wait('Native Professional');wait('ENVIAR LEMBRETE',scroll=True);screenshot('36-company-follow-up',True)
    open_route('pagamentos');wait('Pagamentos');wait('Histórico');time.sleep(2);screenshot('37-company-payments',True)
    open_route('esqueci-senha');wait('Esqueci minha senha');wait('ENVIAR CÓDIGO');screenshot('35-forgot-password',True)
    fatal=adb('logcat','-d');assert not re.search(r'FATAL EXCEPTION|Fatal signal|ReactNativeJS.*(?:TypeError|ReferenceError|Invariant Violation)',fatal)
    (OUT/'native-logcat.txt').write_text(fatal);(OUT/'traffic.json').write_text(json.dumps(traffic(),indent=2))
    receipt={'states':states,'nativePackage':PACKAGE,'syntheticLocalAPI':PUBLIC['api'],'timeoutSinglePOSTAndRecovery':True,'preparedExplicitRetrySameKey':True,'acceleratedExpirySeconds':12,'companyAndUnlinked':True,'canonicalUntouched':True,'production':False,'metroRequired':False}
    (OUT/'NATIVE_RECEIPT.json').write_text(json.dumps(receipt,indent=2));print('PLATFORM_SUPPORT_NATIVE_RENDER_PASS '+json.dumps({'screenshots':len(states),'timeoutSinglePOSTAndRecovery':True,'native':True,'production':False}),flush=True)
except BaseException as error:
    print('PLATFORM_SUPPORT_NATIVE_RENDER_FAIL '+json.dumps({'stage':stage,'kind':type(error).__name__,'privateDetailsHidden':True}),flush=True)
    if stage=='device':
        # Bootstrap has not installed the app; do not make a second device/UI probe.
        # Preserve the original failure and its exact captured output, then fail closed.
        print('NATIVE_PRE_UI_FAILURE_NO_FOLLOWUP_PROBE '+json.dumps({'stage':stage,'retry':False,'primaryFailurePreserved':True}),flush=True)
        raise
    # Capture independent diagnostics without another UI hierarchy dump.
    # A failed UIAutomator probe must not suppress the original system evidence.
    try:
        logs=adb('logcat','-d')
        (OUT/'native-logcat.txt').write_text(logs)
    except Exception as diagnostic_error:
        print('NATIVE_LOG_CAPTURE_FAIL '+type(diagnostic_error).__name__,flush=True)
    try:
        rows=traffic();(OUT/'traffic.json').write_text(json.dumps(rows,indent=2))
    except Exception as diagnostic_error:
        print('NATIVE_TRAFFIC_CAPTURE_FAIL '+type(diagnostic_error).__name__,flush=True)
    try:
        # Failure-only image: never invoke UIAutomator again or add acceptance evidence.
        png=adb('exec-out','screencap','-p',binary=True)
        assert png.startswith(b'\x89PNG\r\n\x1a\n')
        (OUT/('failure-'+stage+'-unpaired.png')).write_bytes(png)
    except Exception as diagnostic_error:
        print('NATIVE_FAILURE_IMAGE_CAPTURE_FAIL '+type(diagnostic_error).__name__,flush=True)
    raise
finally:
    try:adb('shell','settings','put','system','font_scale','1.0')
    except BaseException:pass
