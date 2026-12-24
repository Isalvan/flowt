import {useCallback,useEffect,useState} from 'react'
import {api,ApiError} from '../../data/aether/client'
import {aetherEnabled} from '../../data/aether/service'
import {isOnlineAccount} from '../../data/service'
import {useAccount} from '../../store'
import {dateTime} from '../../ui/format'
import {Button,Input,Loading,Note,Panel,Select,Switch,useTask} from '../../ui/kit'

const SETTINGS='/api/v1/flowt/mail/settings'
const GMAIL='/api/v1/flowt/mail/gmail'
const MODELS=[{id:'gemini-3.5-flash-lite',name:'Gemini 3.5 Flash Lite (recomendado)'},{id:'gemini-3.5-flash',name:'Gemini 3.5 Flash'}]
interface MailSettings {has_gemini_api_key:boolean;model:string;senders:string[];retention_days:number;confidence_threshold:number;enabled:boolean}
interface Gmail {gmail_account:string;status:string;last_read_at?:string|null}

/** Cómo volvió Google del permiso de Gmail (`?gmail=connected|error`); se lee una vez al arrancar. */
let returned:'connected'|'error'|null=null
export const gmailReturned=(value:string|null)=>{if(value==='connected'||value==='error')returned=value}

const readable=(e:unknown,fallback:string)=>e instanceof ApiError?e.userMessage:fallback
const senderList=(text:string)=>[...new Set(text.split(/[\s,;]+/).map(s=>s.trim().toLowerCase()).filter(Boolean))]

/** Cada persona configura su lectura de correos: su clave de Gemini, sus bancos y permiso de solo lectura en Gmail. */
export function MailTab(){
  const account=useAccount()
  const available=aetherEnabled&&isOnlineAccount(account)
  const [settings,setSettings]=useState<MailSettings|null>(null)
  const [gmail,setGmail]=useState<Gmail|null>(null)
  const [form,setForm]=useState({key:'',senders:'',threshold:90,retention:90,enabled:false,model:''})
  const [custom,setCustom]=useState(false)
  const [loadError,setLoadError]=useState('')
  const [notice,setNotice]=useState(()=>returned==='connected'?'Gmail conectado. Flowt leerá los correos de tus bancos que lleguen a partir de ahora.':'')
  const save=useTask(),link=useTask()

  const apply=(s:MailSettings)=>{
    setSettings(s)
    setCustom(!MODELS.some(m=>m.id===s.model))
    setForm({key:'',senders:s.senders.join('\n'),threshold:s.confidence_threshold,retention:s.retention_days,enabled:s.enabled,model:s.model})
  }
  const load=useCallback(async()=>{
    setLoadError('')
    try{
      const r=await api.get<{data:MailSettings;connection:Gmail|null}>(SETTINGS)
      apply(r.data);setGmail(r.connection)
    }catch(e){setLoadError(readable(e,'No se pudieron cargar los ajustes de correo.'))}
  },[])
  useEffect(()=>{
    if(returned==='error')link.setError('No se pudo conectar Gmail. Vuelve a intentarlo y acepta el permiso en la pantalla de Google.')
    returned=null
    if(available)void load()
  },[available,account.id])

  if(!available)return <Panel title="Correos del banco"><Note tone="neutral">Con tu cuenta, Flowt puede leer los avisos de tu banco en Gmail y apuntar los movimientos solo. La demo no lo admite.</Note></Panel>
  if(!settings)return <Panel title="Correos del banco">{loadError?<Note tone="error" action={<Button size="sm" onClick={()=>void load()}>Reintentar</Button>}>{loadError}</Note>:<Loading/>}</Panel>

  const connected=gmail?.status==='active'
  const missing=[!settings.has_gemini_api_key&&'tu clave de Gemini',!settings.senders.length&&'al menos un remitente de tu banco',!connected&&'conectar Gmail',!settings.enabled&&'activar la lectura'].filter(Boolean)
  const put=(body:object,done:string)=>save.run(async()=>{
    setNotice('')
    try{apply((await api.put<{data:MailSettings}>(SETTINGS,body)).data);setNotice(done)}
    catch(e){throw new Error(readable(e,'No se pudieron guardar los ajustes.'))}
  })

  return <div className="stack">
    <Panel title="Correos del banco" subtitle="Flowt lee los avisos que te manda tu banco por correo y apunta los movimientos solo. Usa tu propia clave de Gemini y solo pide permiso para leer: no borra, no marca como leído y no envía nada.">
      <div className="flow">
        {notice&&<Note tone="info">{notice}</Note>}
        <small>{missing.length?'Para empezar falta: '+missing.join(', ')+'.':'Todo listo: Flowt revisa tu correo cada pocos minutos.'}</small>
        <div className="spread wrap">
          <span>{connected?<>Gmail conectado como <strong>{gmail.gmail_account}</strong> · última lectura: {gmail.last_read_at?dateTime(gmail.last_read_at):'todavía no'}</>:'Te llevará a Google para que des permiso de solo lectura. Solo se leen los correos que lleguen desde ese momento.'}</span>
          <div className="inline wrap">
            <Button variant={connected?'secondary':'primary'} loading={link.loading} onClick={()=>void link.run(async()=>{
              try{window.location.assign((await api.post<{data:{url:string}}>(GMAIL+'/connect')).data.url)}
              catch(e){throw new Error(readable(e,'No se pudo iniciar la conexión con Gmail.'))}
            })}>{connected?'Cambiar de cuenta':'Conectar Gmail'}</Button>
            {connected&&<Button variant="danger-soft" disabled={link.loading} onClick={()=>void link.run(async()=>{
              try{await api.delete(GMAIL);setGmail({...gmail,status:'disconnected'});setNotice('Gmail desconectado. Flowt ya no puede leer tu correo.')}
              catch(e){throw new Error(readable(e,'No se pudo desconectar Gmail.'))}
            })}>Desconectar</Button>}
          </div>
        </div>
        {link.alert}
      </div>
    </Panel>
    <Panel title="Lectura">
      <form className="form" onSubmit={e=>{
        e.preventDefault()
        void put({senders:senderList(form.senders),confidence_threshold:form.threshold,retention_days:form.retention,enabled:form.enabled,model:form.model.trim(),...(form.key.trim()?{gemini_api_key:form.key.trim()}:{})},'Ajustes guardados.')
      }}>
        <Input label="Clave de Gemini" type="password" autoComplete="off" spellCheck={false} value={form.key} onChange={e=>setForm({...form,key:e.target.value})}
          placeholder={settings.has_gemini_api_key?'•••••••• guardada':'Pega aquí tu clave'}
          hint={settings.has_gemini_api_key?'Ya tienes una guardada (cifrada). Escribe otra solo si quieres cambiarla.':'Créala gratis en aistudio.google.com/apikey.'}/>
        {settings.has_gemini_api_key&&<Button size="sm" disabled={save.loading} onClick={()=>void put({gemini_api_key:null},'Clave de Gemini eliminada.')}>Eliminar clave</Button>}
        <label className="field"><span className="field-label">Remitentes de tus bancos</span>
          <textarea rows={3} value={form.senders} onChange={e=>setForm({...form,senders:e.target.value})} placeholder="notificaciones@tubanco.es"/>
          <small>La dirección exacta desde la que te escribe cada banco, una por línea. Solo se leen esos correos.</small>
        </label>
        <div className="grid-2">
          <Input label="Confianza para apuntar solo (%)" type="number" min={0} max={100} value={form.threshold} onChange={e=>setForm({...form,threshold:Number(e.target.value)})} hint="Por debajo, queda en Bandeja para que lo revises. Nunca baja de 90."/>
          <Input label="Guardar el texto del correo (días)" type="number" min={1} max={3650} value={form.retention} onChange={e=>setForm({...form,retention:Number(e.target.value)})} hint="Después se borra el cuerpo y queda solo el movimiento."/>
        </div>
        <Select label="Modelo de Gemini" value={custom?'':form.model} onChange={e=>{setCustom(!e.target.value);setForm({...form,model:e.target.value})}} hint="Se usa para leer los correos y escanear tickets. Flash Lite tiene más peticiones gratis al día.">
          {MODELS.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
          <option value="">Otro modelo…</option>
        </Select>
        {custom&&<Input label="Nombre del modelo" placeholder="gemini-…" spellCheck={false} value={form.model} onChange={e=>setForm({...form,model:e.target.value})}/>}
        <Switch checked={form.enabled} onChange={enabled=>setForm({...form,enabled})} label="Activar la lectura automática"/>
        {save.alert}
        <Button type="submit" variant="primary" loading={save.loading}>Guardar</Button>
      </form>
    </Panel>
  </div>
}
