import {useCallback,useEffect,useState} from 'react'
import {Copy,Link2,RefreshCw,ShieldCheck} from 'lucide-react'
import {connector,hasService,hasReviews,isOnlineAccount} from '../../data/service'
import type {Connection} from '../../domain/model'
import {Revisions} from '../../features/Revisions'
import {commit,fail,message,notify,useAccount,useBook} from '../../store'
import {copyText,dateTime} from '../../ui/format'
import {Mark} from '../../ui/icons'
import {Badge,Button,Empty,IconButton,Loading,Note,Panel,Row,confirmDialog} from '../../ui/kit'

export function ConnectionsTab(){
  const account=useAccount()
  const book=useBook()
  const online=isOnlineAccount(account)
  const demo=account.mode==='demo'

  const [remoteItems,setRemoteItems]=useState<Connection[]>([])
  const [status,setStatus]=useState<'loading'|'ready'|'error'>(online?'loading':'ready')
  const [loadError,setLoadError]=useState('')
  const [assistantURL,setAssistantURL]=useState('')

  useEffect(()=>{
    if(!online)return
    let active=true
    connector.url().then(url=>{if(active)setAssistantURL(url)}).catch(()=>{})
    return ()=>{active=false}
  },[online,account.id])

  const loadConnections=useCallback(async()=>{
    if(!online)return
    setStatus('loading')
    setLoadError('')
    try{
      const items=await connector.list()
      setRemoteItems(items)
      setStatus('ready')
    }catch(e){
      setLoadError(message(e))
      setStatus('error')
    }
  },[online])

  useEffect(()=>{
    if(!online)return
    let active=true
    setStatus('loading')
    setLoadError('')
    connector.list().then(items=>{
      if(!active)return
      setRemoteItems(items)
      setStatus('ready')
    }).catch(e=>{
      if(!active)return
      setLoadError(message(e))
      setStatus('error')
    })
    return ()=>{active=false}
  },[online,account.id])

  const connections=online?remoteItems:book.connections

  const copyConnector=()=>{
    if(!assistantURL)return
    void copyText(assistantURL).then(()=>notify('Dirección del conector copiada')).catch(fail)
  }

  const revokeConnection=(item:Connection)=>{
    confirmDialog(
      '¿Revocar el acceso?',
      <>
        <p><strong>{item.app}</strong> perderá el acceso {item.write?'de lectura y escritura':'de solo lectura'} a tu cuenta.</p>
        <p>Si vuelve a necesitarlo, tendrás que autorizarla de nuevo.</p>
      </>,
      async()=>{
        if(online){
          await connector.revoke(item.id)
          setRemoteItems(xs=>xs.filter(x=>x.id!==item.id))
          notify('Acceso revocado')
        }else{
          await commit(b=>{b.connections=b.connections.filter(x=>x.id!==item.id)},'Acceso revocado')
        }
      },
      'Revocar acceso'
    )
  }

  return <div className="stack">
    <Panel
      title="Conector para asistentes"
      subtitle="Dirección para enlazar asistentes compatibles con tu cuenta real de Flowt."
      action={online&&assistantURL?<Badge tone="info">Disponible</Badge>:<Badge>No disponible</Badge>}
    >
      {online&&assistantURL?(
        <div className="flow">
          <div className="settings-connector-box">
            <code className="settings-connector-url">{assistantURL}</code>
            <Button size="sm" variant="primary" icon={Copy} onClick={copyConnector}>Copiar dirección</Button>
          </div>
          <small>Solo se muestra cuando el servicio está configurado y tu cuenta real está desbloqueada.</small>
        </div>
      ):demo?(
        <Note tone="neutral">El conector para asistentes no está disponible en el modo demo. Entra con tu cuenta real cuando el servicio esté configurado.</Note>
      ):!hasService?(
        <Note tone="neutral">No hay un servidor de Flowt configurado en este entorno. Configura el servicio y la dirección del conector para usar esta función.</Note>
      ):(
        <Note tone="neutral">El conector para asistentes no está configurado en este servidor.</Note>
      )}
    </Panel>

    <Panel
      title="Aplicaciones conectadas"
      subtitle="Consulta qué aplicaciones tienen acceso a tu cuenta y revócalas por separado."
      action={online&&(
        <IconButton
          icon={RefreshCw}
          label="Actualizar aplicaciones conectadas"
          disabled={status==='loading'}
          onClick={()=>void loadConnections()}
        />
      )}
    >
      <div className="flow">
        {!online&&(
          <Note tone="neutral">
            {demo
              ?'Datos de ejemplo en la demo. Las conexiones reales se gestionan cuando hay un servidor configurado.'
              :'No hay un servidor configurado en este entorno. Se muestran las conexiones guardadas localmente en esta cuenta de prueba.'}
          </Note>
        )}
        {online&&status==='loading'?(
          <Loading label="Consultando aplicaciones conectadas…"/>
        ):online&&status==='error'?(
          <Note tone="error" action={<Button size="sm" icon={RefreshCw} onClick={()=>void loadConnections()}>Reintentar</Button>}>
            {loadError}
          </Note>
        ):connections.length?(
          <div className="list">
            {connections.map(item=><Row
              key={item.id}
              className="settings-conn-row"
              icon={<Mark icon={Link2} color="var(--accent)" size={38}/>}
              title={<span className="inline wrap">
                <span>{item.app}</span>
                <Badge tone={item.write?'warn':'info'}>{item.write?'Lectura y escritura':'Solo lectura'}</Badge>
              </span>}
              description={<span className="settings-conn-meta">
                <span className="settings-conn-dest">{item.destination}</span>
                <span>Conectada el {dateTime(item.since)} · {item.lastActive?'Última actividad: '+dateTime(item.lastActive):'Sin actividad registrada'}</span>
              </span>}
              tail={<Button size="sm" variant="danger-soft" onClick={()=>revokeConnection(item)}>Revocar</Button>}
            />)}
          </div>
        ):(
          <Empty
            icon={ShieldCheck}
            title="Sin aplicaciones conectadas"
            hint="Cuando autorices una aplicación externa aparecerá aquí con sus permisos y fechas de actividad."
          />
        )}
      </div>
    </Panel>

    {hasReviews?(
      <div className="settings-revisions">
        <Revisions/>
      </div>
    ):(
      <Panel title="Revisiones automáticas">
        <Note tone="neutral">El servicio de revisiones automáticas no está habilitado en este entorno.</Note>
      </Panel>
    )}
  </div>
}
