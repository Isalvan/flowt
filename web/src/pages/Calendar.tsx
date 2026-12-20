import {useRef,useState,type KeyboardEvent} from 'react'
import {ArrowDownLeft,ArrowUpRight,CalendarCheck,CalendarDays,ChevronLeft,ChevronRight,Clock3,Plus} from 'lucide-react'
import {go,useBook,useHistory,useApp} from '../store'
import {addDays,addMonths,asDate,daysBetween,monthEnd,monthStart,net,recentFirst,sum,today,validDay,walletName} from '../domain/common'
import {calendarMonth,payday,type CalendarDay} from '../domain/planning'
import {createMovement,viewSubscription} from '../actions'
import {cap,dateLabel,money,readable} from '../ui/format'
import {Badge,Button,Empty,HistoryGate,IconButton,LinkButton,Metric,Money,Panel,Row} from '../ui/kit'
import {Mark,ServiceMark} from '../ui/icons'
import {Sections} from '../ui/sections'
import {CompactMovement} from '../features/ActivityRows'
import {Salary} from '../features/Salary'
import './calendar.css'

function DayDetail({day}:{day:CalendarDay}){
  const b=useBook()
  const internal=b.movements.filter(m=>m.internal&&m.date===day.date)
  const salary=payday(b).last
  const planned=day.subscriptions.length||day.salaryExpected
  return <Panel className="calendar-detail" title={cap(dateLabel(day.date,'weekday'))} action={<IconButton label="Añadir movimiento este día" icon={Plus} onClick={()=>createMovement({date:day.date})}/>}>
    <div key={day.date} className="flow">
      <div className="inset grid-2 keep"><Metric label="Ingresos" value={<Money cents={day.income} className="up"/>}/><Metric label="Gastos" value={<Money cents={day.expense}/>}/></div>
      {day.movements.length>0&&<div className="list">{day.movements.map(m=><CompactMovement key={m.id} movement={m}/>)}</div>}
      {internal.length>0&&<div className="flow"><h3>Operaciones internas</h3><div className="list">{internal.map(m=><CompactMovement key={m.id} movement={m}/>)}</div></div>}
      {!!planned&&<div className="flow">
        <h3>Previstos</h3>
        <div className="list">{day.salaryExpected&&<Row title="Nómina estimada" description="Según tus últimos cobros" icon={<Mark icon="BriefcaseBusiness"/>} tail={salary&&<Money cents={salary.amount} paint sign/>} onClick={()=>go('calendario',{tab:'nomina'})}/>}
          {day.subscriptions.map(({sub,amount})=><Row key={sub.id} title={sub.name} description={'Cuota · '+(sub.walletId?walletName(b,sub.walletId):'Suscripciones')} icon={<ServiceMark name={sub.name}/>} tail={<Money cents={-amount}/>} onClick={()=>viewSubscription(sub)}/>)}</div>
      </div>}
      {!day.movements.length&&!internal.length&&!planned&&<Empty icon={CalendarDays} title="Día sin movimientos" hint="Aquí verás las operaciones realizadas o previstas para esta fecha."/>}
    </div>
  </Panel>
}
function Month(){
  const b=useBook(),{query,conceal}=useApp()
  const now=today()
  const urlDate=query.get('dia')??''
  const [picked,setDate]=useState(validDay(urlDate)?urlDate:now)
  const [direction,setDirection]=useState(0)
  const ref=useRef<HTMLDivElement>(null)
  const month=picked.slice(0,7)
  const cal=calendarMonth(b,month)
  const leading=(asDate(cal.from).getDay()+6)%7
  const trailing=(7-(leading+cal.days.length)%7)%7
  const internal=new Set(b.movements.filter(m=>!!m.internal).map(m=>m.date))
  const day=cal.days[Number(picked.slice(-2))-1]
  function select(d:string,focus=false){
    if(!validDay(d))return
    setDirection(d>picked?1:-1)
    setDate(d)
    if(focus)requestAnimationFrame(()=>ref.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true}))
  }
  const jump=(date:string)=>{
    if(!validDay(date))return
    if(monthStart(date)===monthStart(now))return select(now)
    const target=calendarMonth(b,date.slice(0,7))
    const preferred=target.days.find(x=>x.movements.length||x.salaryExpected||x.subscriptions.length||internal.has(x.date))
    select(preferred?.date??target.from)
  }
  const onKey=(e:KeyboardEvent)=>{
    const step:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}
    const value=step[e.key]
    const date=value?addDays(picked,value):e.key==='Home'?cal.from:e.key==='End'?cal.to:e.key==='PageUp'?addMonths(picked,-1):e.key==='PageDown'?addMonths(picked,1):undefined
    if(date){e.preventDefault();select(date,true)}
  }
  const biggest=cal.highestExpenseDay
  const future=cal.from>now
  return <div className="stack calendar-page">
    <div className="spread wrap calendar-controls"><div className="inline">
      <IconButton icon={ChevronLeft} label="Mes anterior" onClick={()=>jump(addMonths(cal.from,-1))}/>
      <h2 className="month-choice"><span>{cap(dateLabel(cal.from,'month'))}</span><input type="month" value={month} onClick={e=>{try{e.currentTarget.showPicker?.()}catch{/* selector nativo */}}} onChange={e=>jump(e.target.value+'-01')} aria-label="Elegir mes"/></h2>
      <IconButton icon={ChevronRight} label="Mes siguiente" onClick={()=>jump(addMonths(cal.from,1))}/>
      <Button size="sm" onClick={()=>select(now)}>Hoy</Button>
    </div><span className="muted small calendar-hint">Mes natural · Solo se suman los movimientos realizados</span></div>
    <Panel className="calendar-totals grid-4">
      <Metric label="Ingresos" value={<Money className="up" cents={cal.income}/>}/>
      <Metric label="Gastos" value={<Money cents={cal.expense}/>} />
      <Metric label="Gasto diario medio" value={future?'—':<Money cents={cal.averageDailyExpense}/>} detail={cal.elapsedDays?readable(cal.elapsedDays,'día transcurrido','días transcurridos'):undefined}/>
      <Metric label="Mayor gasto diario" value={biggest?<Money cents={biggest.amount}/>:'—'} detail={biggest&&<LinkButton arrow={false} onClick={()=>select(biggest.date,true)}>{dateLabel(biggest.date,'weekday')}</LinkButton>}/>
    </Panel>
    <div className="calendar-layout">
      <Panel className="month-panel">
        <div className="week-heading" aria-hidden>{['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(d=><span key={d}>{d}</span>)}</div>
        <div ref={ref} className={'month-grid '+(direction===-1?'back':'forward')} role="group" aria-label={dateLabel(cal.from,'month')} onKeyDown={onKey} key={month}>
          {Array.from({length:leading},(_,i)=><span className="off-day" key={'start-'+i}>{Number(addDays(cal.from,i-leading).slice(-2))}</span>)}
          {cal.days.map(d=>{
            const planned=d.salaryExpected||d.subscriptions.length>0
            const label=[dateLabel(d.date,'full'),d.income?'Ingresos '+money(d.income):'',d.expense?'Gastos '+money(d.expense):'',d.salaryExpected?'Nómina prevista':'',d.subscriptions.map(s=>s.sub.name).join(', '),internal.has(d.date)?'Movimiento interno':''].filter(Boolean).join('. ')
            return <button type="button" className={'day-cell'+(d.date===now?' today':'')+(d.date>now?' future':'')} key={d.date} tabIndex={d.date===picked?0:-1} aria-description={label} aria-current={d.date===now?'date':undefined} aria-pressed={d.date===picked} onClick={()=>select(d.date)}>
              <span className="date-index">{Number(d.date.slice(-2))}</span>
              <span className="day-values">
                {d.income>0&&<span className="up">+{money(d.income,false,0)}</span>}
                {d.expense>0&&<span>−{money(d.expense,false,0)}</span>}
                {d.salaryExpected&&<span className="expected-pay">Nómina</span>}
                {d.subscriptions.length>0&&<span className="expected-sub">{d.subscriptions.length===1?d.subscriptions[0].sub.name:readable(d.subscriptions.length,'cuota')}</span>}
                {internal.has(d.date)&&<span className="internal-stamp">Interno</span>}
                {!d.income&&!d.expense&&d.movements.length>0&&<span className="internal-stamp">Compensado</span>}
              </span>
              <span className="day-dots">{d.income>0&&<i className="income"/>}{d.expense>0&&<i className="expense"/>}{planned&&<i className="expected"/>}{(internal.has(d.date)||!d.expense&&!d.income&&d.movements.length>0)&&<i className="neutral"/>}</span>
            </button>
          })}
          {Array.from({length:trailing},(_,i)=><span className="off-day" key={'end-'+i}>{i+1}</span>)}
        </div>
        <div className="month-legend"><span><i className="income"/>Ingreso</span><span><i className="expense"/>Gasto</span><span><i className="expected"/>Previsto</span><span><i className="neutral"/>Otros</span></div>
      </Panel>
      <div className="stack">
        <DayDetail day={day}/>
        {cal.to>=now&&<Panel title={future?'Previsión del mes':'Lo que queda del mes'}>
          <div className="flow">
            {cal.expectedSalaries.length>0&&<Row title="Nómina prevista" icon={<Mark icon="BriefcaseBusiness"/>} description={dateLabel(cal.expectedSalaries[0],'weekday')} arrow onClick={()=>select(cal.expectedSalaries[0])}/>}
            <div className="spread wrap"><small>{readable(cal.scheduledSubscriptions.length,'cuota pendiente','cuotas pendientes')}</small><strong>{money(sum(cal.scheduledSubscriptions,s=>s.amount))}</strong></div>
            <div className="list">{cal.scheduledSubscriptions.map(x=><Row key={x.sub.id+x.date} icon={<ServiceMark name={x.sub.name} size={31}/>} title={x.sub.name} description={dateLabel(x.date)} tail={<Money cents={x.amount}/>} onClick={()=>select(x.date)}/>)}</div>
          </div>
        </Panel>}
      </div>
    </div>
  </div>
}
export default function Calendar(){
  useHistory()
  const tab=useApp().query.get('tab')==='nomina'?'nomina':'mes'
  return <div className="stack"><Sections selected={tab} items={[{key:'mes',label:'Mes a mes'},{key:'nomina',label:'Ciclo de nómina'}]} label="Calendario"/><HistoryGate>{tab==='mes'?<Month/>:<Salary/>}</HistoryGate></div>
}
