import {useState} from 'react'
import {ArrowRight,BriefcaseBusiness,CalendarDays,ChevronLeft,ChevronRight,Clock3,Plus} from 'lucide-react'
import {addDays,daysBetween,isSalary,shareOf,sum,today} from '../domain/common'
import {salaryCycle} from '../domain/insights'
import {useBook} from '../store'
import {createMovement,viewMovement,viewSubscription,viewWallet} from '../actions'
import {Badge,Button,Empty,IconButton,KV,LinkButton,Metric,Money,Note,Panel,Row,SmallSelect} from '../ui/kit'
import {Mark,ServiceMark} from '../ui/icons'
import {cap,dateLabel,daysLabel,money,number,percent,readable} from '../ui/format'

function PaydayRing({elapsed,total}:{elapsed:number;total:number}){
  const n=Math.max(1,Math.min(60,total))
  const left=Math.max(0,total-elapsed)
  return <div className="payday-ring" aria-hidden="true">
    <svg viewBox="0 0 124 124">
      {Array.from({length:n},(_,i)=><path key={i} d="M62 7V14" stroke={i/n<elapsed/total?'var(--accent)':'var(--line2)'} strokeWidth={n>35?2.7:4} strokeLinecap="round" transform={'rotate('+(i*360/n)+' 62 62)'} style={{animationDelay:i*9+'ms'}}/>)}
    </svg>
    <div><strong>{left||'Hoy'}</strong>{left>0&&<small>{left===1?'día':'días'}</small>}</div>
  </div>
}
export function Salary(){
  const b=useBook()
  const dates=[...new Set(b.movements.filter(m=>isSalary(b,m)&&m.date<=today()).map(m=>m.date))].sort().reverse()
  const [picked,set]=useState('')
  const index=Math.max(0,dates.indexOf(picked))
  const current=index===0
  const to=current?today():addDays(dates[index-1],-1)
  const cycle=salaryCycle(b,to)
  if(!cycle)return <Panel><Empty icon={BriefcaseBusiness} title="Aún no hay nóminas" hint="Registra un ingreso con la categoría Nómina o indícalo en el concepto. Podrás ver el reparto y el dinero libre hasta el próximo cobro."><Button icon={Plus} onClick={()=>createMovement({kind:'income',concept:'Nómina'})}>Añadir nómina</Button></Empty></Panel>
  const {last,previous,remaining,free,spend,upcoming,savings,subs,registered,split,daily,prior}=cycle
  const next=current?cycle.next:dates[index-1]
  const days=next?daysBetween(to,next):undefined
  const items:[string,number,string][]=[['Dinero libre',free,'var(--chart)'],['Ahorro',savings,'#6d8ceb'],['Suscripciones',subs,'#ef995d']]
  if(cycle.unassigned)items.push(['Sin asignar',cycle.unassigned,'var(--muted)'])
  const total=sum(upcoming,x=>x.amount)
  return <div className="stack salary-page">
    <div className="spread wrap">
      <h2>{current?'Ciclo actual':'Ciclo cerrado'} · {dateLabel(last.date,'long')}</h2>
      <div className="inline">
        <IconButton icon={ChevronLeft} label="Ciclo anterior" disabled={index>=dates.length-1} onClick={()=>set(dates[index+1])}/>
        <SmallSelect label="Elegir nómina" value={last.date} onChange={e=>set(e.target.value)}>{dates.map((d,i)=><option key={d} value={d}>{dateLabel(d,'long')}{i===0?' · Actual':''}</option>)}</SmallSelect>
        <IconButton icon={ChevronRight} label="Ciclo siguiente" disabled={current} onClick={()=>set(dates[index-1])}/>
      </div>
    </div>
    <div className="grid-2 salary-summary" key={last.id}>
      <Panel className="paycheck">
        <div className="flow">
          <div className="inline"><Mark icon="BriefcaseBusiness" size={40}/><h2>{current?'Última nómina':'Nómina recibida'}</h2></div>
          <Metric label={dateLabel(last.date,'full')} value={<Money cents={last.amount}/>} detail={previous?<><Money sign paint cents={last.amount-previous.amount}/> respecto a la anterior</>:'Primera nómina del historial'}/>
          <LinkButton onClick={()=>viewMovement(last)}>Ver ingreso</LinkButton>
        </div>
        {current&&next&&<PaydayRing elapsed={daysBetween(last.date,to)} total={daysBetween(last.date,next)}/>}
        <div className="wage-next">{next?<><span>{current?'Próxima nómina estimada':'Siguiente nómina'}</span><strong>{dateLabel(next,'full')}</strong></>:<span>Sin datos recientes para estimar la próxima nómina.</span>}</div>
      </Panel>
      <Panel className="payday-free">
        <h2>Dinero libre</h2>
        <div className="grid-2 keep"><Metric label={current?'Te queda':'Quedó al cierre'} value={<Money cents={remaining} className={remaining<0?'down':'accent'}/>}/>
          {current&&days!==undefined?<Metric label={days>0?'Al día hasta la nómina':'Disponible para hoy'} value={<Money cents={daily}/>}/>:<Metric label="Asignado al cobrar" value={<Money cents={free}/>}/>}</div>
        <div className="tight">
          <div className="salary-bar"><i style={{width:Math.min(100,free?100*spend/free:spend?100:0)+'%',background:remaining<0?'var(--red)':'var(--chart)'}}/></div>
          <div className="spread small wrap"><span>Gastado <strong>{money(spend)}</strong> de {money(free)}</span><strong>{free>0?percent(spend/free):'—'}</strong></div>
        </div>
        {remaining<0?<Note tone="warn">Has superado la parte libre en {money(-remaining)}.</Note>:<small>Se descuentan los gastos netos desde el cobro, salvo los de carteras de ahorro o de la reserva de suscripciones.</small>}
      </Panel>
    </div>
    <div className="split-grid salary-panels">
      <Panel title="Destino de la nómina" action={<Badge tone={registered?'positive':'warn'}>{registered?'Registrado':'Reconstruido'}</Badge>}>
        {!registered&&<Note tone="warn">Este ingreso no conserva su reparto original. Hemos aplicado las reglas actuales como referencia.</Note>}
        <div className="payday-distribution">
          <div className="salary-bar" key={last.id}>{items.map(([name,value,color])=>value>0&&<i key={name} style={{width:100*value/last.amount+'%',background:color}}/>)}</div>
          <div className="salary-keys">{items.map(([name,value,color])=><div key={name}><small><i style={{background:color}}/>{name}</small><strong>{money(value)}</strong></div>)}</div>
        </div>
        <div className="list">{split.map(({wallet,amount})=><Row key={wallet.id} icon={<Mark icon={wallet.icon} size={39} color={wallet.color}/>} title={wallet.name} description={!wallet.active?'Cartera inactiva':wallet.kind==='subscriptions'?'Reserva de cuotas':wallet.goal?'Ahorro':'Dinero libre'} tail={<><Money cents={amount}/><small>{percent(amount/last.amount)}</small></>} onClick={wallet.active?()=>viewWallet(wallet):undefined}/>)}</div>
      </Panel>
      <div className="stack">
        {current&&<Panel title="Antes de la próxima nómina" action={next&&<Money cents={total}/>}>
          {next?upcoming.length?<div className="list">{upcoming.map(x=><Row key={x.date+x.sub.id} icon={<ServiceMark name={x.sub.name}/>} title={x.sub.name} description={dateLabel(x.date,'long')} tail={<Money cents={x.amount}/>} onClick={()=>viewSubscription(x.sub)}/>)}</div>:<small>Sin suscripciones pendientes hasta el {dateLabel(next,'full')}.</small>:<small>Se necesita un cobro de nómina en los últimos 190 días.</small>}
        </Panel>}
        <Panel title="Comparación de ciclos" subtitle={previous?'Anterior del '+dateLabel(previous.date)+' al '+dateLabel(addDays(last.date,-1),'long'):undefined}>
          {prior?<div className="cycle-compare">
            <div><span/><small>Anterior</small><small>{current?'Hasta hoy':'Selección'}</small></div>
            {([['income','Ingresos'],['expenses','Gastos'],['balance','Balance']] as const).map(([field,label])=><div key={field}><span>{label}</span><Money cents={prior[field]} paint={field==='balance'} sign={field==='balance'}/><Money cents={cycle.current[field]} paint={field==='balance'} sign={field==='balance'}/></div>)}
            <small>El ciclo anterior cerró {prior.balance===0?'en equilibrio':prior.balance>0?'con excedente':'con déficit'}.</small>
          </div>:<small>Necesitas dos nóminas para comparar ciclos.</small>}
        </Panel>
      </div>
    </div>
  </div>
}
