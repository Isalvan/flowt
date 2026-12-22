import {useState} from 'react'
import {ArrowRight,Bell,CalendarClock,ChevronRight,Coins,Plus,Repeat2,Tag,Users,Wallet} from 'lucide-react'
import {go,useBook,useHistory,useApp} from '../store'
import {editSubscription,viewSubscription,viewWallet} from '../actions'
import {addMonths,catName,monthEnd,shareOf,today} from '../domain/common'
import {annual,detectServices,monthly,nextUnpaid,priceAlerts,subscriptionsSummary,upcomingCharges,type SubscriptionsSummary} from '../domain/planning'
import {Badge,Button,Empty,HistoryGate,KV,LinkButton,Metric,Money,Note,Panel,Row,Segmented,SmallSelect} from '../ui/kit'
import {dateLabel,daysLabel,frequency,money,percent,readable} from '../ui/format'
import {Mark,ServiceMark} from '../ui/icons'
import {Sections} from '../ui/sections'
import {SubscriptionAlerts} from '../features/SubscriptionAlerts'
import './subscriptions.css'
function Costs({stats:s}:{stats:SubscriptionsSummary}){
  const [basis,set]=useState<'month'|'year'>('month')
  const annual=basis==='year'
  const own=annual?s.ownAnnual:s.ownMonthly,all=annual?s.totalAnnual:s.totalMonthly
  const recovery=annual?s.sharedSavingsAnnual:s.sharedSavingsMonthly
  return <Panel className="cost-summary">
    <div className="spread wrap"><h2>Coste de tus suscripciones</h2><Segmented<'month'|'year'> label="Coste equivalente" options={[{key:'month',name:'Mensual'},{key:'year',name:'Anual'}]} value={basis} onChange={set}/></div>
    <div key={basis} className="cost-details">
      <Metric label="Tu parte" value={<Money cents={own}/>} detail={s.ownIncomeShare!==undefined?percent(s.ownIncomeShare)+' de tus ingresos habituales':undefined}/>
      <Metric label="Cuotas completas" value={<Money cents={all}/>} detail={s.incomeShare!==undefined?percent(s.incomeShare)+' de tus ingresos habituales':undefined}/>
      <Metric label="Ahorras al compartir" value={<Money className="up" cents={recovery}/>} detail={readable(s.items.filter(x=>x.sub.own!==undefined).length,'cuota compartida','cuotas compartidas')}/>
    </div>
  </Panel>
}
function Reserve({s}:{s:SubscriptionsSummary}){
  const b=useBook()
  const wallet=b.wallets.find(w=>w.active&&w.kind==='subscriptions')
  return <Panel className="reserve flow">
    <div className="inline"><Mark icon="Wallet" color={wallet?.color??'#4267ea'} size={39}/><h2>Reserva automática</h2></div>
    <div className="grid-2 keep"><Metric label="Cada mes" value={<Money cents={s.monthlyReserve}/>}/><Metric label="Acumulado" value={<Money cents={s.accumulated}/>}/></div>
    <small>Solo se reserva tu parte de las cuotas activas que no se cargan a otra cartera.</small>
    {wallet&&<div><LinkButton onClick={()=>viewWallet(wallet)}>Ver cartera</LinkButton></div>}
  </Panel>
}
function Schedule(){
  const b=useBook()
  const now=today()
  const {items,monthPending}=upcomingCharges(b,now,addMonths(now,12))
  const [limit,set]=useState(5)
  const upcoming=items.filter((x,i,a)=>a.findIndex(y=>y.sub.id===x.sub.id)===i)
  return <Panel title="Próximos cobros" action={<LinkButton onClick={()=>go('calendario')}>Calendario</LinkButton>}>
    <div className="inset spread wrap pending-charges"><span className="small">Pendiente en {dateLabel(now,'month').split(' ')[0]}</span><strong><Money cents={monthPending}/></strong></div>
    <div className="list">{upcoming.slice(0,limit).map(({sub,date,amount,days})=><Row key={sub.id+date} icon={<span className="calendar-stamp"><small>{dateLabel(date,'mini')}</small><strong>{Number(date.slice(8))}</strong></span>} title={sub.name} description={daysLabel(days)} tail={<Money cents={amount}/>} onClick={()=>viewSubscription(sub)}/>)}</div>
    {!upcoming.length?<Empty icon={CalendarClock} title="Sin cobros próximos" hint="No hay cuotas pendientes en los próximos 12 meses."/>:upcoming.length>5&&<div className="panel-footer"><LinkButton arrow={false} onClick={()=>set(limit===5?upcoming.length:5)}>{limit===5?'Ver los '+upcoming.length+' próximos cobros':'Mostrar menos'}</LinkButton></div>}
  </Panel>
}
function Services({categoryId,setCat,stats}:{categoryId:string;setCat:(cat:string)=>void;stats:SubscriptionsSummary}){
  const b=useBook()
  const [status,setStatus]=useState<'active'|'paused'>('active')
  const active=status==='active'
  const categories=b.categories.filter(c=>b.subscriptions.some(s=>s.categoryId===c.id))
  const rows=active?stats.items.map(x=>x.sub):b.subscriptions.filter(s=>!s.active&&(!categoryId||s.categoryId===categoryId))
  return <Panel className="subscriptions-table">
    <div className="spread wrap service-filters">
      <Segmented<'active'|'paused'> label="Estado de suscripción" options={[{key:'active',name:'Activas ('+stats.activeCount+')'},{key:'paused',name:'Inactivas ('+stats.inactiveCount+')'}]} value={status} onChange={setStatus}/>
      <SmallSelect icon={Tag} label="Filtrar por categoría" value={categoryId} onChange={e=>setCat(e.target.value)}><option value="">Todas las categorías</option>{categories.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</SmallSelect>
    </div>
    {rows.length?<div key={status} className="services-scroll">
      <div className="service-line column-labels" aria-hidden><span>Servicio</span><span>Al mes</span><span>Al año {active?'↓':''}</span><span>{active?'Peso anual':'Estado'}</span><span/></div>
      {rows.map((s,i)=>{
        const share=stats.items[i]?.weight??0
        return <button type="button" className="service-line" key={s.id} onClick={()=>viewSubscription(s)}>
          <span className="service-name"><ServiceMark name={s.name} size={40} icon="Repeat"/><span className="tight">
            <strong>{s.name}{s.own!==undefined&&<Users aria-label="Compartida" size={14}/>}</strong>
            <small>{catName(b,s.categoryId)} · {frequency(s.interval)}</small>
            {s.cancelOn&&<small className="warning">Baja el {dateLabel(s.cancelOn,'long')}</small>}
            <small className="mobile-weight">{active?percent(share)+' del total anual':'En pausa'}</small>
          </span></span>
          <span className="monthly-cell"><Money cents={monthly(s)}/><small>/mes</small></span>
          <span className="annual-cell"><Money cents={annual(s)}/><small>/año</small></span>
          <span className="weight-cell">{active?<><span>{percent(share)}</span><i><i style={{width:share*100+'%'}}/></i></>:<Badge>En pausa</Badge>}</span>
          <ChevronRight className="muted" size={16}/>
        </button>
      })}
    </div>:<Empty icon={Repeat2} title={categoryId?'No hay coincidencias':active?'Sin suscripciones activas':'Sin suscripciones en pausa'} hint={categoryId?'Prueba con otra categoría.':active?'Añade una suscripción para calcular el coste de tus cuotas.':'Las cuotas en pausa se pueden reactivar en cualquier momento.'}>{categoryId?<Button onClick={()=>setCat('')}>Quitar filtro</Button>:active&&<Button onClick={()=>editSubscription()}>Añadir suscripción</Button>}</Empty>}
  </Panel>
}
export default function Subscriptions(){
  const b=useBook(),{query}=useApp()
  useHistory()
  const [cat,setCat]=useState('')
  const categoryId=b.subscriptions.some(x=>x.categoryId===cat)?cat:''
  const stats=subscriptionsSummary(b,{categoryId})
  const alerts=priceAlerts(b).length+detectServices(b).length
  const tab=query.get('tab')==='avisos'?'avisos':'servicios'
  return <div className="stack subscriptions-page">
    <div className="spread wrap sub-toolbar">
      <Sections label="Suscripciones" selected={tab} items={[{key:'servicios',label:'Mis suscripciones'},{key:'avisos',label:'Avisos',count:alerts}]}/>
      <Button icon={Plus} variant="primary" onClick={()=>editSubscription()}>Nueva suscripción</Button>
    </div>
    <HistoryGate>
    {tab==='avisos'?<SubscriptionAlerts/>:<>
      <Costs stats={stats}/>
      <div className="split-grid sub-grid">
        <div className="stack">
          <Services categoryId={categoryId} setCat={setCat} stats={stats}/>
          {alerts>0&&<Panel className="alerts-link"><Row icon={<Mark icon={Bell} color="#c27c22"/>} title={readable(alerts,'aviso','avisos')+' por revisar'} description="Subidas de precio y nuevos pagos recurrentes" arrow onClick={()=>go('suscripciones',{tab:'avisos'})}/></Panel>}
        </div>
        <div className="stack"><Schedule/><Reserve s={stats}/></div>
      </div>
    </>}
    </HistoryGate>
  </div>
}
