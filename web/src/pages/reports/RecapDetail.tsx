import {useMemo,useState,type ReactNode} from 'react'
import {ArrowDownLeft,ArrowLeft,ArrowUpRight,CalendarDays,ChevronLeft,ChevronRight,Coffee,Copy,Eye,Repeat2,Share2,ShoppingBag,Sparkles,Star,TrendingDown,TrendingUp,type LucideIcon} from 'lucide-react'
import type {Highlight,Summary} from '../../domain/insights'
import type {Movement} from '../../domain/model'
import {daysBetween,recentFirst} from '../../domain/common'
import {fail,getState,go,notify,openDialog,useApp,useBook} from '../../store'
import {cap,copyText,dateLabel,percent,readable} from '../../ui/format'
import {Badge,Button,Empty,IconButton,KV,LinkButton,Metric,Money,Note,Panel,Row,ShareButtons,SmallSelect} from '../../ui/kit'
import {Donut} from '../../ui/charts'
import {Mark,ServiceMark} from '../../ui/icons'
import {Paginator,PrivateNotice} from '../../ui/sections'
import {CompactMovement} from '../../features/ActivityRows'
import {isPartialAnnual,profileMeta,recapKindLabel,recapRangeLabel,recapText,recapTitle} from './formatters'

function MovementBreakdown({rows,amount,subtitle}:{rows:Movement[];amount:number;subtitle?:string}){
  const [page,setPage]=useState(0)
  const ordered=useMemo(()=>[...rows].sort(recentFirst),[rows])
  const current=Math.min(page,Math.max(0,Math.ceil(ordered.length/10)-1))
  return <div className="flow">
    <Metric label={subtitle??readable(ordered.length,'operación','operaciones')} value={<Money cents={amount}/>}/>
    {ordered.length?<div className="list">{ordered.slice(current*10,current*10+10).map(m=><CompactMovement key={m.id} movement={m}/>)}</div>:<Empty title="Sin movimientos"/>}
    <Paginator total={ordered.length} size={10} page={current} onChange={setPage}/>
  </div>
}

function openBreakdown(title:string,amount:number,rows:Movement[],subtitle?:string){
  openDialog(title,<MovementBreakdown amount={amount} rows={rows} subtitle={subtitle}/>,{width:'wide'})
}

function TextPreview({summary}:{summary:Summary}){
  const {conceal}=useApp()
  const text=useMemo(()=>recapText(summary),[summary])
  if(conceal){
    return <PrivateNotice hint="Los importes están ocultos en pantalla. Muéstralos para revisar el texto del resumen."/>
  }
  return <div className="flow">
    <p className="muted small">Este texto incluye únicamente los datos disponibles del período para compartir o guardar.</p>
    <pre className="report-code">{text}</pre>
    <ShareButtons title={recapTitle(summary)} text={text}/>
  </div>
}

function HighlightCard({item}:{item:Highlight}){
  let icon:LucideIcon=Sparkles
  let label='Hábito destacado'
  let headline=item.name
  let detail:ReactNode=null
  let toneClass=''

  switch(item.kind){
    case 'change':
      icon=item.value>0?TrendingUp:TrendingDown
      label='Cambio en categoría'
      toneClass=item.value>0?'is-warn':'is-accent'
      detail=<><Money cents={Math.abs(item.value)}/> {item.value>0?'más':'menos'} que en el período anterior.</>
      break
    case 'new':
      icon=Sparkles
      label='Comercio nuevo'
      toneClass='is-accent'
      detail=<>{readable(item.count??1,'compra')} por <Money cents={item.value}/>, sin actividad el período anterior.</>
      break
    case 'lost':
      icon=ShoppingBag
      label='Comercio abandonado'
      detail=<>Sin compras este período (antes <Money cents={item.value}/> en {readable(item.count??1,'compra')}).</>
      break
    case 'small':
      icon=Coffee
      label='Compras pequeñas'
      headline=readable(item.count??0,'compra pequeña','compras pequeñas')
      toneClass=item.value>0?'is-warn':'is-accent'
      detail=item.value===0?'Mismo importe que en el período anterior.':<><Money cents={Math.abs(item.value)}/> {item.value>0?'más':'menos'} que en el período anterior.</>
      break
    case 'subscriptions':
      icon=Repeat2
      label='Suscripciones'
      headline=item.value===0?'Cuotas sin cambios':item.value>0?'Subida en suscripciones':'Bajada en suscripciones'
      toneClass=item.value>0?'is-warn':'is-accent'
      detail=item.value===0?'Mismo gasto en cuotas que en el período anterior.':<><Money cents={Math.abs(item.value)}/> {item.value>0?'más':'menos'} que en el período anterior.</>
      break
    case 'repeated':
      icon=Star
      label='Comercio más repetido'
      toneClass='is-accent'
      detail=<>{readable(item.count??1,'visita')} con un gasto acumulado de <Money cents={item.value}/>.</>
      break
  }

  return <article className={'highlight-card '+toneClass}>
    <div className="highlight-top">
      <Mark icon={icon} size={34} color={toneClass==='is-warn'?'var(--orange)':'var(--accent)'}/>
      <span className="eyebrow">{label}</span>
    </div>
    <h3>{headline}</h3>
    <p>{detail}</p>
  </article>
}

interface RecapDetailProps {
  summary:Summary
  all:Summary[]
  readIds:Set<string>
  onSelect:(summary:Summary)=>void
  onBack:()=>void
}

export function RecapDetail({summary:s,all,readIds,onSelect,onBack}:RecapDetailProps){
  const b=useBook()
  const [shopPage,setShopPage]=useState(0)
  const index=all.findIndex(x=>x.id===s.id)
  const newer=index>0?all[index-1]:undefined
  const older=index>=0&&index<all.length-1?all[index+1]:undefined
  const title=recapTitle(s)
  const rangeText=recapRangeLabel(s)
  const profile=profileMeta(s.profile)
  const totalDays=Math.max(1,daysBetween(s.range.from,s.range.to)+1)
  const activeDays=s.spendDays.length
  const noSpendDays=Math.max(0,totalDays-activeDays)
  const hasPrior=s.before.income>0||s.before.expenses>0||s.before.count>0
  const expenseDelta=s.totals.expenses-s.before.expenses
  const incomeDelta=s.totals.income-s.before.income
  const balanceDelta=s.totals.balance-s.before.balance
  const avgPerPurchase=s.totals.count>0?Math.round(s.totals.expenses/s.totals.count):0
  const avgPerActiveDay=activeDays>0?Math.round(s.totals.expenses/activeDays):0
  const maxShopAmount=Math.max(1,...s.shops.map(m=>m.amount))
  const currentShopPage=Math.min(shopPage,Math.max(0,Math.ceil(s.shops.length/6)-1))
  const visibleShops=s.shops.slice(currentShopPage*6,currentShopPage*6+6)
  const topDays=s.spendDays.slice(0,5)
  const sharePayload=useMemo(()=>recapText(s),[s])
  const canWebShare=typeof navigator.share==='function'

  const handleCopy=()=>{
    if(getState().status!=='ready'){
      notify('Desbloquea Flowt para copiar el resumen.',true)
      return
    }
    void copyText(sharePayload).then(()=>notify('Resumen copiado al portapapeles')).catch(fail)
  }

  const handleShare=()=>{
    if(getState().status!=='ready'){
      notify('Desbloquea Flowt para compartir el resumen.',true)
      return
    }
    if(!canWebShare)return
    void navigator.share({title:'Flowt · '+title,text:sharePayload}).catch(e=>{
      if(!(e instanceof DOMException&&e.name==='AbortError'))fail(e)
    })
  }

  return <div className="stack recap-detail">
    <div className="spread wrap recap-nav">
      <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={onBack}>Todos los resúmenes</Button>
      <div className="inline wrap recap-switcher">
        <IconButton label="Período anterior" icon={ChevronLeft} disabled={!older} onClick={()=>{if(older){setShopPage(0);onSelect(older)}}}/>
        <SmallSelect label="Cambiar resumen" icon={CalendarDays} value={s.id} onChange={e=>{
          const target=all.find(x=>x.id===e.target.value)
          if(target){setShopPage(0);onSelect(target)}
        }}>
          {all.map(item=><option key={item.id} value={item.id}>{recapTitle(item)}{!readIds.has(item.id)?' · Nuevo':''}</option>)}
        </SmallSelect>
        <IconButton label="Período más reciente" icon={ChevronRight} disabled={!newer} onClick={()=>{if(newer){setShopPage(0);onSelect(newer)}}}/>
      </div>
    </div>

    <Panel className="recap-hero">
      <div className="spread wrap recap-hero-head">
        <div className="tight">
          <div className="inline wrap">
            <Badge tone={s.annual?'info':''}>{recapKindLabel(s)}</Badge>
            <small className="muted">{rangeText}</small>
            {isPartialAnnual(s)&&<Badge tone="warn">Hasta hoy</Badge>}
          </div>
          <h2>{title}</h2>
        </div>
        <div className="inline wrap recap-hero-actions">
          <Button size="sm" variant="secondary" icon={Copy} onClick={handleCopy}>Copiar texto</Button>
          {canWebShare&&<Button size="sm" variant="primary" icon={Share2} onClick={handleShare}>Compartir</Button>}
          <Button size="sm" variant="ghost" icon={Eye} onClick={()=>openDialog('Texto para compartir',<TextPreview summary={s}/>,{width:'narrow'})}>Ver texto</Button>
        </div>
      </div>

      <div className="recap-profile-banner">
        <Mark icon={profile.icon} size={40} color="var(--accent)"/>
        <div className="flex-1">
          <span className="eyebrow">Perfil de consumo</span>
          <strong>{s.profile}</strong>
          <small>{profile.description}</small>
        </div>
        <LinkButton onClick={()=>go('movimientos',{from:s.range.from,to:s.range.to})}>Ver movimientos</LinkButton>
      </div>

      <div className="grid-4 recap-kpis">
        <Metric
          label={<span className="inline"><ArrowDownLeft size={15} className="accent"/>Ingresos</span>}
          value={<Money cents={s.totals.income}/>}
          detail={hasPrior?<><Money cents={incomeDelta} sign/> vs anterior</>:'Sin referencia anterior'}
        />
        <Metric
          label={<span className="inline"><ArrowUpRight size={15} className="down"/>Gastos netos</span>}
          value={<Money cents={s.totals.expenses}/>}
          detail={<>{readable(s.totals.count,'compra')}{hasPrior?<> · <Money cents={expenseDelta} sign/></>:null}</>}
        />
        <Metric
          label={s.totals.balance>=0?'Ahorro':'Déficit'}
          value={<Money cents={s.totals.balance} sign className={s.totals.balance<0?'down':'accent'}/>}
          detail={s.totals.income>0
            ? (s.totals.balance>=0?percent(Math.max(0,1-s.totals.ratio))+' de ingresos':'Supera ingresos en '+percent(Math.max(0,s.totals.ratio-1)))
            : 'Sin ingresos registrados'}
        />
        <Metric
          label="Mejor racha sin compras"
          value={s.streak>0?readable(s.streak,'día'):'0 días'}
          detail={readable(noSpendDays,'día')+' sin gasto de '+totalDays}
        />
      </div>

      {s.totals.income>0&&<div className="recap-ratio">
        <div className="spread">
          <small>Proporción de ingresos consumida</small>
          <strong className={s.totals.ratio>1?'down':''}>{percent(s.totals.ratio)}</strong>
        </div>
        <div className="report-track">
          <i style={{width:Math.min(1,s.totals.ratio)*100+'%',background:s.totals.ratio>1?'var(--red)':'var(--chart)'}}/>
        </div>
      </div>}
    </Panel>

    <Panel title="Hábitos destacados" subtitle="Aspectos más relevantes del período respecto al anterior">
      {s.highlights.length?<div className="grid-3 recap-highlights">
        {s.highlights.map(h=><HighlightCard key={h.kind+h.name} item={h}/>)}
      </div>:<Note tone="neutral">No se han detectado cambios destacados frente al período anterior.</Note>}
    </Panel>

    <div className="grid-2 recap-grid">
      <Panel title="Categorías predominantes" subtitle="Pulsa en una categoría para ver sus compras" action={<Badge>{readable(s.totals.count,'compra')}</Badge>}>
        <Donut groups={s.cats} title="Gasto neto" select={g=>openBreakdown(g.name,g.amount,g.rows,title+' · '+readable(g.count,'compra'))}/>
      </Panel>

      <Panel title="Comercios frecuentes" subtitle="Ordenados por frecuencia y gasto acumulado" action={s.shops.length>0&&<Badge>{readable(s.shops.length,'comercio')}</Badge>}>
        {visibleShops.length?<>
          <div className="list recap-shops">
            {visibleShops.map(shop=>{
              const cat=b.categories.find(c=>c.id===shop.rows[0]?.categoryId)
              return <Row
                key={shop.key}
                icon={<ServiceMark name={shop.name} color={cat?.color} icon={cat?.icon??'ShoppingBag'}/>}
                title={shop.name}
                description={readable(shop.count,'compra')+' · '+percent(shop.share)+' del gasto'}
                arrow
                onClick={()=>openBreakdown(shop.name,shop.amount,shop.rows,title+' · '+readable(shop.count,'compra'))}
                tail={<><Money cents={shop.amount}/><span className="report-track mini"><i style={{width:(shop.amount/maxShopAmount*100)+'%'}}/></span></>}
              />
            })}
          </div>
          <Paginator total={s.shops.length} size={6} page={currentShopPage} onChange={setShopPage}/>
        </>:<Empty icon={ShoppingBag} title="Sin comercios registrados" hint="Cuando haya compras netas aparecerán aquí tus comercios frecuentes."/>}
      </Panel>

      <Panel title="Días de mayor gasto" subtitle="Los días con mayor desembolso neto del período">
        {topDays.length?<div className="list">
          {topDays.map(d=><Row
            key={d.date}
            icon={<Mark icon={CalendarDays} size={36} color="var(--accent)"/>}
            title={cap(dateLabel(d.date,'weekday'))}
            description={readable(d.count,'compra')+' · '+dateLabel(d.date,'long')}
            tail={<Money cents={d.expenses}/>}
            arrow
            onClick={()=>openBreakdown(cap(dateLabel(d.date,'full')),d.expenses,d.rows,readable(d.count,'compra'))}
          />)}
        </div>:<Empty icon={CalendarDays} title="Sin días de gasto" hint="No hay días con gasto neto en este período."/>}
      </Panel>

      <Panel title="Ritmo y comparativa" subtitle={hasPrior?'Comparado con el período inmediatamente anterior':'Resumen de actividad diaria'}>
        <div className="inset tight">
          <KV label="Días con compras">{activeDays} de {totalDays}</KV>
          <KV label="Días sin compras">{noSpendDays}</KV>
          <KV label="Racha máxima sin compras">{s.streak>0?readable(s.streak,'día seguido','días seguidos'):'Sin racha completa'}</KV>
          <KV label="Gasto medio por compra"><Money cents={avgPerPurchase}/></KV>
          <KV label="Media en días con gasto"><Money cents={avgPerActiveDay}/></KV>
        </div>
        {hasPrior&&<div className="tight recap-prior">
          <h4>Frente al período anterior</h4>
          <KV label="Ingresos anteriores"><Money cents={s.before.income}/></KV>
          <KV label="Gastos anteriores"><Money cents={s.before.expenses}/></KV>
          <KV label="Variación del ahorro"><Money cents={balanceDelta} sign className={balanceDelta<0?'down':'accent'}/></KV>
        </div>}
      </Panel>
    </div>
  </div>
}
