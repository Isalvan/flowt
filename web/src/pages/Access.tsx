import {DeferredView,lazyView} from '../ui/DeferredView'
import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,BookOpen,Calculator,Check,ChevronRight,Clock3,Eye,EyeOff,Fingerprint,FlaskConical,KeyRound,LockKeyhole,Moon,ShieldCheck,Sun,UserRound} from 'lucide-react'
import {demo,localGoogle} from '../data/catalog'
import {hasService,googleLogin,passwordLogin,device,isOnlineAccount} from '../data/service'
import {checkPin,hasServerPin,setPin,verifyDevice} from '../data/security'
import {removePin} from '../data/aether/pin'
import {nativeGoogleReauth,startGoogleReauth} from '../data/aether/session'
import {aetherEnabled} from '../data/aether/service'
import {cancelUnlock,fail,go,logout,notify,patch,resetDemo,signIn,toggleTheme,unlock,useApp} from '../store'
import {Brand,Mark} from '../ui/icons'
import {Amount,Button,Field,IconButton,Input,LinkButton,Loading,Note,Row,useTask} from '../ui/kit'
import {money,timeLabel} from '../ui/format'
import {ensure,toMoney} from '../domain/common'
import './access.css'
const Documentation=lazyView(()=>import('./Documentation'))

/** Cuenta de Aether sin PIN: hay que crearlo para ver los datos, como hasta ahora. */
function CreatePin({onDone}:{onDone:(pin:string)=>Promise<void>}){
  const [pin,setPin]=useState(''),[again,setAgain]=useState('')
  const t=useTask()
  const field=(label:string,value:string,change:(v:string)=>void,autoFocus=false)=>
    <div className="pin-wrap"><input aria-label={label} title={label} type="password" inputMode="numeric" autoComplete="off" maxLength={4} autoFocus={autoFocus} value={value} onChange={e=>change(e.target.value.replace(/\D/g,'').slice(0,4))} disabled={t.loading} placeholder="····"/></div>
  return <form className="form full" onSubmit={e=>{e.preventDefault();void t.run(async()=>{
    ensure(pin===again,'Los dos PIN no coinciden.')
    await onDone(pin)
  })}}>
    <small>PIN de cuatro cifras</small>{field('PIN de cuatro cifras',pin,setPin,true)}
    <small>Repítelo</small>{field('Confirmar PIN',again,setAgain)}
    <Button variant="primary" size="lg" type="submit" disabled={pin.length!==4||again.length!==4} loading={t.loading}>Crear PIN</Button>
    {t.alert}
  </form>
}
export function LockScreen(){
  const {account:a,security:s,lockPrompt,verification,pinOnly,autoUnlock}=useApp()
  const server=!!a&&hasServerPin(a)
  const checking=server&&!s,creating=server&&!!s&&!s.digest
  const [pin,setValue]=useState(''),[now,setNow]=useState(Date.now()),[recover,setRecover]=useState(false)
  const [show,setShow]=useState(false)
  const [reset,setReset]=useState(false)
  const input=useRef<HTMLInputElement>(null)
  const t=useTask()
  const wait=Math.max(0,Math.ceil(((s?.until??0)-now)/1000))
  useEffect(()=>{
    if(!wait)return
    const handle=setInterval(()=>setNow(Date.now()),250)
    return ()=>clearInterval(handle)
  },[wait])
  useEffect(()=>{if(lockPrompt&&!wait)input.current?.focus()},[lockPrompt,wait])
  const send=()=>t.run(async()=>{
    if(!a)return
    if(!s?.digest){await unlock();return}
    const result=await checkPin(a,pin)
    patch({security:result.security})
    setValue('');setNow(Date.now())
    ensure(result.ok,result.security.until>Date.now()?'Demasiados intentos. El PIN se ha bloqueado unos minutos.':'PIN incorrecto. Vuelve a intentarlo.')
    await unlock()
  })
  const device=()=>t.run(async()=>{
    if(!s)return
    try{await verifyDevice(s)}catch{throw new Error('No se pudo verificar el dispositivo. Prueba con tu PIN.')}
    await unlock()
  })
  const offered=useRef(false)
  useEffect(()=>{
    if(!autoUnlock||!s?.credential||offered.current)return
    offered.current=true
    void device()
  },[autoUnlock,s?.credential])
  const google=()=>t.run(async()=>{
    if(server&&a){
      // En la web la página se va a Google; al volver, `store.ts` quita el PIN y se crea otro aquí.
      if(!window.FlowtNative){startGoogleReauth();return new Promise(()=>{})}
      ensure(await nativeGoogleReauth(),'No se pudo verificar la identidad.')
      patch({security:await removePin(a.id,true),verification:false,panels:[]})
      setRecover(false)
      return
    }
    const restored=await googleLogin('recover')
    ensure(restored.id===a?.id,'Debes verificar la misma cuenta de Google.')
    patch({security:await setPin(restored)})
    await unlock()
    notify('Cuenta verificada. Puedes configurar un nuevo PIN en Ajustes.')
  })
  return <main className="auth-shell locked"><div className="lock-card">
    <Brand/><div className="lock-icon"><LockKeyhole size={28}/></div>
    <div><h1>{reset?'¿Restablecer la demo?':creating?'Protege tus datos con un PIN':verification?'Confirma tu identidad':'Flowt está bloqueado'}</h1>
      <p>{reset?'Se borrarán el PIN y los cambios de la demo en este dispositivo. Las demás cuentas se conservarán.':checking?'Comprobando tu PIN…':creating?'Flowt mantiene tus saldos ocultos hasta que introduces un PIN de cuatro cifras. Créalo para empezar.':!lockPrompt?'Tu sesión sigue abierta.':recover?'Vuelve a entrar con la misma cuenta de Google para '+(server?'crear un PIN nuevo.':'eliminar el PIN de este dispositivo.'):s?.digest?'Introduce tu PIN de cuatro cifras.':'Desbloquea la sesión para consultar tus datos.'}</p>
    </div>
    {reset?<div className="flow full">
      <Button autoFocus disabled={t.loading} onClick={()=>{t.setError('');setReset(false)}}>Conservar la demo</Button>
      <Button variant="danger-soft" loading={t.loading} onClick={()=>void t.run(resetDemo)}>Borrar cambios y restablecer</Button>
    </div>:checking?<Button variant="primary" size="lg" className="full" disabled aria-busy>Desbloquear</Button>:
    creating&&a?<CreatePin onDone={async pin=>{patch({security:await setPin(a,pin)});await unlock()}}/>:
    !lockPrompt?<Button variant="primary" className="full" onClick={()=>patch({lockPrompt:true})}>Desbloquear</Button>:
    recover?<div className="flow full">{!hasService&&<Note tone="neutral">Verificación de prueba en este dispositivo.</Note>}
      <Button variant="primary" onClick={google} loading={t.loading}>Verificar con Google</Button>
      <Button onClick={()=>setRecover(false)}>Volver</Button></div>:
    <form className="form full" onSubmit={e=>{e.preventDefault();void send()}}>
      {s?.digest&&<div className="pin-wrap"><input ref={input} aria-label="PIN de cuatro cifras" type={show?'text':'password'} inputMode="numeric" autoComplete="off" maxLength={4} value={pin} onChange={e=>setValue(e.target.value.replace(/\D/g,'').slice(0,4))} disabled={wait>0||t.loading} placeholder="····"/>
        <IconButton icon={show?EyeOff:Eye} label={show?'Ocultar PIN':'Mostrar PIN'} onClick={()=>setShow(!show)}/></div>}
      <Button variant="primary" size="lg" type="submit" disabled={!!wait||!!s?.digest&&pin.length!==4} loading={t.loading}>{wait?'Espera '+(wait>90?Math.ceil(wait/60)+' min':wait+' s'):verification?'Continuar':'Desbloquear'}</Button>
      {s?.credential&&!pinOnly&&<Button icon={Fingerprint} disabled={t.loading} onClick={()=>void device()}>Usar credencial del dispositivo</Button>}
      {a?.mode==='demo'&&s?.digest&&!verification&&<LinkButton arrow={false} onClick={()=>{t.setError('');setValue('');setReset(true)}}>He olvidado el PIN de la demo</LinkButton>}
      {(a?.mode==='google'||a?.google)&&s?.digest&&<LinkButton arrow={false} onClick={()=>{t.setError('');setRecover(true)}}>He olvidado el PIN</LinkButton>}
      <LinkButton arrow={false} onClick={()=>{setValue('');t.setError('');cancelUnlock()}}>Cancelar</LinkButton>
    </form>}
    {t.alert}{!verification&&<button className="muted small" onClick={()=>void logout().catch(fail)}>{a?.mode==='demo'?'Salir de la demo':'Cerrar sesión'}</button>}
  </div></main>
}

function CalculatorPage(){
  const [salary,setSalary]=useState('2200'),[price,setPrice]=useState('89,90')
  const s=toMoney(salary),p=toMoney(price),valid=s>0&&p>0
  return <div className="calc-page panel stack">
    <div><h1>¿Cuánto tiempo cuesta?</h1><p>Calcula las horas de trabajo que representa una compra.</p></div>
    <div className="grid-2"><Amount label="Sueldo mensual" value={salary} onChange={e=>setSalary(e.target.value)}/><Amount label="Precio de la compra" value={price} onChange={e=>setPrice(e.target.value)}/></div>
    <div className="inline wrap">{[450,2999,8990,45000].map(v=><Button key={v} size="sm" onClick={()=>setPrice(String(v/100).replace('.',','))}>{money(v)}</Button>)}</div>
    <div className="calc-result" aria-live="polite"><Clock3 size={28}/><strong>{valid?timeLabel(p*160/s):'—'}</strong><p>{valid?money(p)+' a '+money(s/160)+' por hora':'Introduce dos importes positivos con hasta dos decimales.'}</p></div>
    <small>El cálculo público utiliza 160 horas mensuales. Dentro de Flowt puedes personalizar tu jornada.</small>
  </div>
}
function Login(){
  const {theme,page,query,status,notice,hubUrl}=useApp()
  const denied=status==='denied'
  const [mode,setMode]=useState<'main'|'google'|'password'>('main')
  const [username,setUsername]=useState(''),[password,setPassword]=useState('')
  const t=useTask()
  const target=page==='autorizar'
  const enter=(login:()=>Promise<typeof demo>)=>t.run(async()=>{
    const a=await login()
    // Con aether-backend la sesión ya abre la cuenta (`followSession`).
    if(aetherEnabled&&a.id!==demo.id)return
    try{await signIn(a)}catch(e){patch({status:'public',account:undefined});throw e}
  })
  const changeMode=(m:typeof mode)=>{t.setError('');setMode(m)}
  return <main className="auth-shell">
    <section className="auth-image" aria-label="Costa de Flowt"><Brand/></section>
    <section className="auth-body">
      <IconButton label={theme==='light'?'Modo oscuro':'Modo claro'} icon={theme==='light'?Moon:Sun} className="auth-theme" onClick={toggleTheme}/>
      <div className="auth-form stack">
        <Brand/>
        <div><h1>{mode==='google'?'Elige una cuenta':mode==='password'?'Acceso con contraseña':target?'Conecta tu cuenta':'Entra en Flowt'}</h1>
        <p>{target?'Inicia sesión para revisar los permisos solicitados.':mode==='google'?'Prueba el acceso de Google con identidades ficticias.':mode==='password'?'Solo para la cuenta habilitada.':'Tus carteras, tus gastos y tus próximos meses.'}</p></div>
        {mode==='main'&&<div className="flow">
          <Button size="lg" loading={t.loading} onClick={()=>hasService?void enter(()=>googleLogin('login')):changeMode('google')}><span className="google-g">G</span>Continuar con Google</Button>
          <Button size="lg" icon={KeyRound} onClick={()=>changeMode('password')}>Usuario y contraseña</Button>
          {!hasService&&<small>Entorno local con accesos de prueba. Los datos son ficticios.</small>}
          {!target&&<><div className="auth-separator">o</div><Button size="lg" variant="primary" icon={FlaskConical} onClick={()=>void enter(async()=>demo)}>Probar la demo</Button></>}
        </div>}
        {mode==='google'&&<div className="list">
          <Row icon={<Mark icon={UserRound}/>} title={localGoogle.name} description={localGoogle.email} arrow onClick={()=>void enter(()=>googleLogin('login'))}/>
          <Row icon={<Mark icon={UserRound} color="#c67642"/>} title="Usuario sin acceso" description="sin.acceso@ejemplo.test" arrow onClick={()=>t.setError('Esta cuenta no tiene autorización para acceder a Flowt.')}/>
        </div>}
        {mode==='password'&&<form className="form" onSubmit={e=>{e.preventDefault();void enter(()=>passwordLogin(username,password))}}>
          <Input label={aetherEnabled?'Correo electrónico':'Usuario'} type={aetherEnabled?'email':'text'} required autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)}/>
          <Input label="Contraseña" type="password" required autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/>
          {!hasService&&<Note tone="neutral"><strong>Cuenta de prueba</strong><br/>Usuario <code>mar</code> · Contraseña <code>costa2026</code></Note>}
          <Button type="submit" variant="primary" size="lg" loading={t.loading}>Entrar</Button></form>}
        {t.alert}
        {!t.error&&denied&&<Note tone="error">Esta cuenta no tiene acceso a Flowt.{hubUrl&&<> <a className="text-link" href={hubUrl}>Abrir el Hub</a></>}</Note>}
        {!t.error&&!denied&&notice&&<Note tone="error">{notice}</Note>}
        {denied&&<LinkButton arrow={false} onClick={()=>void t.run(()=>logout())}>Usar otra cuenta</LinkButton>}
        {mode!=='main'&&<LinkButton arrow={false} onClick={()=>changeMode('main')}>Volver</LinkButton>}
        <div className="spread wrap"><LinkButton arrow={false} onClick={()=>go('calculadora')}><Calculator size={16}/>Calculadora</LinkButton><LinkButton arrow={false} onClick={()=>go('documentacion')}><BookOpen size={16}/>Documentación</LinkButton></div>
      </div>
    </section>
  </main>
}
export function PublicArea(){
  const {page,status,theme}=useApp()
  const publicView=status==='public'||status==='denied'
  if(!['calculadora','documentacion'].includes(page))return <Login/>
  const Tag=publicView?'main':'div'
  return <Tag className="public-shell">
    <div className="spread">{publicView&&<Brand/>}<div className="inline"><Button icon={ArrowLeft} onClick={()=>go(publicView?'acceso':'resumen')}>{publicView?'Volver al acceso':'Ir al resumen'}</Button>{publicView&&<IconButton label={theme==='light'?'Modo oscuro':'Modo claro'} icon={theme==='light'?Moon:Sun} onClick={toggleTheme}/>}</div></div>
    {page==='calculadora'?<CalculatorPage/>:<DeferredView fallback={<div className="page-pending"><Loading/></div>}><Documentation/></DeferredView>}
  </Tag>
}
