import {CalendarMinus2,Pause,PenLine,Play,Trash2,Undo2} from 'lucide-react'
import {useApp,useBook,change,commit,closeDialog} from '../store'
import {editSubscription} from '../actions'
import {catName,ensure,recentFirst,today,walletName} from '../domain/common'
import {annual,deleteSubscription,monthly,nextUnpaid,ownCost,saveSubscription,scheduleCancel,sharedRecovery,subscriptionsSummary,undoCancel} from '../domain/planning'
import {Badge,Button,Empty,KV,Metric,Money,Note,confirmDialog} from '../ui/kit'
import {PrivateNotice} from '../ui/sections'
import {ServiceMark} from '../ui/icons'
import {dateLabel,frequency,money,percent} from '../ui/format'
import {CompactMovement} from './ActivityRows'
export default function SubscriptionDetail({id}:{id:string}){
  const b=useBook()
  const hidden=useApp().conceal
  const s=b.subscriptions.find(item=>item.id===id)
  if(!s)return <Empty title="Esta suscripción ya no está disponible"/>
  const due=nextUnpaid(b,s)
  const charges=b.movements.filter(m=>m.subscriptionId===s.id&&m.kind==='expense'&&!m.internal).sort(recentFirst)
  const stats=subscriptionsSummary(b).items.find(x=>x.sub.id===s.id)
  const wallet=s.walletId?walletName(b,s.walletId):b.wallets.find(w=>w.kind==='subscriptions')?.name??'Reserva automática'
  const schedule=()=>due&&confirmDialog('¿Programar la baja en Flowt?',<div className="flow"><p>El {dateLabel(due,'full')} retiraremos {s.name} de tu lista. El próximo cobro ya no aparecerá en las previsiones.</p>
    <Note tone="warn">Recuerda cancelar el servicio directamente con el proveedor. Flowt solo modifica tus registros.</Note></div>,async()=>{
    await commit(d=>{const when=scheduleCancel(d,id);ensure(when===due,'Ha cambiado el próximo cobro. Comprueba la fecha.')},'Baja programada en Flowt')
    if(due===today())closeDialog()
  },'Programar baja',false)
  const remove=()=>confirmDialog('¿Eliminar '+s.name+'?','Se eliminará el registro de Flowt y se actualizará la reserva. Se conservarán los cargos anteriores. La baja con el proveedor se gestiona por separado.',async()=>{
    await commit(d=>deleteSubscription(d,id),'Suscripción eliminada')
    closeDialog()
  })
  const toggle=()=>change(d=>{
    const current=d.subscriptions.find(x=>x.id===id)
    ensure(current,'La suscripción ya no está disponible.')
    ensure(!current.cancelOn,'Deshaz primero la baja programada.')
    saveSubscription(d,{...current,active:!s.active})
  },s.active?'Suscripción en pausa':'Suscripción reactivada')
  if(hidden)return <PrivateNotice/>
  return <div className="stack">
    <div className="spread wrap"><div className="inline"><ServiceMark name={s.name} size={49}/><Metric label={frequency(s.interval)+' · '+catName(b,s.categoryId)} value={<Money cents={s.amount}/>}/></div>
      <Button size="sm" icon={PenLine} onClick={()=>editSubscription(s)}>Editar</Button></div>
    {s.cancelOn?<div className="flow"><Note tone="warn">Baja en Flowt el {dateLabel(s.cancelOn,'full')}. Comprueba que has cancelado el servicio con el proveedor.</Note>
      <Button icon={Undo2} disabled={s.cancelOn<=today()} onClick={()=>change(d=>{ensure(!!s.cancelOn&&s.cancelOn>today(),'La baja ya es efectiva.');undoCancel(d,id)},'Baja deshecha')}>Deshacer baja</Button></div>:<div className="inline wrap">
      <Button icon={s.active?Pause:Play} size="sm" variant="soft" onClick={toggle}>{s.active?'Pausar':'Reactivar'}</Button>
      {due&&<Button size="sm" icon={CalendarMinus2} onClick={schedule}>Programar baja</Button>}
    </div>}
    <div className="inset">
      <KV label="Primer cobro registrado">{dateLabel(s.start,'long')}</KV>
      <KV label="Próximo cobro">{due?dateLabel(due,'full'):s.cancelOn?'Baja programada':'En pausa'}</KV>
      <KV label="Cartera">{wallet}</KV>
      <KV label="Equivalente mensual">{money(monthly(s))}</KV>
      <KV label="Coste al año">{money(annual(s))}</KV>
      {stats&&<KV label="Peso en el total anual activo">{percent(stats.weight)}</KV>}
    </div>
    {s.own!==undefined&&<div className="inset">
      <h3>Cuota compartida</h3>
      <KV label="Tu parte por cobro">{money(ownCost(s))}</KV>
      <KV label="A recuperar por cobro">{money(sharedRecovery(s))}</KV>
      <KV label="Tu coste mensual">{money(monthly(s,true))}</KV>
      <KV label="Tu coste anual">{money(annual(s,true))}</KV>
    </div>}
    <div className="flow"><h3>Últimos cargos</h3>{charges.length?<div className="list">{charges.slice(0,5).map(m=><CompactMovement movement={m} key={m.id}/>)}</div>:<small>Todavía no hay cargos vinculados.</small>}</div>
    <div><Button icon={Trash2} size="sm" variant="danger-soft" onClick={remove}>Eliminar suscripción</Button></div>
  </div>
}
