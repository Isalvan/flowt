import {useState} from 'react'
import {ArrowDownLeft,ArrowUpRight,CalendarDays,ChevronDown,Eye,EyeOff,Repeat,ScanLine,ArrowLeftRight,Wallet,TrendingUp,TrendingDown,ChartNoAxesCombined} from 'lucide-react'
import {getState,go,openDialog,patch,preference,useApp,useBook,useHistory} from '../store'
import {active,addDays,addMonths,catName,daysBetween,monthEnd,monthStart,net,recentFirst,signed,sum,today,totalBalance,walletName} from '../domain/common'
import {allTime,balances,between,categoriesOf,series, type Range} from '../domain/insights'
import {payday,period,upcomingCharges} from '../domain/planning'
import {viewMovement,viewSubscription,viewWallet,transferFunds,scanTicket} from '../actions'
import {cap,dateLabel,daysLabel,money,number,percent,relative,MASK} from '../ui/format'
import {MovementIcon} from '../ui/MovementIcon'
import {Mark,ServiceMark} from '../ui/icons'
import {Donut,LineChart} from '../ui/charts'
import {Badge,Button,Dropdown,Empty,HeaderContext,HistoryGate,IconButton,LinkButton,Metric,Money,Panel,Row,SmallSelect} from '../ui/kit'
import type {Movement} from '../domain/model'
import {usePrivacySignal} from '../ui/privacySignal'
import {Coast} from '../ui/Coast'
import './overview.css'
import {WrappedBanner} from '../features/wrapped/Wrapped'

function Trend({range:selected,offset}:{range:Range;offset:number}){
  const b=useBook()
  const [view,setView]=useState('6')
  const now=offset<0?selected.to:today()
  const range=view==='period'?selected:{from:view==='30d'?addDays(now,-29):view==='month'?monthStart(now):addMonths(monthStart(now),1-Number(view)),to:now}
  const points=series(b,range,'balance',b.settings.reference)
  const stride=view==='12'?9:view==='6'?5:view==='3'?3:1
  const chart=points.filter((p,i)=>i%stride===0||i===points.length-1)

  return <Panel className="trend-panel" title="Evolución del saldo" action={<SmallSelect label="Intervalo de evolución" value={view} onChange={e=>setView(e.target.value)}>
    <option value="period">Período elegido</option><option value="30d">Últimos 30 días</option>{[3,6,12].map(m=><option key={m} value={m}>{m} meses</option>)}</SmallSelect>}>
    <HistoryGate><LineChart data={chart} height={244} fullNumbers labels={view==='3'?5:6} format={['6','12'].includes(view)?'mini':'short'} description="Evolución del saldo en euros" soft={.32}/></HistoryGate>
  </Panel>
}
export function RecentList({rows}:{rows:Movement[]}){
  const b=useBook()
  return <div className="list recent-list">{rows.map(m=>{
    return <Row key={m.id} icon={<MovementIcon movement={m} size={39}/>}
      title={m.concept} description={<>{m.internal?'Operación interna':catName(b,m.categoryId)}<span className="recent-day"> · {relative(m.date)}</span></>}
      tail={<><span className="recent-meta">{walletName(b,m.walletId)}</span><span className="recent-date">{relative(m.date)}</span>
      <Money cents={signed(m,net(b,m))} sign className={m.kind==='income'?'up':''}/></>} onClick={()=>viewMovement(m)}/>
  })}</div>
}
function BalanceHero({range,label}:{range:Range;label:string}){
  const {conceal,history,theme,panels}=useApp()
  const hero=usePrivacySignal(conceal,theme,panels.length>0)
  const b=useBook()
  const stats=balances(b,between(b.movements,range))
  const ref=active(b).find(w=>w.id===b.settings.reference)
  const balance=ref?.balance??totalBalance(b)
  const parts=number(Math.abs(balance)/100).split(',')
  const magnitude=conceal?0:Math.abs(balance)
  const wide=!conceal&&Math.max(stats.income,stats.expenses,Math.abs(stats.balance))>=10000000
  return <section ref={hero} className="balance-hero" aria-label="Saldo de hoy">
    <Coast/>
    <div className="hero-upper"><Dropdown label="Cambiar saldo de referencia" align="start" className="balance-select" items={[
      {label:'Saldo total',icon:Wallet,selected:!ref,onSelect:()=>preference({reference:undefined})},
      ...active(b).map(w=>({label:w.name,selected:ref?.id===w.id,onSelect:()=>preference({reference:w.id})}))]}>
      <span>{ref?.name??'Saldo total'}</span><ChevronDown size={16}/></Dropdown>
      <IconButton label={conceal?'Mostrar importes':'Ocultar importes'} icon={conceal?EyeOff:Eye} size={18} onClick={()=>patch({conceal:!conceal})}/>
    </div>
    <div className={'hero-money money'+(magnitude>=100000000?' xlong':magnitude>=10000000?' long':'')} key={conceal?'hidden':balance}>{conceal?<span className="masked-total" aria-label="Saldo oculto">{Array.from(MASK,(_,i)=><i key={i}>{'•'}</i>)}</span>:<>{balance<0?'−':''}{parts[0]}<span>,{parts[1]} €</span></>}</div>
    <div className={'hero-metrics'+(wide?' wide-stats':'')} aria-label={'Resultado de '+label}>
      {[{label:'Ingresos',Icon:ArrowDownLeft,value:stats.income,key:'income'},{label:'Gastos',Icon:ArrowUpRight,value:stats.expenses,key:'expense'},{label:'Balance',Icon:ChartNoAxesCombined,value:stats.balance,key:'net'}].map(({label,Icon,value,key})=>
        <button key={key} type="button" className={'hero-stat '+key} onClick={()=>key==='net'?go('analisis',{from:range.from,to:range.to}):go('movimientos',{tipo:key,from:range.from,to:range.to})}>
          <span className="hero-stat-label"><i><Icon size={15}/></i>{label}</span>
          {history==='ready'?<Money key={range.from+value} cents={value} sign={key==='net'}/>:<span>—</span>}
        </button>)}
    </div>
  </section>
}
export default function Overview(){
  const b=useBook()
  useHistory()
  const [offset,setOffset]=useState(0)
  const range=offset===1?allTime(b):period(b,today(),offset)
  const label=offset===1?'Todo el historial':b.settings.period===1?cap(dateLabel(range.from,'month')).replace(' de ',' '):dateLabel(range.from)+' – '+dateLabel(range.to)
  const rows=between(b.movements,range).sort(recentFirst)
  const cats=categoriesOf(b,rows,6)
  const upcoming=upcomingCharges(b,today(),addMonths(today(),2))
  const wallets=active(b)
  const choose=(o:number)=>{
    if(o!==offset&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
      document.querySelector('.coast .cruise')?.animate([{translate:'0px'},{translate:(o<offset?-9:9)+'px'},{translate:'0px'}],{duration:760,easing:'cubic-bezier(.33,.04,.2,1)'})
    setOffset(o)
  }
  return <div className="stack overview">
    <HeaderContext><Dropdown label="Elegir período" className="period-menu" align="start" items={[
      ...[0,-1,-2,-3,-4,-5].map(i=>({label:b.settings.period===1?cap(dateLabel(period(b,today(),i).from,'month')):dateLabel(period(b,today(),i).from)+' – '+dateLabel(period(b,today(),i).to),onSelect:()=>choose(i),selected:offset===i})),
      {label:'Todo el historial',onSelect:()=>choose(1),selected:offset===1,divider:true},{label:'Configurar período',onSelect:()=>go('ajustes',{tab:'preferencias'})}
    ]}><CalendarDays size={16}/><span>{label}</span><ChevronDown size={14}/></Dropdown></HeaderContext>
    <BalanceHero range={range} label={label}/>
    <WrappedBanner/>
    <div className="overview-grid">
      <Panel className="recent-panel" title="Últimos movimientos" action={<LinkButton onClick={()=>go('movimientos',{from:range.from,to:range.to})}>Ver todos</LinkButton>}>
        {rows.length?<RecentList key={label} rows={rows.slice(0,5)}/>:<Empty title="Sin movimientos en este período"/>}
      </Panel>
      <Trend range={range} offset={offset}/>
      <Panel title="Gastos por categoría" className="categories-panel" action={<LinkButton onClick={()=>go('analisis',{from:range.from,to:range.to})}>Ver más</LinkButton>}>
        <HistoryGate><Donut key={label} groups={cats} title="Gasto total" select={g=>openDialog(g.name,<div className="flow"><Metric label={label+' · '+g.count+' gastos'} value={<Money cents={g.amount}/>}/><RecentList rows={g.rows}/></div>,{width:'wide'})}/></HistoryGate>
      </Panel>
      <Panel title="Próximos cobros" className="next-panel" action={<LinkButton onClick={()=>go('calendario')}>Calendario</LinkButton>}>
        <div className="list">{upcoming.items.slice(0,5).map(({sub,date,amount,days})=><Row key={sub.id+date} icon={<ServiceMark name={sub.name}/>} title={sub.name} description={dateLabel(date,'short')+' · '+daysLabel(days)} tail={<Money cents={amount}/>} onClick={()=>viewSubscription(sub)}/>)}</div>
        {!upcoming.items.length?<Empty title="No hay cobros próximos" icon={CalendarDays}/>:<div className="panel-footer"><small>Pendiente este mes</small><strong><Money cents={upcoming.monthPending}/></strong></div>}
      </Panel>
    </div>
    <Panel title="Mis carteras" action={<LinkButton onClick={()=>go('carteras')}>Ver todas</LinkButton>}>
      <div className="summary-wallets">{wallets.map(w=><button type="button" key={w.id} data-wallet={w.id} onClick={()=>viewWallet(w)}><Mark icon={w.icon} color={w.color} size={36}/><span>{w.name}</span><strong><Money cents={w.balance}/></strong></button>)}</div>
    </Panel>
  </div>
}
