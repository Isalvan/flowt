import {useEffect,useMemo,useState} from 'react'
import {CircleAlert,Link2,ShieldCheck} from 'lucide-react'
import {aetherEnabled} from '../data/aether/service'
import {ConnectionError,WRITE_SCOPE,decideConnection,previewConnection,safeReturnAddress,type ConnectionRequest} from '../data/aether/connections'
import {isOnlineAccount} from '../data/service'
import {fail,go,logout,message,useAccount,useApp} from '../store'
import {Brand} from '../ui/icons'
import {Button,LinkButton,Loading,Note,Switch} from '../ui/kit'
import './consent.css'

type View=
  |{step:'loading'}
  |{step:'ready';request:ConnectionRequest}
  |{step:'error';message:string;redirectTo?:string}

/** El permiso que pide un asistente. No muestra datos, así que no pide el PIN. */
export default function Consent(){
  const account=useAccount()
  const {query}=useApp()
  const available=aetherEnabled&&isOnlineAccount(account)
  const params=useMemo(()=>Object.fromEntries(query),[query])
  const [view,setView]=useState<View>({step:'loading'})
  // Solo lectura salvo que se pida otra cosa: los correos y conceptos que lee el asistente son texto ajeno.
  const [write,setWrite]=useState(false)
  const [pending,setPending]=useState(false)
  const [failure,setFailure]=useState('')

  useEffect(()=>{
    if(!available)return
    let active=true
    setView({step:'loading'});setWrite(false)
    previewConnection(params)
      .then(request=>{if(active)setView({step:'ready',request})})
      .catch(e=>{if(active)setView({step:'error',message:message(e),redirectTo:e instanceof ConnectionError?e.redirectTo:undefined})})
    return ()=>{active=false}
  },[available,params,account.id])

  const answer=async(approve:boolean)=>{
    if(pending)return
    setPending(true);setFailure('')
    try{
      const target=await decideConnection(params,approve,write)
      if(!safeReturnAddress(target))throw new ConnectionError('La aplicación indicó una dirección de retorno no válida.')
      window.location.assign(target)
    }catch(e){setFailure(message(e));setPending(false)}
  }

  const request=view.step==='ready'?view.request:null
  return <main className="consent-shell">
    <section className="consent-card" aria-live="polite">
      <div className="consent-top">
        <Brand/>
        <LinkButton arrow={false} onClick={()=>go('resumen')}>Volver a Flowt</LinkButton>
      </div>
      {!available?<div className="flow consent-state">
        <div className="consent-badge"><Link2 size={26}/></div>
        <div><h1>No disponible aquí</h1><p>Para conectar un asistente entra con tu cuenta real.</p></div>
        <Button variant="primary" onClick={()=>void logout(true).catch(fail)}>Cambiar de cuenta</Button>
      </div>:view.step==='loading'?<div className="consent-state"><Loading label="Comprobando la solicitud…"/></div>
      :view.step==='error'?<div className="flow consent-state">
        <div className="consent-badge danger"><CircleAlert size={26}/></div>
        <div><h1>No se puede conectar</h1><p role="alert">{view.message}</p></div>
        {view.redirectTo&&safeReturnAddress(view.redirectTo)&&<Button onClick={()=>window.location.assign(view.redirectTo!)}>Volver a la aplicación</Button>}
      </div>:request&&<div className="flow">
        <div className="consent-header">
          <div className="consent-badge"><ShieldCheck size={26}/></div>
          <div>
            <h1>{request.client_name} quiere conectarse a tu Flowt</h1>
            <p>Has iniciado sesión como <strong>{account.email}</strong>. Al terminar volverás a {request.local?'una aplicación de este dispositivo':<strong>{request.redirect_host}</strong>}.</p>
          </div>
        </div>
        <div className="inset tight">
          <strong>Ver tus datos</strong>
          <small>Movimientos, carteras, suscripciones y correos del banco.</small>
          {request.scopes.includes(WRITE_SCOPE)&&<Switch checked={write} disabled={pending} onChange={setWrite} label="Hacer cambios" hint="Crear, editar y borrar movimientos, carteras y suscripciones."/>}
        </div>
        <small>Autoriza solo si has empezado tú esta conexión. Podrás retirarla cuando quieras en Ajustes, Conexiones.</small>
        {failure&&<Note tone="error">{failure}</Note>}
        <Button variant="primary" size="lg" loading={pending} onClick={()=>void answer(true)}>Autorizar</Button>
        <Button disabled={pending} onClick={()=>void answer(false)}>Cancelar</Button>
      </div>}
      {view.step!=='loading'&&available&&<LinkButton arrow={false} disabled={pending} onClick={()=>void logout(true).catch(fail)}>Usar otra cuenta</LinkButton>}
    </section>
  </main>
}
