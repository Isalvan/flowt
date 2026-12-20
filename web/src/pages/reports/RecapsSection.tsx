import {useEffect,useMemo,useRef,useState} from 'react'
import {ArrowRight,CalendarDays,Check,FileChartColumn,Settings2,Sparkles} from 'lucide-react'
import type {Summary} from '../../domain/insights'
import {change,go,useApp,useBook} from '../../store'
import {readable} from '../../ui/format'
import {Badge,Button,Empty,LinkButton,Metric,Money,Note,Panel} from '../../ui/kit'
import {Mark} from '../../ui/icons'
import {RecapDetail} from './RecapDetail'
import {isNaturalMonth,isPartialAnnual,periodSettingLabel,profileMeta,recapKindLabel,recapRangeLabel,recapTitle} from './formatters'

interface RecapsSectionProps {
  list:Summary[]
  readIds:Set<string>
}

function markAsRead(id:string){
  change(draft=>{
    const current=draft.settings.readReports??[]
    if(!current.includes(id)){
      draft.settings.readReports=[...current,id]
    }
  })
}

function AnnualCard({summary:s,unread,onOpen}:{summary:Summary;unread:boolean;onOpen:()=>void}){
  const profile=profileMeta(s.profile)
  const topCat=s.cats.find(c=>c.key!=='others')??s.cats[0]
  const topShop=s.shops[0]
  return <button type="button" className={'panel recap-annual'+(unread?' is-unread':'')} onClick={onOpen}>
    <div className="spread wrap recap-card-head">
      <div className="inline wrap">
        <Badge tone="info"><Sparkles size={13}/>{recapKindLabel(s)}</Badge>
        {unread?<Badge className="badge-new">Nuevo</Badge>:<span className="recap-read-tag"><Check size={14}/>Consultado</span>}
        {isPartialAnnual(s)&&<Badge tone="warn">Hasta hoy</Badge>}
      </div>
      <span className="text-link">Consultar resumen <ArrowRight size={15}/></span>
    </div>
    <div className="recap-annual-body">
      <div className="tight">
        <h2>{recapTitle(s)}</h2>
        <small className="muted">{recapRangeLabel(s)}</small>
        <div className="inline wrap recap-annual-tags">
          <span className="recap-profile-pill"><profile.icon size={14}/>{s.profile}</span>
          {topCat&&<small className="muted">Principal: <strong>{topCat.name}</strong></small>}
          {topShop&&<small className="muted">Frecuente: <strong>{topShop.name}</strong></small>}
        </div>
      </div>
      <div className="grid-3 keep recap-annual-metrics">
        <Metric label="Gastos" value={<Money cents={s.totals.expenses}/>} detail={readable(s.totals.count,'compra')}/>
        <Metric label={s.totals.balance>=0?'Ahorro':'Déficit'} value={<Money cents={s.totals.balance} sign className={s.totals.balance<0?'down':'accent'}/>}/>
        <Metric label="Racha sin compras" value={s.streak>0?readable(s.streak,'día'):'0 días'}/>
      </div>
    </div>
  </button>
}

function MonthlyCard({summary:s,unread,onOpen}:{summary:Summary;unread:boolean;onOpen:()=>void}){
  const profile=profileMeta(s.profile)
  const topCat=s.cats.find(c=>c.key!=='others')??s.cats[0]
  const natural=isNaturalMonth(s.range.from,s.range.to)
  return <button type="button" className={'panel recap-card'+(unread?' is-unread':'')} onClick={onOpen}>
    <div className="spread recap-card-head">
      <div className="tight">
        <h3>{recapTitle(s)}</h3>
        {!natural&&<small className="muted">{recapRangeLabel(s)}</small>}
      </div>
      {unread
        ? <Badge className="badge-new">Nuevo</Badge>
        : <span className="recap-read-tag"><Check size={13}/>Consultado</span>}
    </div>

    <div className="grid-2 keep recap-card-numbers">
      <div className="tight">
        <small className="muted">Gastos netos</small>
        <strong className="recap-card-money"><Money cents={s.totals.expenses}/></strong>
      </div>
      <div className="tight text-right">
        <small className="muted">{s.totals.balance>=0?'Ahorro':'Déficit'}</small>
        <strong className="recap-card-money"><Money cents={s.totals.balance} sign className={s.totals.balance<0?'down':'accent'}/></strong>
      </div>
    </div>

    <div className="spread wrap recap-card-foot">
      <span className="recap-profile-pill"><profile.icon size={13}/>{s.profile}</span>
      <small className="muted">{readable(s.totals.count,'compra')}{topCat?' · '+topCat.name:''}</small>
    </div>
  </button>
}

export function RecapsSection({list,readIds}:RecapsSectionProps){
  const b=useBook()
  const {query}=useApp()
  const requested=query.get('resumen')??''
  const [selectedId,setSelectedId]=useState<string|undefined>(()=>list.some(s=>s.id===requested)?requested:undefined)
  const handledRequested=useRef('')

  const selected=useMemo(()=>list.find(s=>s.id===selectedId),[list,selectedId])
  const annual=useMemo(()=>list.find(s=>s.annual),[list])
  const monthly=useMemo(()=>list.filter(s=>!s.annual),[list])
  const unreadCount=useMemo(()=>list.filter(s=>!readIds.has(s.id)).length,[list,readIds])

  useEffect(()=>{
    if(!requested||handledRequested.current===requested)return
    if(list.some(s=>s.id===requested)){
      handledRequested.current=requested
      setSelectedId(requested)
      if(!readIds.has(requested))markAsRead(requested)
    }
  },[requested,list,readIds])

  const openRecap=(item:Summary)=>{
    setSelectedId(item.id)
    if(!readIds.has(item.id))markAsRead(item.id)
    window.scrollTo({top:0,behavior:'smooth'})
  }

  if(selected){
    return <RecapDetail
      key={selected.id}
      summary={selected}
      all={list}
      readIds={readIds}
      onSelect={openRecap}
      onBack={()=>setSelectedId(undefined)}
    />
  }

  if(!list.length){
    return <Panel>
      <Empty
        icon={FileChartColumn}
        title="Todavía no hay resúmenes disponibles"
        hint="Generamos automáticamente los resúmenes de tus últimos 11 períodos cerrados con al menos 5 gastos computables, y el resumen anual en diciembre y enero."
      >
        <div className="inline wrap">
          <Button variant="primary" onClick={()=>go('movimientos')}>Ver movimientos</Button>
          <Button icon={Settings2} onClick={()=>go('ajustes',{tab:'preferencias'})}>Configurar período</Button>
        </div>
      </Empty>
    </Panel>
  }

  return <div className="stack recaps-catalog">
    <div className="spread wrap recaps-bar">
      <div className="inline wrap">
        <Mark icon={CalendarDays} size={34} color="var(--accent)"/>
        <div className="tight">
          <strong>{readable(list.length,'resumen disponible','resúmenes disponibles')}</strong>
          <small className="muted">{periodSettingLabel(b.settings.period)}</small>
        </div>
        {unreadCount>0
          ? <Badge className="badge-new">{readable(unreadCount,'nuevo')}</Badge>
          : <Badge>Todos consultados</Badge>}
      </div>
      <LinkButton onClick={()=>go('ajustes',{tab:'preferencias'})}>Configurar inicio de período</LinkButton>
    </div>

    {annual&&<AnnualCard summary={annual} unread={!readIds.has(annual.id)} onOpen={()=>openRecap(annual)}/>}

    {monthly.length>0?(
      <section className="stack" aria-label="Resúmenes mensuales cerrados">
        <div className="spread wrap">
          <h2>Últimos períodos cerrados</h2>
          <small className="muted">Hasta 11 períodos con al menos 5 gastos computables</small>
        </div>
        <div className="recap-grid-cards">
          {monthly.map(item=><MonthlyCard key={item.id} summary={item} unread={!readIds.has(item.id)} onOpen={()=>openRecap(item)}/>)}
        </div>
      </section>
    ):(
      <Note tone="neutral">Cuando cierres períodos mensuales con al menos 5 gastos computables aparecerán aquí.</Note>
    )}

    {!annual&&<Note tone="neutral">El resumen anual aparece automáticamente en diciembre (parcial hasta la fecha) y en enero (año completo anterior) si reúne al menos 5 gastos computables.</Note>}
  </div>
}
