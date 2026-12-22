import {useMemo,useRef,useState,type CSSProperties} from 'react'
import {CalendarRange,ChevronRight,ChartNoAxesCombined,TrendingUp,TrendingDown,Info,SlidersHorizontal} from 'lucide-react'
import {useApp,useBook,useHistory,commit,fail,openDialog,go,message} from '../store'
import {cap,dateLabel,money,readable} from '../ui/format'
import {Badge,Button,Empty,HistoryGate,IconButton,KV,LinkButton,Metric,Money,Note,Panel,Row,SmallSelect} from '../ui/kit'
import {Sections,Paginator} from '../ui/sections'
import {Dots,LineChart} from '../ui/charts'
import {projection,setHorizon,type Scenario,type ProjectionResult,type ProjectionPoint} from '../domain/planning'
import {sum} from '../domain/common'
import {Scenarios} from '../features/Scenarios'
import {MonthClose} from '../features/MonthClose'
import './forecast.css'

const horizonLabel=(n:number)=>n===1?'1 mes':n+' meses'
function Results({result:r,sandbox}:{result:ProjectionResult;sandbox:boolean}){
  const [offset,setOffset]=useState(0)
  const page=Math.min(offset,Math.ceil(r.months/8)-1)
  return <>
    <div className="list">
      {r.points.slice(page*8,page*8+8).map(p=>
        <Row key={p.date} title={dateLabel(p.date,'long')} description={'Cuotas '+money(p.subscriptions)+(sandbox?' · Efecto '+money(p.scenarioEffect,true):'')} tail={<Money cents={p.balance} className={p.balance<r.lowThreshold?'down':''}/>} arrow onClick={()=>pointDetail(p,sandbox)}/>
      )}
    </div>
    <Paginator total={r.months} size={8} page={page} onChange={setOffset}/>
  </>
}
function pointDetail(p:ProjectionPoint,sandbox:boolean){
  openDialog(dateLabel(p.date,'full'),<div className="stack">
    <Metric label="Saldo proyectado" value={<Money cents={p.balance}/>}/>
    <div className="tight">
      <KV label="Ingresos habituales">{money(p.income)}</KV>
      <KV label="Gasto variable">{money(-p.variable)}</KV>
      <KV label="Cuotas propias">{money(-p.subscriptions)}</KV>
      {sandbox&&<>
        <KV label="Efecto de los supuestos este mes">{money(p.scenarioEffect,true)}</KV>
        <KV label="Saldo original">{money(p.baseBalance)}</KV>
        <KV label="Diferencia acumulada"><Money cents={p.balance-p.baseBalance} sign paint/></KV>
      </>}
    </div>
    {p.prudent!==undefined&&p.optimistic!==undefined&&<div className="grid-2 keep inset">
      <Metric label="Prudente" value={<Money cents={p.prudent}/>}/><Metric label="Optimista" value={<Money cents={p.optimistic}/>}/>
    </div>}
    {sandbox&&<small>El efecto mensual ya incluye el ahorro que se simula al cancelar una suscripción.</small>}
  </div>)
}
function ProjectionChart({r,sandbox,select,save}:{r:ProjectionResult;sandbox:boolean;select:(n:number)=>void;save:(n:number)=>void}){
  const label=(d:string)=>cap(dateLabel(d,'mini'))+' '+d.slice(2,4)
  const points=[{date:r.from,label:'Hoy',value:r.startBalance,alt:sandbox?r.startBalance:undefined,low:r.hasRange?r.startBalance:undefined,high:r.hasRange?r.startBalance:undefined},...r.points.map(p=>({date:p.date,label:label(p.date),value:p.balance,alt:sandbox?p.baseBalance:undefined,low:p.prudent,high:p.optimistic}))]
  return <Panel className="projection-chart">
    <div className="spread wrap">
      <Metric label={'Saldo previsto el '+dateLabel(r.to,'full')} value={<Money cents={r.finalBalance}/>} detail={<span className="inline"><Money cents={r.variation} sign paint/> desde hoy</span>}/>
      <SmallSelect label="Plazo de la previsión" value={r.months} icon={CalendarRange} onChange={e=>save(Number(e.target.value))}>
        {Array.from({length:60},(_,i)=><option value={i+1} key={i}>{horizonLabel(i+1)}</option>)}
      </SmallSelect>
    </div>
    <div className="curve-key"><span>Previsión</span>{r.hasRange&&<span className="band">Intervalo</span>}{sandbox&&<span className="original">Original</span>}</div>
    <LineChart data={points} label="Previsión" height={252} showRange={r.hasRange} description="Proyección de saldo por meses" soft={.16} labels={6} fullNumbers
      onPick={p=>{const step=r.points.find(d=>d.date===p.date);if(step)pointDetail(step,sandbox);else go('carteras')}}/>
    <div className="horizon" style={{'--progress':(r.months-1)/59*100+'%'} as CSSProperties}>
      <input type="range" min="1" max="60" step="1" value={r.months} aria-label="Meses de previsión" aria-valuetext={horizonLabel(r.months)}
        onChange={e=>select(e.currentTarget.valueAsNumber)}
        onPointerUp={e=>save(e.currentTarget.valueAsNumber)} onPointerCancel={e=>save(e.currentTarget.valueAsNumber)}
        onKeyUp={e=>{if(/^(Arrow|Page|Home|End)/.test(e.key))save(e.currentTarget.valueAsNumber)}} onBlur={e=>save(e.currentTarget.valueAsNumber)}/>
      <div className="spread">{[1,12,24,36,48,60].map(n=><button type="button" aria-label={horizonLabel(n)} aria-pressed={n===r.months} key={n} onClick={()=>save(n)}>{n}<span>{n===1?' mes':' meses'}</span></button>)}</div>
    </div>
    <div className="panel-footer">
      <small>Elige un punto para ver el detalle.</small>
      <LinkButton onClick={()=>openDialog('Previsión mes a mes',<Results result={r} sandbox={sandbox}/>,{width:'wide'})}>Mes a mes</LinkButton>
    </div>
  </Panel>
}
function ProjectionDetails({r}:{r:ProjectionResult}){
  return <>
    {!!r.lowMoments.length&&<Note tone="warn" action={<LinkButton onClick={()=>openDialog('Saldos bajos',<div className="list">{r.lowMoments.map(p=><Row key={p.date} title={dateLabel(p.date,'long')} description={p.level==='deficit'?'Saldo agotado':'Saldo bajo'} tail={<Money cents={p.balance} className="down"/>}/>)}</div>)}>Ver fechas</LinkButton>}>
      Tu saldo podría bajar de {money(r.lowThreshold)} en {horizonLabel(r.lowMoments.length)}. Primera fecha estimada, {dateLabel(r.lowMoments[0].date,'long')}.
    </Note>}
    <div className="grid-2 forecast-extra">
      <Panel title="Extremos de la previsión">
        <div className="grid-2 keep">
          <Metric label="Saldo mínimo" value={<Money cents={r.min.balance}/>} detail={dateLabel(r.min.date,'long')}/>
          <Metric label="Saldo máximo" value={<Money cents={r.max.balance}/>} detail={dateLabel(r.max.date,'long')}/>
        </div>
        <div className="panel-footer"><small>Sobre los {r.months===1?'saldos del próximo mes':'saldos futuros en cada fecha'}. El aviso de saldo bajo se activa al quedar menos de medio mes de gastos previstos.</small></div>
      </Panel>
      <Panel title={'Escenarios a '+horizonLabel(r.months)}>
        {r.hasRange?<><div className="grid-2 keep"><Metric label="Prudente" value={<Money cents={r.prudentFinal!}/>}/><Metric label="Optimista" value={<Money cents={r.optimisticFinal!}/>}/></div>
          <div className="panel-footer"><small>El intervalo usa la variación del balance de los últimos tres a seis períodos cerrados. Es una estimación, no una garantía.</small></div></>:<Note>Necesitamos tres períodos completos para calcular el intervalo. La previsión central sigue disponible.</Note>}
      </Panel>
    </div>
  </>
}
function Future(){
  const b=useBook()
  const day=useApp().day
  const [draft,setDraft]=useState<number>()
  const pending=useRef<{months:number}|null>(null)
  const months=draft??b.settings.horizon
  const [items,onChange]=useState<Scenario[]>([])
  const value=useMemo(()=>{
    try{return {data:projection(b,months,items,day)}}
    catch(e){return {error:message(e)}}
  },[b,months,items,day])
  const r=value.data
  const scenarios=<Scenarios {...{items,onChange,months,result:r}}/>
  if(!r)return <><Panel><Empty icon={ChartNoAxesCombined} title="Todavía no podemos proyectar el saldo" hint={value.error}><Button onClick={()=>go('movimientos')}>Ver movimientos</Button></Empty></Panel>{items.length>0&&scenarios}</>
  const save=(n:number)=>{
    if(pending.current?.months===n)return
    if(pending.current===null&&n===b.settings.horizon){setDraft(undefined);return}
    // La proyección visible se mantiene hasta que se guarda el plazo elegido.
    const request={months:n}
    pending.current=request
    setDraft(n)
    void commit(d=>setHorizon(d,n)).catch(fail).finally(()=>{
      if(pending.current!==request)return
      pending.current=null
      setDraft(current=>current===n?undefined:current)
    })
  }
  return <>
    <div className="forecast-main">
      <ProjectionChart r={r} sandbox={items.length>0} select={setDraft} save={save}/>
      <div className="stack">
        {scenarios}
        <Panel title="Base de cálculo" className="forecast-basics">
          <div className="tight">
            <KV label="Saldo de hoy">{money(r.startBalance)}</KV>
            <KV label="Ingresos al mes">{money(r.monthlyIncome)}</KV>
            <KV label="Gasto variable al mes">{money(r.monthlyVariable)}</KV>
            <KV label={'Cuotas en '+horizonLabel(r.months)}>{money(sum(r.points,p=>p.subscriptions))}</KV>
          </div>
          <div className="panel-footer"><small>Promedios de hasta tres meses recientes. Tus cuotas se imputan en sus fechas de cobro y solo por tu parte.</small></div>
        </Panel>
      </div>
    </div>
    <ProjectionDetails r={r}/>
  </>
}
export default function Forecast(){
  const tab=useApp().query.get('tab')==='cierre'?'cierre':'futuro'
  useHistory()
  return <div className="stack forecast">
    <Sections label="Previsiones" selected={tab} items={[{key:'futuro',label:'A futuro'},{key:'cierre',label:'Cierre de mes'}]}/>
    <HistoryGate>{tab==='cierre'?<MonthClose/>:<Future/>}</HistoryGate>
  </div>
}
