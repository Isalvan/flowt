import {ArrowRight,BellRing,CheckCheck,Repeat2,TrendingUp} from 'lucide-react'
import {change,commit,useBook} from '../store'
import {editSubscription,viewMovement,viewSubscription} from '../actions'
import {active,addMonths,ensure,today} from '../domain/common'
import {applyPriceUpdate,detectServices,dismissService,ignorePriceAlert,priceAlerts,type DetectedService,type PriceAlert} from '../domain/planning'
import {Badge,Button,Empty,LinkButton,Metric,Money,Note,Panel,Row,confirmDialog} from '../ui/kit'
import {dateLabel,frequency,money,readable} from '../ui/format'
import {ServiceMark} from '../ui/icons'
function Price({x}:{x:PriceAlert}){
  const {sub,movement,monthlyDelta,annualDelta}=x
  const shared=sub.own!==undefined
  const update=()=>confirmDialog('Actualizar cuota de '+sub.name,<div className="flow"><p>Pasarás de {money(sub.amount)} a {money(movement.amount)} por cobro. La previsión y la reserva se actualizarán al guardar.</p>
    {shared&&<Note tone="warn">Se conserva tu parte de {money(sub.own!)}. Revísala con las demás personas.</Note>}</div>,()=>commit(d=>{
      ensure(priceAlerts(d).some(a=>a.movement.id===movement.id&&a.sub.id===sub.id),'Este aviso ya no está disponible.')
      applyPriceUpdate(d,sub.id,movement.amount)
    },shared?'Cuota actualizada. Revisa tu parte en la suscripción.':'Cuota actualizada'),'Actualizar cuota',false)
  return <Panel className="flow">
    <Row icon={<ServiceMark name={sub.name} size={44}/>} title={sub.name} description={'Cargo del '+dateLabel(movement.date,'long')+' · '+frequency(sub.interval)} tail={<Badge tone="warn"><TrendingUp size={14}/>Subida</Badge>} onClick={()=>viewSubscription(sub)}/>
    <div className="inline price-jump"><span>{money(sub.amount)}</span><ArrowRight size={20}/><Money cents={movement.amount}/></div>
    <div className="grid-2 keep inset"><Metric label="Más al mes" value={<Money cents={monthlyDelta} sign/>}/><Metric label="Más al año" value={<Money cents={annualDelta} sign/>}/></div>
    <LinkButton className="from-start" onClick={()=>viewMovement(movement)}>Ver último cargo</LinkButton>
    <div className="inline wrap"><Button variant="primary" onClick={update}>Actualizar cuota</Button><Button onClick={()=>change(d=>ignorePriceAlert(d,movement.id),'Aviso ignorado para este cargo')}>Ignorar esta subida</Button></div>
  </Panel>
}
function Service({x}:{x:DetectedService}){
  const b=useBook()
  const wallet=active(b).find(w=>w.id===x.last.walletId&&w.kind!=='internal')
  return <div className="suggest-service flow">
    <Row icon={<ServiceMark name={x.name} size={41} icon="Repeat"/>} title={x.name} description={readable(x.months.length,'mes','meses')+' consecutivos · Último cargo el '+dateLabel(x.last.date,'long')} tail={<><Money cents={x.amount}/><small>al mes</small></>} arrow onClick={()=>viewMovement(x.last)}/>
    <div className="month-chain" aria-label="Meses con un único cargo">{x.months.map(month=><span key={month} title={dateLabel(month+'-01','month')}>{dateLabel(month+'-01','mini')} {month.slice(2,4)}</span>)}</div>
    <div className="inline wrap"><Button size="sm" variant="soft" icon={Repeat2} onClick={()=>editSubscription({id:'',name:x.name,amount:x.amount,categoryId:x.last.categoryId??'',walletId:wallet?.id,interval:1,start:x.last.date,active:true},x.key)}>Preparar alta</Button>
      <Button size="sm" variant="ghost" onClick={()=>change(d=>dismissService(d,x.key),'Sugerencia descartada')}>Descartar</Button>
    </div>
  </div>
}
export function SubscriptionAlerts(){
  const b=useBook()
  const prices=priceAlerts(b),services=detectServices(b)
  if(!prices.length&&!services.length)return <Panel><Empty icon={CheckCheck} title="Estás al día" hint="Aquí verás subidas de precio y pagos que parecen suscripciones."/></Panel>
  return <div className="stack">
    {prices.length>0&&<div className="flow"><h2>Subidas de precio</h2><div className="grid-2">{prices.map(x=><Price key={x.movement.id} x={x}/>)}</div></div>}
    {services.length>0&&<Panel title="Pagos recurrentes detectados" subtitle="Un cargo bancario al mes durante al menos tres meses seguidos. Revisa cada propuesta antes de añadirla." action={<Badge>{services.length}</Badge>}>
      <div className="service-grid">{services.map(x=><Service key={x.key} x={x}/>)}</div>
    </Panel>}
  </div>
}
