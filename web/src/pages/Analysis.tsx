import {useState} from 'react'
import {ArrowDownLeft,ArrowUpRight,CalendarRange,ChevronRight,Coffee,Settings2,Sparkles,Wallet} from 'lucide-react'
import {allTime,balances,between,categoriesOf,monthlySeries,series,smallPayments,type Range} from '../domain/insights'
import {moneyFlow} from '../domain/flow'
import {daysBetween,monthEnd,monthStart,recentFirst,today,validDay} from '../domain/common'
import {period} from '../domain/planning'
import type {Movement} from '../domain/model'
import {go,openDialog,useApp,useBook,useHistory} from '../store'
import {cap,dateLabel,money,percent,readable} from '../ui/format'
import {Badge,Button,Empty,HistoryGate,IconButton,Input,KV,LinkButton,Metric,Money,Panel,Row,Segmented,SmallSelect} from '../ui/kit'
import {Donut,Dots,LineChart,MonthBars} from '../ui/charts'
import {Paginator} from '../ui/sections'
import {CompactMovement} from '../features/ActivityRows'
import {MoneyFlow} from '../features/MoneyFlow'
import {Habits} from '../features/Habits'
import {ServiceMark} from '../ui/icons'
import './analysis.css'

function BreakdownRows({rows,amount}:{rows:Movement[];amount:number}){
  const [page,setPage]=useState(0)
  return <div className="flow"><Metric label={readable(rows.length,'operación','operaciones')} value={<Money cents={amount}/>}/>
    <div className="list">{[...rows].sort(recentFirst).slice(page*10,page*10+10).map(m=><CompactMovement key={m.id} movement={m}/>)}</div>
    <Paginator total={rows.length} size={10} page={page} onChange={setPage}/>
  </div>
}
function showGroup({name,amount,rows}:{name:string;amount:number;rows:Movement[]}){
  openDialog(name,<BreakdownRows amount={amount} rows={rows}/>,{width:'wide'})
}
function balanceLabel(range:Range){
  return range.from===monthStart(range.from)&&range.to===monthEnd(range.from)?cap(dateLabel(range.from,'month')):dateLabel(range.from,range.from.slice(0,4)===range.to.slice(0,4)?'short':'long')+' – '+dateLabel(range.to,'long')
}
function Totals({rows,range}:{rows:Movement[];range:Range}){
  const b=useBook()
  const t=balances(b,rows)
  return <Panel className="analysis-total">
    <div className="analysis-numbers">
      <button onClick={()=>go('movimientos',{...range,tipo:'income'})}><Metric label={<span className="inline"><ArrowDownLeft size={17} className="up"/>Ingresos</span>} value={<Money cents={t.income}/>}/></button>
      <button onClick={()=>go('movimientos',{...range,tipo:'expense'})}><Metric label={<span className="inline"><ArrowUpRight size={17} className="down"/>Gastos</span>} value={<Money cents={t.expenses}/>}/></button>
      <Metric label="Balance neto" value={<Money cents={t.balance} sign paint/>}/>
      <div className="spent-share">
        <div className="spread"><small>Ingresos consumidos</small><strong className={t.ratio>1?'down':''}>{t.income?percent(t.ratio):'Sin ingresos'}</strong></div>
        {t.income>0&&<div className="track"><i style={{width:Math.min(t.ratio,1)*100+'%',background:t.ratio>1?'var(--red)':'var(--chart)'}}/></div>}
      </div>
    </div>
  </Panel>
}

function ByMonth(){
  const b=useBook()
  const [from,setFrom]=useState(monthStart(today()))
  const list=monthlySeries(b)
  const m=list.find(x=>x.from===from)??list.at(-1)!
  return <Panel title="Comparación mensual" subtitle="Meses naturales" action={<Dots items={[[ 'Ingresos','var(--chart)'],['Gastos','#ee996a']]}/>} className="monthly-panel">
    <MonthBars data={list} selected={m.from} onPick={setFrom}/>
    <div className="panel-footer wrap" aria-live="polite">
      <LinkButton onClick={()=>go('movimientos',{from:m.from,to:m.to})}>{cap(dateLabel(m.from,'month'))}</LinkButton>
      <span className="inline month-values"><span><i/> <Money cents={m.income}/></span><span><i/> <Money cents={m.expenses}/></span></span>
    </div>
  </Panel>
}
function MovementTrend({range}:{range:Range}){
  const b=useBook()
  const [mode,setMode]=useState<'net'|'income'|'expense'>('net')
  const long=daysBetween(range.from,range.to)>=180
  const samples=series(b,range,mode)
  const data=long?samples.map(m=>({...m,label:cap(dateLabel(m.date,'mini'))+' '+m.date.slice(2,4)})):samples
  const label={net:'Balance',income:'Ingresos',expense:'Gastos'}[mode]
  return <Panel title="Evolución acumulada" className="analysis-trend" action={<SmallSelect label="Serie acumulada" value={mode} onChange={e=>setMode(e.target.value as typeof mode)}><option value="net">Balance</option><option value="income">Ingresos</option><option value="expense">Gastos</option></SmallSelect>}>
    <LineChart key={mode+range.from} data={data} height={224} color={mode==='expense'?'#e77e46':'var(--chart)'} labels={5} fullNumbers description={label+' acumulados del período'} label={label} soft={.21}/>
    <div className="panel-footer"><small>Con reembolsos aplicados y sin traspasos internos.</small></div>
  </Panel>
}
function BalanceView({range,rows}:{range:Range;rows:Movement[]}){
  const b=useBook()
  const current=period(b)
  const t=balances(b,between(b.movements,current))
  const cats=categoriesOf(b,rows)
  return <div className="analysis-grid">
    <MovementTrend range={range}/>
    <Panel title="Gastos por categoría" className="analysis-cats" action={<Badge>{readable(cats.reduce((n,g)=>n+g.count,0),'compra')}</Badge>}>
      <Donut groups={cats} title="Gasto neto" select={showGroup}/>
      {cats.length>0&&<div className="panel-footer"><small>Elige una categoría para ver sus compras.</small></div>}
    </Panel>
    <ByMonth/>
    <Panel title="Período en curso" subtitle={balanceLabel(current)} action={<IconButton label="Configurar período" icon={Settings2} onClick={()=>go('ajustes',{tab:'preferencias'})}/>}>
      <div className="flow">
        <Metric label={t.balance>=0?'Ahorro hasta hoy':'Déficit hasta hoy'} value={<Money cents={t.balance} paint/>}/>
        <KV label="Ingresos">{money(t.income)}</KV><KV label="Gastos netos">{money(t.expenses)}</KV>
        <KV label="Gasto medio diario">{money(Math.round(t.expenses/Math.max(1,daysBetween(current.from,today())+1)))}</KV>
      </div>
      <div className="panel-footer"><LinkButton onClick={()=>go('movimientos',{...current})}>Ver movimientos del período</LinkButton></div>
    </Panel>
  </div>
}
function SmallPurchases({rows}:{rows:Movement[]}){
  const b=useBook()
  const t=smallPayments(b,rows)
  const [sort,set]=useState('often')
  const shops=t.merchants.sort((a,b)=>sort==='often'?b.count-a.count||b.amount-a.amount:sort==='rare'?a.count-b.count||a.amount-b.amount:b.amount-a.amount)
  const [page,setPage]=useState(0)
  const current=Math.min(page,Math.max(0,Math.ceil(shops.length/10)-1))
  const max=Math.max(1,...shops.map(m=>m.amount))
  return <div className="stack">
    <Panel title={'Compras de menos de '+money(b.settings.small)} subtitle="Gastos netos positivos, sin suscripciones." action={<IconButton label="Cambiar umbral" icon={Settings2} onClick={()=>go('ajustes',{tab:'preferencias'})}/>}>
      <div className="grid-3 keep">
        <Metric label="Compras" value={t.count}/>
        <Metric label="Importe neto" value={<Money cents={t.amount}/>}/>
        <Metric label="Del gasto total" value={percent(t.share)}/>
      </div>
    </Panel>
    <Panel title="Por comercio" className="small-shops" action={<SmallSelect label="Orden de comercios" value={sort} onChange={e=>{set(e.target.value);setPage(0)}}>
      <option value="often">Más frecuentes</option><option value="rare">Menos frecuentes</option><option value="sum">Mayor importe</option>
    </SmallSelect>}>
      {shops.length?<div className="list">{shops.slice(current*10,current*10+10).map(m=>
        <Row key={m.key} icon={<ServiceMark name={m.name} color={b.categories.find(c=>c.id===m.rows[0].categoryId)?.color} icon={b.categories.find(c=>c.id===m.rows[0].categoryId)?.icon??'ShoppingBag'}/>} title={m.name} description={readable(m.count,'compra')} arrow onClick={()=>showGroup(m)} tail={<><Money cents={m.amount}/><span className="track"><i style={{width:100*m.amount/max+'%'}}/></span></>}/>
      )}</div>:<Empty icon={Coffee} title="Sin compras pequeñas" hint="Cambia de período o ajusta el umbral en las preferencias."/>}
      <Paginator total={shops.length} size={10} page={current} onChange={setPage}/>
    </Panel>
  </div>
}
type AnalysisTab='balance'|'recorrido'|'pequenas'|'habitos'
function AnalysisReady(){
  const b=useBook()
  const {query}=useApp()
  const provided={from:query.get('from')??'',to:query.get('to')??''}
  const current=period(b),prev=period(b,today(),-1)
  const same=(r:Range)=>r.from===provided.from&&r.to===provided.to
  const valid=validDay(provided.from)&&validDay(provided.to)&&provided.to>=provided.from
  const [view,setView]=useState(!valid||same(current)?'current':same(prev)?'prev':same(allTime(b))?'all':'range')
  const [custom,setCustom]=useState<Range>(valid?provided:current)
  const range=view==='current'?current:view==='prev'?prev:view==='all'?allTime(b):custom
  const [tab,setTab]=useState<AnalysisTab>(query.get('tab')==='recorrido'?'recorrido':query.get('tab')==='pequenas'?'pequenas':query.get('tab')==='habitos'?'habitos':'balance')
  const rows=between(b.movements,range)
  const invalid=!validDay(range.from)||!validDay(range.to)||range.from>range.to
  const label=invalid?'':balanceLabel(range)
  return <>
    <div className="spread wrap analysis-actions">
      <Segmented label="Vistas de análisis" value={tab} onChange={setTab} options={[{key:'balance',name:'Balance'},{key:'recorrido',name:'Recorrido'},{key:'pequenas',name:'Compras pequeñas'},{key:'habitos',name:'Hábitos'}]}/>
      <div className="inline wrap"><small>{view!=='range'&&label}</small>
        <SmallSelect label="Período de análisis" icon={CalendarRange} value={view} onChange={e=>setView(e.target.value)}>
          <option value="current">Período actual</option><option value="prev">Período anterior</option><option value="all">Todo el historial</option><option value="range">Personalizado</option>
        </SmallSelect>
      </div>
    </div>
    {view==='range'&&<div className="grid-2 keep"><Input type="date" label="Desde" value={custom.from} max={custom.to} onChange={e=>setCustom({...custom,from:e.target.value})}/><Input type="date" label="Hasta" value={custom.to} min={custom.from} onChange={e=>setCustom({...custom,to:e.target.value})}/></div>}
    {tab==='habitos'?<Habits/>:invalid?<Panel><Empty icon={CalendarRange} title="Revisa el intervalo" hint="Completa ambas fechas y comprueba que la final sea igual o posterior a la inicial."/></Panel>:<>
      {tab!=='pequenas'&&<Totals rows={rows} range={range}/>}
      {tab==='recorrido'?<MoneyFlow key={label} flow={moneyFlow(b,rows)} period={label} select={showGroup}/>:tab==='pequenas'?<SmallPurchases key={label} rows={rows}/>:<BalanceView range={range} rows={rows}/>}
    </>}
  </>
}
export default function Analysis(){
  useHistory()
  return <div className="stack analysis"><HistoryGate><AnalysisReady/></HistoryGate></div>
}
