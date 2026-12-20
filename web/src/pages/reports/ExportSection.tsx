import {useDeferredValue,useMemo,useState} from 'react'
import {Check,Copy,Download,Eye,FileChartColumn,ListFilter,LockKeyhole,Plus,ReceiptText,RotateCcw,SlidersHorizontal,Star,Trash2} from 'lucide-react'
import type {Kind,ReportFilters} from '../../domain/model'
import {emptyReportFilters,filterReport,reportCsv,reportText,reportTotals,type ReportFormat} from '../../domain/reports'
import {ensure,norm,uid,validDay} from '../../domain/common'
import {useSavedFilters} from './useSavedFilters'
import {closeDialog,fail,getState,notify,openDialog,useApp,useBook} from '../../store'
import {createMovement} from '../../actions'
import {copyText,csvFile,readable} from '../../ui/format'
import {Badge,Button,Empty,Form,HistoryError,IconButton,Input,KV,LinkButton,Loading,Metric,Money,Note,Panel,SearchBox,Segmented,Select,confirmDialog} from '../../ui/kit'
import {Paginator,PrivateNotice} from '../../ui/sections'
import {ActivityRows} from '../../features/ActivityRows'
import {activeFilterCount,csvFilename,describeFilters,filtersEqual,hasActiveFilters,normalizeFilters} from './formatters'

function SaveFilterForm({filters}:{filters:ReportFilters}){
  const b=useBook()
  const {updateSaved}=useSavedFilters()
  const [name,setName]=useState('')
  const cleaned=normalizeFilters(filters)
  const summary=describeFilters(b,cleaned)

  return <Form submit="Guardar filtro" onSubmit={async()=>{
    const trimmed=name.trim()
    ensure(trimmed.length>0,'Escribe un nombre para identificar esta combinación.')
    ensure(trimmed.length<=60,'El nombre puede tener como máximo 60 caracteres.')
    await updateSaved(current=>{
      ensure(!current.some(item=>norm(item.name)===norm(trimmed)),'Ya existe un filtro guardado con ese nombre.')
      return [...current,{id:uid(),name:trimmed,filters:cleaned}]
    },'Filtro guardado')
    closeDialog()
  }}>
    <Input
      label="Nombre del filtro"
      placeholder="Ej. Gastos de viaje 2026"
      value={name}
      maxLength={60}
      required
      autoFocus
      onChange={e=>setName(e.target.value)}
      hint="Se guardará en este dispositivo para tu cuenta."
    />
    <div className="inset tight">
      <span className="eyebrow">Criterios incluidos</span>
      <p className="body-copy small">{summary}</p>
    </div>
  </Form>
}

function ExportPreview({initialFormat,filters}:{initialFormat:ReportFormat;filters:ReportFilters}){
  const b=useBook()
  const {conceal,status,history}=useApp()
  const [format,setFormat]=useState<ReportFormat>(initialFormat)
  const ready=status==='ready'&&history==='ready'
  const rows=useMemo(()=>ready?filterReport(b,filters):[],[b,filters,ready])
  const content=useMemo(()=>rows.length?reportText(b,rows,format):'',[b,rows,format])

  if(conceal){
    return <PrivateNotice hint="Los importes están ocultos en pantalla. Muéstralos para revisar la vista previa del informe."/>
  }
  if(!ready||!rows.length){
    return <Note tone="warn">No hay resultados disponibles para mostrar la vista previa.</Note>
  }

  const handleCopy=()=>{
    const live=getState()
    if(live.status!=='ready'||live.history!=='ready'){
      notify('No se puede copiar mientras los datos estén bloqueados o incompletos.',true)
      return
    }
    void copyText(content).then(()=>notify(format==='json'?'Informe copiado en JSON':'Informe copiado en Markdown')).catch(fail)
  }

  return <div className="flow">
    <div className="spread wrap">
      <Segmented<ReportFormat>
        label="Formato de vista previa"
        value={format}
        onChange={setFormat}
        options={[{key:'markdown',name:'Markdown'},{key:'json',name:'JSON'}]}
      />
      <Button variant="primary" size="sm" icon={Copy} onClick={handleCopy}>Copiar {format==='json'?'JSON':'Markdown'}</Button>
    </div>
    <p className="muted small">Incluye los movimientos seleccionados, sus compensaciones, tus carteras activas y tus suscripciones activas.</p>
    <pre className="report-code">{content}</pre>
  </div>
}

export function ExportSection(){
  const b=useBook()
  const {status,history,day,account}=useApp()
  const [filters,setFilters]=useState<ReportFilters>(emptyReportFilters)
  const [page,setPage]=useState(0)
  const deferred=useDeferredValue(filters)

  const {savedFilters,updateSaved}=useSavedFilters()
  const isLocked=status!=='ready'
  const historyReady=history==='ready'
  const invalidFrom=Boolean(filters.from&&!validDay(filters.from))
  const invalidTo=Boolean(filters.to&&!validDay(filters.to))
  const invalidOrder=Boolean(filters.from&&filters.to&&filters.from>filters.to)
  const invalidDates=invalidFrom||invalidTo||invalidOrder
  const filtered=hasActiveFilters(filters)
  const countFilters=activeFilterCount(filters)

  const rows=useMemo(()=>{
    if(!historyReady||invalidDates)return []
    return filterReport(b,deferred)
  },[b,deferred,historyReady,invalidDates])

  const totals=useMemo(()=>{
    if(!historyReady||invalidDates)return undefined
    return reportTotals(b,rows)
  },[b,rows,historyReady,invalidDates])

  const canExport=!isLocked&&historyReady&&!invalidDates&&rows.length>0
  const currentPage=Math.min(page,Math.max(0,Math.ceil(rows.length/12)-1))
  const visibleRows=rows.slice(currentPage*12,currentPage*12+12)

  const blockReason=isLocked
    ? 'Los datos están bloqueados. Desbloquea Flowt para exportar el informe.'
    : history==='error'
      ? 'No se pudo recuperar el historial completo. Reintenta la carga para habilitar la exportación.'
      : !historyReady
        ? 'Esperando a disponer del historial completo sin duplicados…'
        : invalidDates
          ? 'Corrige el intervalo de fechas para preparar el informe.'
          : rows.length===0
            ? 'No hay resultados con los filtros actuales.'
            : ''

  const update=(delta:Partial<ReportFilters>)=>{
    setFilters(prev=>({...prev,...delta}))
    setPage(0)
  }

  const reset=()=>{
    setFilters(emptyReportFilters())
    setPage(0)
  }

  const openSaveDialog=()=>{
    if(!filtered||invalidDates)return
    openDialog('Guardar combinación de filtros',<SaveFilterForm filters={filters}/>,{width:'narrow'})
  }

  const applySaved=(preset:ReportFilters)=>{
    setFilters({...preset})
    setPage(0)
  }

  const removeSaved=(id:string,name:string)=>{
    confirmDialog(
      'Eliminar filtro guardado',
      <>Se eliminará la combinación <strong>{name}</strong> de este dispositivo. Tus movimientos se conservarán.</>,
      ()=>updateSaved(items=>items.filter(item=>item.id!==id),'Filtro guardado eliminado')
    )
  }

  const getExportRows=()=>{
    const live=getState()
    if(live.status!=='ready'){
      notify('Desbloquea Flowt para exportar el informe.',true)
      return
    }
    if(live.history!=='ready'){
      notify('Espera a recuperar todo el historial antes de exportar.',true)
      return
    }
    if(invalidDates){
      notify('Corrige el intervalo de fechas antes de exportar.',true)
      return
    }
    const currentRows=filterReport(b,filters)
    if(currentRows.length===0){
      notify('No hay movimientos válidos para exportar.',true)
      return
    }
    return currentRows
  }

  const handleCopy=(format:ReportFormat)=>{
    const exportRows=getExportRows()
    if(!exportRows)return
    const text=reportText(b,exportRows,format)
    void copyText(text).then(()=>notify(format==='json'?'Informe copiado en JSON':'Informe copiado en Markdown')).catch(fail)
  }

  const handleDownloadCsv=()=>{
    const exportRows=getExportRows()
    if(!exportRows)return
    const csv=reportCsv(b,exportRows)
    csvFile(csv,csvFilename(filters,day))
    notify('Descarga del CSV iniciada')
  }

  const handleOpenPreview=(format:ReportFormat)=>{
    const exportRows=getExportRows()
    if(!exportRows)return
    openDialog('Vista previa del informe',<ExportPreview initialFormat={format} filters={filters}/>,{width:'wide'})
  }

  const walletOptionMissing=Boolean(filters.walletId&&!b.wallets.some(w=>w.id===filters.walletId))

  return <div className="stack export-section">
    {isLocked&&<Note tone="warn" icon={LockKeyhole}>Los datos están bloqueados. Desbloquea Flowt para consultar totales históricos y exportar el informe.</Note>}
    {!isLocked&&history==='error'&&<HistoryError/>}

    <Panel
      title="Filtros del informe"
    >
      <div className="flow">
        <SearchBox
          value={filters.search}
          onChange={search=>update({search})}
          placeholder="Buscar por concepto"
        />
        <div className="grid-4 report-filter-grid">
          <Input
            type="date"
            label="Fecha inicial"
            value={filters.from}
            max={filters.to||undefined}
            onChange={e=>update({from:e.target.value})}
          />
          <Input
            type="date"
            label="Fecha final"
            value={filters.to}
            min={filters.from||undefined}
            onChange={e=>update({to:e.target.value})}
          />
          <Select
            label="Tipo"
            value={filters.kind}
            onChange={e=>update({kind:e.target.value as Kind|''})}
          >
            <option value="">Todos</option>
            <option value="expense">Gastos</option>
            <option value="income">Ingresos</option>
          </Select>
          <Select
            label="Cartera"
            value={filters.walletId}
            onChange={e=>update({walletId:e.target.value})}
          >
            <option value="">Todas</option>
            {b.wallets.map(w=><option key={w.id} value={w.id}>{w.name}{!w.active?' · Inactiva':''}</option>)}
            {walletOptionMissing&&<option value={filters.walletId}>Cartera no disponible</option>}
          </Select>
        </div>

        {invalidOrder&&<Note
          tone="error"
          action={<Button size="sm" onClick={()=>update({from:filters.to,to:filters.from})}>Intercambiar fechas</Button>}
        >
          La fecha inicial debe ser anterior o igual a la fecha final.
        </Note>}
        {(invalidFrom||invalidTo)&&!invalidOrder&&<Note tone="error">Introduce fechas válidas en formato AAAA-MM-DD.</Note>}

        <div className="spread wrap report-filter-foot">
          <small className="muted">
            {filtered?readable(countFilters,'criterio activo','criterios activos'):'Todo el historial'}
          </small>
          <div className="inline wrap">
            <Button
              size="sm"
              variant="secondary"
              icon={Star}
              disabled={!filtered||invalidDates||isLocked}
              onClick={openSaveDialog}
            >
              Guardar filtros
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={RotateCcw}
              disabled={!filtered}
              onClick={reset}
            >
              Restablecer
            </Button>
          </div>
        </div>
      </div>

      <div className="saved-filters-block">
        <div className="spread wrap">
          <div className="inline">
            <SlidersHorizontal size={15} className="muted"/>
            <h3>Filtros guardados</h3>
            {savedFilters.length>0&&<Badge>{savedFilters.length}</Badge>}
          </div>
          {account&&<small className="muted">En este dispositivo · {account.name}</small>}
        </div>
        {savedFilters.length>0?<div className="saved-filters-list">
          {savedFilters.map(item=>{
            const activePreset=filtersEqual(item.filters,filters)
            return <div key={item.id} className={'saved-filter-chip'+(activePreset?' is-active':'')}>
              <button
                type="button"
                className="saved-filter-apply"
                aria-pressed={activePreset}
                onClick={()=>applySaved(item.filters)}
              >
                <span className="inline">
                  {activePreset&&<Check size={14} className="accent"/>}
                  <strong>{item.name}</strong>
                </span>
                <small>{describeFilters(b,item.filters)}</small>
              </button>
              <IconButton
                icon={Trash2}
                size={15}
                label={'Eliminar filtro guardado '+item.name}
                onClick={()=>removeSaved(item.id,item.name)}
              />
            </div>
          })}
        </div>:<p className="muted small">Guarda una búsqueda para repetirla en un toque.</p>}
      </div>
    </Panel>

    {!isLocked&&!historyReady&&history!=='error'&&(
      <Panel><Loading label="Recuperando todo el historial para preparar el informe…"/></Panel>
    )}

    {!isLocked&&historyReady&&!invalidDates&&totals&&(
      <Panel
        title="Resumen previo a la exportación"
        subtitle="Comprueba los totales externos, devoluciones, ajustes internos y el contraste con tus carteras"
        action={<Badge tone={rows.length?'info':''}>{readable(rows.length,'movimiento')}</Badge>}
      >
        <div className="grid-4 report-summary-kpis">
          <Metric
            label="Movimientos"
            value={rows.length}
            detail={filtered?'Según filtros activos':'Historial completo'}
          />
          <Metric
            label="Balance externo"
            value={<Money cents={totals.external} sign className={totals.external<0?'down':'accent'}/>}
            detail="Ingresos ordinarios menos gastos netos"
          />
          <Metric
            label="Ajustes internos"
            value={<Money cents={totals.internal} sign/>}
            detail="Cuadres de saldo en carteras"
          />
          <Metric
            label="Saldo en carteras"
            value={<Money cents={totals.wallets}/>}
            detail="Carteras activas actuales"
          />
        </div>

        <div className="grid-2 report-reconciliation">
          <div className="inset tight">
            <h4>Desglose de flujos</h4>
            <KV label="Ingresos ordinarios"><Money cents={totals.income}/></KV>
            <KV label="Devoluciones y reembolsos"><Money cents={totals.refunds}/></KV>
            <KV label="Gastos netos"><Money cents={totals.expenses}/></KV>
            <KV label="Balance externo"><Money cents={totals.external} sign className={totals.external<0?'down':'accent'}/></KV>
            <KV label="Ajustes internos"><Money cents={totals.internal} sign/></KV>
          </div>
          <div className="inset tight">
            <h4>Contraste con carteras activas</h4>
            <KV label="Balance histórico del informe"><Money cents={totals.external+totals.internal} sign/></KV>
            <KV label="Saldos actuales en carteras"><Money cents={totals.wallets}/></KV>
            <KV label="Diferencia">
              <Money cents={totals.difference} sign className={totals.difference!==0?'warning':'accent'}/>
            </KV>
            <p className="muted small report-diff-hint">
              {totals.difference===0
                ? 'El balance histórico del informe coincide al céntimo con el saldo actual de tus carteras activas.'
                : filtered
                  ? 'La diferencia es habitual al exportar un subconjunto filtrado frente al saldo acumulado actual.'
                  : 'La diferencia refleja saldos iniciales previos al historial o importes sin asignar en carteras.'}
            </p>
          </div>
        </div>
      </Panel>
    )}

    <Panel
      title="Exportar informe"
      subtitle="Copia en Markdown o JSON o descarga una hoja CSV protegida frente a fórmulas"
      className="export-actions-panel"
    >
      {blockReason&&<Note tone={history==='error'||invalidDates?'error':isLocked?'warn':'neutral'}>{blockReason}</Note>}
      <div className="export-buttons">
        <Button variant="primary" icon={Download} disabled={!canExport} onClick={handleDownloadCsv}>Descargar CSV</Button>
        <Button variant="secondary" icon={Copy} disabled={!canExport} onClick={()=>handleCopy('markdown')}>Copiar Markdown</Button>
        <Button variant="secondary" icon={ReceiptText} disabled={!canExport} onClick={()=>handleCopy('json')}>Copiar JSON</Button>
        <Button variant="ghost" icon={Eye} disabled={!canExport} onClick={()=>handleOpenPreview('markdown')}>Vista previa</Button>
      </div>
      <div className="grid-2 export-format-notes">
        <small className="muted">
          <strong>JSON y Markdown:</strong> incluyen movimientos seleccionados, compensaciones vinculadas, carteras activas y suscripciones activas.
        </small>
        <small className="muted">
          <strong>CSV:</strong> incluye importes brutos y netos, origen o destino y notas de compensación, neutralizando textos con riesgo de fórmula en hojas de cálculo.
        </small>
      </div>
    </Panel>

    {!isLocked&&historyReady&&!invalidDates&&(
      <Panel
        title="Movimientos seleccionados"
        subtitle={rows.length?readable(rows.length,'movimiento')+' ordenados del más reciente al más antiguo':'Sin movimientos que coincidan con el informe'}
      >
        {visibleRows.length?<>
          <ActivityRows rows={visibleRows}/>
          <Paginator total={rows.length} size={12} page={currentPage} onChange={setPage}/>
        </>:<Empty
          icon={filtered?ListFilter:FileChartColumn}
          title={filtered?'Sin movimientos con estos filtros':'Aún no hay movimientos en tu historial'}
          hint={filtered?'Prueba a ampliar el rango de fechas o restablecer los filtros para incluir resultados.':'Cuando registres movimientos podrás consultar y exportar informes completos.'}
        >
          {filtered
            ? <Button icon={RotateCcw} onClick={reset}>Restablecer filtros</Button>
            : <Button variant="primary" icon={Plus} onClick={()=>createMovement()}>Nuevo movimiento</Button>}
        </Empty>}
      </Panel>
    )}
  </div>
}
