import {useDeferredValue,useMemo,useState} from 'react'
import {ArrowRightLeft,ArrowUpDown,CalendarDays,ChevronDown,Download,History,Inbox,ListFilter,Plus,ReceiptText,RotateCcw,ScanLine,Search,SlidersHorizontal,Trash2,X} from 'lucide-react'
import {closeDialog,go,openDialog,useApp,useBook,useHistory} from '../store'
import {createMovement,openHistory,scanTicket,transferFunds} from '../actions'
import {Amount,Badge,Button,Dropdown,Empty,Form,HeaderContext,HistoryError,IconButton,Input,LinkButton,Metric,Money,Note,Panel,SearchBox,Segmented,Select,SmallSelect,Switch} from '../ui/kit'
import {csvFile,dateLabel,money,readable} from '../ui/format'
import {addDays,ensure,monthEnd,monthStart,today,toMoney} from '../domain/common'
import type {ActivityFilters} from '../domain/activity'
import {emptyActivity,filterActivity,movementBanks} from '../domain/activity'
import {balances} from '../domain/insights'
import {duplicates,pendingCategories,suggestions} from '../domain/reviews'
import {reportCsv} from '../domain/reports'
import {ActivityRows} from '../features/ActivityRows'
import type {Kind} from '../domain/model'

const ranges=(today:string)=>({
  all:{label:'Cualquier fecha',from:'',to:''},
  week:{label:'Últimos 7 días',from:addDays(today,-6),to:today},
  month:{label:'Este mes',from:monthStart(today),to:monthEnd(today)},
  quarter:{label:'Últimos 90 días',from:addDays(today,-89),to:today}
})
function interval(f:ActivityFilters){
  return Object.entries(ranges(today())).find(([,v])=>v.from===f.from&&v.to===f.to)?.[0]??'custom'
}
function FilterSheet({initial,onSave}:{initial:ActivityFilters;onSave:(f:ActivityFilters)=>void}){
  const b=useBook(),[f,set]=useState(initial)
  const update=(patch:Partial<ActivityFilters>)=>set({...f,...patch})
  const change=(key:keyof ActivityFilters)=>(e:React.ChangeEvent<HTMLInputElement|HTMLSelectElement>)=>update({[key]:e.target.value})
  return <Form submit="Aplicar filtros" extra={<LinkButton arrow={false} onClick={()=>set(emptyActivity())}>Borrar todos</LinkButton>} onSubmit={()=>{
    ensure(!f.from||!f.to||f.from<=f.to,'La fecha inicial debe ser anterior o igual a la final.')
    const min=f.min?toMoney(f.min):0,max=f.max?toMoney(f.max):Infinity
    ensure(min>=0&&max>=0&&max>=min,'Revisa el intervalo de importes. El máximo no puede ser menor que el mínimo.')
    onSave(f);closeDialog()
  }}>
    <SearchBox value={f.query} onChange={query=>update({query})} placeholder="Concepto o importe"/>
    <div className="grid-2 keep">
      <Select label="Categoría" value={f.cat} onChange={change('cat')}><option value="">Todas</option><option value="none">Sin categoría</option>{b.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</Select>
      <Select label="Tipo" value={f.kind} onChange={change('kind')}><option value="">Todos</option><option value="expense">Gastos</option><option value="income">Ingresos</option><option value="internal">Internos</option></Select>
      <Select label="Cartera" value={f.wallet} onChange={change('wallet')}><option value="">Todas</option>{b.wallets.map(w=><option key={w.id} value={w.id}>{w.name}{!w.active?' · Inactiva':''}</option>)}</Select>
      <Select label="Banco" value={f.bank} onChange={change('bank')}><option value="">Todos</option><option value="cash">En efectivo</option>{movementBanks(b).map(name=><option key={name}>{name}</option>)}</Select>
      <Amount label="Importe mínimo" value={f.min} onChange={change('min')} required={false}/>
      <Amount label="Importe máximo" value={f.max} onChange={change('max')} placeholder="Sin límite" required={false}/>
      <Input type="date" label="Desde" value={f.from} onChange={change('from')}/>
      <Input type="date" label="Hasta" value={f.to} onChange={change('to')}/>
    </div>
    <Switch label="Solo pendientes de revisión" hint="Categorías, compensaciones y posibles duplicados." checked={f.pending} onChange={pending=>update({pending})}/>
  </Form>
}

export default function Movements(){
  const b=useBook(),{query}=useApp()
  const [f,set]=useState<ActivityFilters>(()=>({...emptyActivity(),kind:query.get('tipo') as Kind||'',bank:query.get('banco')??'',wallet:query.get('cartera')??'',from:query.get('from')??'',to:query.get('to')??'',cat:query.get('categoria')??''}))
  const [limit,setLimit]=useState(10),status=useHistory()
  const [sort,setSort]=useState('date')
  const patch=(delta:Partial<ActivityFilters>)=>{set({...f,...delta});setLimit(10)}
  const pending=useMemo(()=>{
    const cats=pendingCategories(b),matches=suggestions(b),pairs=duplicates(b)
    return {count:cats.length+matches.length+pairs.length,ids:new Set([...cats.map(m=>m.id),...matches.flatMap(m=>[m.expense.id,m.income.id]),...pairs.flatMap(m=>[m.a.id,m.b.id])])}
  },[b])
  const deferred=useDeferredValue(f)
  const rows=useMemo(()=>{
    const values=filterActivity(b,deferred,pending.ids)
    if(sort==='big')return values.sort((a,b)=>b.amount-a.amount)
    if(sort==='old')return values.reverse()
    if(sort==='small')return values.sort((a,b)=>a.amount-b.amount)
    return values
  },[b,deferred,sort,pending])
  const summary=balances(b,rows)
  const filterCount=Object.values(f).filter(Boolean).length
  const filter=()=>openDialog('Filtrar movimientos',<FilterSheet initial={f} onSave={patch}/>)
  const chooseRange=(id:string)=>{if(id==='custom')filter();else{const {from,to}=ranges(today())[id as keyof ReturnType<typeof ranges>];patch({from,to})}}
  const exportRows=()=>csvFile(reportCsv(b,rows),'Flowt-movimientos-'+today()+'.csv')
  return <div className="stack movements-page">
    {pending.count>0&&<HeaderContext><LinkButton className="review-link" arrow={false} onClick={()=>go('bandeja',{tab:'revisar'})}><Inbox size={15}/>{pending.count} por revisar</LinkButton></HeaderContext>}
    <div className="activity-actions inline">
      <Button icon={ScanLine} onClick={()=>scanTicket()} aria-label="Escanear ticket"><span>Escanear ticket</span><span>Ticket</span></Button>
      <Button icon={ArrowRightLeft} onClick={()=>transferFunds()}>Traspasar</Button>
      <Button icon={History} onClick={openHistory}>Historial</Button>
    </div>
    <Panel className="activity-panel">
      <div className="activity-controls">
      <div className="activity-toolbar">
        <SearchBox placeholder="Concepto o importe" className="flex-1" value={f.query} onChange={query=>patch({query})}/>
        <SmallSelect className="range-selector" label="Filtrar por fecha" icon={CalendarDays} value={interval(f)} onChange={e=>chooseRange(e.target.value)}>
          {Object.entries(ranges(today())).map(([key,v])=><option key={key} value={key}>{v.label}</option>)}<option value="custom">Elegir fechas</option>
        </SmallSelect>
        <Button icon={SlidersHorizontal} variant={filterCount?'soft':'secondary'} onClick={filter}>Filtros {filterCount? <b>{filterCount}</b>:null}</Button>
        <IconButton label="Exportar actividad a CSV" icon={Download} disabled={!rows.length||status!=='ready'} onClick={exportRows}/>
      </div>
      <div className="spread wrap activity-tabs">
        <Segmented<ActivityFilters['kind']> label="Tipo de movimiento" value={f.kind} onChange={kind=>patch({kind})} options={[{key:'',name:'Todos'},{key:'expense',name:'Gastos'},{key:'income',name:'Ingresos'},{key:'internal',name:'Internos'}]}/>
        <div className="inline wrap">{filterCount>0&&<LinkButton arrow={false} onClick={()=>patch(emptyActivity())}><X size={15}/>Borrar filtros</LinkButton>}
          <SmallSelect className={'activity-order'+(sort==='date'?'':' sorted')} label="Ordenar por" icon={ArrowUpDown} value={sort} onChange={e=>setSort(e.target.value)}>
            <option value="date">Más recientes</option><option value="old">Más antiguos</option><option value="big">Mayor importe</option><option value="small">Menor importe</option>
          </SmallSelect>
        </div>
      </div>
      </div>
      {status==='error'&&<HistoryError partial/>}
      {filterCount>0&&status==='ready'&&<div className="activity-totals"><small>{readable(rows.length,'resultado')}</small><small>Ingresos <Money cents={summary.income} className="up"/></small><small>Gastos <Money cents={summary.expenses}/></small><small>Balance <Money cents={summary.balance} sign paint/></small></div>}
      {rows.length?<ActivityRows rows={rows.slice(0,limit)}/>:<Empty icon={Search} title="No hay movimientos" hint={filterCount?'Prueba con otros filtros o cambia el intervalo.':'Registra una operación para ver aquí tu actividad.'}>{filterCount?<Button onClick={()=>patch(emptyActivity())}>Borrar filtros</Button>:<Button icon={Plus} onClick={()=>createMovement()}>Nuevo movimiento</Button>}</Empty>}
      {rows.length>0&&<div className="spread wrap activity-footer"><small>{Math.min(limit,rows.length)} {status==='ready'?'de '+rows.length:''} movimientos</small>
        {rows.length>limit&&<Button size="sm" onClick={()=>setLimit(limit+15)}>Mostrar 15 más <ChevronDown size={16}/></Button>}
      </div>}
    </Panel>
  </div>
}
