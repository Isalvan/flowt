import {useCallback,useEffect,useState} from 'react'
import {ArrowLeft,CircleCheck,CircleAlert,Eye,Link2,LogOut,RefreshCw,ShieldCheck,X} from 'lucide-react'
import {connector,endpoint,isOnlineAccount,type SubscriptionRequest} from '../data/service'
import {fail,go,logout,message,notify,useAccount,useApp} from '../store'
import {Brand} from '../ui/icons'
import {Badge,Button,KV,LinkButton,Loading,Note} from '../ui/kit'
import './consent.css'

type Resolution={allowed:boolean;write:boolean;redirect?:string}

function safeRedirect(url?:string):string|undefined{
  if(!url)return undefined
  try{
    const parsed=new URL(url)
    if(parsed.protocol==='https:'||parsed.protocol==='http:')return parsed.toString()
  }catch{
    return undefined
  }
  return undefined
}

export default function Consent(){
  const account=useAccount()
  const {query}=useApp()
  const online=isOnlineAccount(account)
  const demo=account.mode==='demo'
  const requestId=(query.get('id')||query.get('request')||query.get('solicitud')||query.get('code')||'').trim()

  const [req,setReq]=useState<SubscriptionRequest|null>(null)
  const [status,setStatus]=useState<'idle'|'loading'|'ready'|'error'>(online&&requestId?'loading':'idle')
  const [loadError,setLoadError]=useState('')
  const [allowWrite,setAllowWrite]=useState(false)
  const [submitting,setSubmitting]=useState<'allow'|'deny'|null>(null)
  const [submitError,setSubmitError]=useState('')
  const [switching,setSwitching]=useState(false)
  const [done,setDone]=useState<Resolution|null>(null)

  const fetchRequest=useCallback(async()=>{
    if(!online||!requestId)return
    setStatus('loading')
    setLoadError('')
    try{
      const data=await connector.request(requestId)
      setReq(data)
      setAllowWrite(false)
      setStatus('ready')
    }catch(e){
      setLoadError(message(e))
      setStatus('error')
    }
  },[online,requestId])

  useEffect(()=>{
    if(!online||!requestId)return
    let active=true
    setStatus('loading')
    setLoadError('')
    connector.request(requestId).then(data=>{
      if(!active)return
      setReq(data)
      setAllowWrite(false)
      setStatus('ready')
    }).catch(e=>{
      if(!active)return
      setLoadError(message(e))
      setStatus('error')
    })
    return ()=>{active=false}
  },[online,requestId,account.id])

  const handleSwitchAccount=async()=>{
    if(switching||submitting)return
    setSwitching(true)
    try{
      await logout(true)
    }catch(e){
      fail(e)
      setSwitching(false)
    }
  }

  const resolveRequest=async(allow:boolean)=>{
    if(!req||submitting)return
    const grantedWrite=allow&&req.write&&allowWrite
    setSubmitting(allow?'allow':'deny')
    setSubmitError('')
    try{
      const res=await connector.resolve(req.id,allow,grantedWrite)
      const redirect=safeRedirect(res?.redirect)
      setDone({allowed:allow,write:grantedWrite,redirect})
      notify(allow?'Acceso autorizado':'Solicitud rechazada')
      if(redirect)window.location.assign(redirect)
    }catch(e){
      setSubmitError(message(e))
    }finally{
      setSubmitting(null)
    }
  }

  const initials=account.name.split(/\s+/).map(s=>s[0]).filter(Boolean).slice(0,2).join('').toUpperCase()||'FL'

  return <div className="consent-shell">
    <section className="consent-card" aria-live="polite">
      <div className="consent-top">
        <Brand/>
        <LinkButton arrow={false} onClick={()=>go('resumen')}><ArrowLeft size={15}/>Volver a Flowt</LinkButton>
      </div>

      {!endpoint?(
        <div className="flow consent-state">
          <div className="consent-badge"><Link2 size={26}/></div>
          <div>
            <h1>Servicio no configurado</h1>
            <p>Para autorizar aplicaciones externas es necesario tener un servidor de Flowt configurado en este entorno.</p>
          </div>
          <div className="consent-account inset">
            <span className="consent-avatar" aria-hidden="true">{initials}</span>
            <div className="consent-account-copy">
              <strong>{account.name}</strong>
              <small>{account.email}</small>
            </div>
          </div>
          <div className="consent-actions">
            <Button variant="primary" onClick={()=>go('resumen')}>Ir al resumen</Button>
            <Button icon={LogOut} loading={switching} onClick={()=>void handleSwitchAccount()}>Cambiar de cuenta</Button>
          </div>
        </div>
      ):demo?(
        <div className="flow consent-state">
          <div className="consent-badge"><ShieldCheck size={26}/></div>
          <div>
            <h1>No disponible en el modo demo</h1>
            <p>Las cuentas de demostración no pueden autorizar conexiones externas. Cambia a tu cuenta real para revisar esta solicitud.</p>
          </div>
          <div className="consent-actions">
            <Button variant="primary" icon={LogOut} loading={switching} onClick={()=>void handleSwitchAccount()}>Cambiar de cuenta</Button>
            <Button onClick={()=>go('resumen')}>Volver a la demo</Button>
          </div>
        </div>
      ):!requestId?(
        <div className="flow consent-state">
          <div className="consent-badge"><CircleAlert size={26}/></div>
          <div>
            <h1>Solicitud no encontrada</h1>
            <p>Este enlace no incluye un identificador de solicitud válido. Inicia de nuevo la conexión desde la aplicación externa.</p>
          </div>
          <div className="consent-actions">
            <Button variant="primary" onClick={()=>go('ajustes',{tab:'conexiones'})}>Ver conexiones</Button>
            <Button onClick={()=>go('resumen')}>Ir al resumen</Button>
          </div>
        </div>
      ):status==='loading'?(
        <div className="consent-state">
          <Loading label="Comprobando la solicitud de conexión…"/>
        </div>
      ):status==='error'||!req?(
        <div className="flow consent-state">
          <div className="consent-badge danger"><CircleAlert size={26}/></div>
          <div>
            <h1>No se pudo cargar la solicitud</h1>
            <p>Puede que haya caducado, ya se haya resuelto o falte conexión con el servicio.</p>
          </div>
          {loadError&&<Note tone="error">{loadError}</Note>}
          <div className="consent-actions">
            <Button variant="primary" icon={RefreshCw} onClick={()=>void fetchRequest()}>Reintentar</Button>
            <Button icon={LogOut} loading={switching} onClick={()=>void handleSwitchAccount()}>Cambiar de cuenta</Button>
          </div>
        </div>
      ):done?(
        <div className="flow consent-state">
          <div className={'consent-badge'+(done.allowed?'':' muted-badge')}>
            {done.allowed?<CircleCheck size={28}/>:<X size={26}/>}
          </div>
          <div>
            <h1>{done.allowed?'Acceso autorizado':'Solicitud rechazada'}</h1>
            <p>
              {done.allowed
                ?'Se ha concedido acceso de '+(done.write?'lectura y escritura':'solo lectura')+' a '+req.app+'.'
                :'No se ha concedido ningún acceso a '+req.app+'.'}
            </p>
          </div>
          {done.redirect&&<Note tone="info">Si no se abre automáticamente, continúa con el botón inferior.</Note>}
          <div className="consent-actions">
            {done.redirect&&(
              <a className="btn primary" href={done.redirect}>
                {done.allowed?'Continuar en '+req.app:'Volver a '+req.app}
              </a>
            )}
            <Button variant={done.redirect?'secondary':'primary'} onClick={()=>go('ajustes',{tab:'conexiones'})}>
              Gestionar conexiones
            </Button>
            <Button variant="ghost" onClick={()=>go('resumen')}>Ir al resumen</Button>
          </div>
        </div>
      ):(
        <div className="flow">
          <div className="consent-header">
            <div className="consent-badge"><ShieldCheck size={26}/></div>
            <div>
              <h1>Autorizar conexión</h1>
              <p>Revisa los datos y los permisos antes de conectar <strong>{req.app}</strong> con tu cuenta.</p>
            </div>
          </div>

          <div className="inset consent-details">
            <KV label="Aplicación solicitante">{req.app}</KV>
            <KV label="Destino"><span className="consent-dest">{req.destination}</span></KV>
          </div>

          <div className="inset consent-account">
            <span className="consent-avatar" aria-hidden="true">{initials}</span>
            <div className="consent-account-copy">
              <small>Cuenta en uso</small>
              <strong>{account.name}</strong>
              <small>{account.email}</small>
            </div>
            <Button size="sm" variant="secondary" icon={LogOut} loading={switching} disabled={!!submitting} onClick={()=>void handleSwitchAccount()}>
              Cambiar de cuenta
            </Button>
          </div>

          <div className="flow consent-permissions">
            <div className="spread wrap">
              <h2>Permisos</h2>
              <Badge tone={req.write&&allowWrite?'warn':'info'}>
                {req.write&&allowWrite?'Lectura y escritura':'Solo lectura'}
              </Badge>
            </div>

            {req.write?(
              <fieldset className="consent-scope-group">
                <legend className="sr-only">Nivel de permiso para {req.app}</legend>
                <label className={'consent-scope-option'+(!allowWrite?' selected':'')}>
                  <input
                    type="radio"
                    name="consent-scope"
                    checked={!allowWrite}
                    disabled={!!submitting}
                    onChange={()=>setAllowWrite(false)}
                  />
                  <span className="consent-scope-copy">
                    <strong>Solo lectura</strong>
                    <small>Permite consultar saldos, movimientos, carteras, suscripciones y resúmenes sin modificar tus datos.</small>
                  </span>
                </label>
                <label className={'consent-scope-option'+(allowWrite?' selected':'')}>
                  <input
                    type="radio"
                    name="consent-scope"
                    checked={allowWrite}
                    disabled={!!submitting}
                    onChange={()=>setAllowWrite(true)}
                  />
                  <span className="consent-scope-copy">
                    <strong>Lectura y escritura</strong>
                    <small>{req.app} ha solicitado permiso de escritura. Además de consultar, podrá crear o actualizar registros y revisiones.</small>
                  </span>
                </label>
              </fieldset>
            ):(
              <Note icon={Eye} tone="info">
                <strong>Solo lectura.</strong> {req.app} podrá consultar tus saldos, movimientos, carteras, suscripciones y resúmenes, pero no podrá realizar cambios.
              </Note>
            )}
          </div>

          {submitError&&<Note tone="error">{submitError}</Note>}

          <div className="consent-actions">
            <Button
              variant="primary"
              size="lg"
              loading={submitting==='allow'}
              disabled={submitting==='deny'||switching}
              onClick={()=>void resolveRequest(true)}
            >
              Autorizar acceso
            </Button>
            <Button
              variant="secondary"
              size="lg"
              loading={submitting==='deny'}
              disabled={submitting==='allow'||switching}
              onClick={()=>void resolveRequest(false)}
            >
              Rechazar solicitud
            </Button>
          </div>

          <small className="consent-footnote">
            Podrás revocar este acceso en cualquier momento desde Ajustes → Conexiones.
          </small>
        </div>
      )}
    </section>
  </div>
}
