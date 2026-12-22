import {useState} from 'react'
import {ArrowDownLeft,ArrowUpRight,CalendarRange,FlaskConical,Plus,X} from 'lucide-react'
import type {Scenario,ProjectionResult} from '../domain/planning'
import {projection} from '../domain/planning'
import {addMonths,ensure,toMoney,today,uid} from '../domain/common'
import {closeDialog,openDialog,useBook} from '../store'
import {Amount,Button,Empty,Form,IconButton,Input,KV,LinkButton,Money,Note,Panel,Segmented,Select} from '../ui/kit'
import {dateLabel,decimal,money} from '../ui/format'
import {Mark} from '../ui/icons'

type ScenarioProps={months:number;items:Scenario[];onChange:(items:Scenario[])=>void}
function ScenarioForm({months,items,onChange,editing}:{editing?:Scenario}&ScenarioProps){
  const b=useBook()
  const enabled=b.subscriptions.filter(s=>s.active&&!items.some(x=>x.id!==editing?.id&&x.subscriptionId===s.id&&x.mode==='cancel'))
  const [mode,setMode]=useState<Scenario['mode']>(editing?.mode??'once')
  const [direction,choose]=useState<'income'|'expense'>(editing&&editing.amount>0?'income':'expense')
  const [date,setDate]=useState(editing?.date??today())
  const [name,setName]=useState(editing?.mode==='cancel'?'':editing?.name??'')
  const [amount,setAmount]=useState(editing?.amount?decimal(Math.abs(editing.amount)):'')
  const [subscriptionId,setSub]=useState(editing?.subscriptionId??enabled[0]?.id??'')
  const subscription=enabled.find(s=>s.id===subscriptionId)
  const isCancel=mode==='cancel'
  function submit(){
    ensure(isCancel?subscription:name.trim(),'Indica un nombre para identificar este supuesto.')
    const cents=toMoney(amount)
    ensure(isCancel||cents>0,'El importe debe ser positivo y tener hasta dos decimales.')
    const item:Scenario={id:editing?.id??uid(),mode,date,name:isCancel?'Baja de '+subscription!.name:name.trim(),amount:isCancel?0:direction==='income'?cents:-cents,subscriptionId:isCancel?subscriptionId:undefined}
    const next=editing?items.map(x=>x.id===item.id?item:x):[...items,item]
    projection(b,months,next)
    onChange(next)
    closeDialog()
  }
  return <Form onSubmit={submit} submit={editing?'Aplicar cambios':'Añadir a la previsión'} disabled={isCancel&&!subscription}>
    <Segmented label="Tipo de supuesto" value={mode} onChange={setMode} options={[{key:'once',name:'Puntual'},{key:'monthly',name:'Mensual'},{key:'cancel',name:'Baja de servicio'}]}/>
    {isCancel?enabled.length?<Select label="Suscripción activa" value={subscriptionId} onChange={e=>setSub(e.target.value)}>
      {enabled.map(s=><option key={s.id} value={s.id}>{s.name} · {money(s.own??s.amount)}</option>)}
    </Select>:<Note>No hay otras suscripciones activas para simular una baja.</Note>:<>
      <Segmented label="Sentido del cambio" value={direction} onChange={choose} options={[{key:'expense',name:'Gasto',icon:ArrowUpRight},{key:'income',name:'Ingreso',icon:ArrowDownLeft}]}/>
      <Input required label="Nombre del supuesto" placeholder={mode==='monthly'?direction==='expense'?'Ej. Subida del alquiler':'Ej. Aumento de sueldo':direction==='expense'?'Ej. Viaje de verano':'Ej. Venta de la bici'} maxLength={120} value={name} onChange={e=>setName(e.target.value)}/>
      <Amount label={mode==='monthly'?'Importe mensual':'Importe'} value={amount} onChange={e=>setAmount(e.target.value)} />
    </>}
    <Input required label={mode==='once'?'Fecha':'A partir de'} type="date" min={today()} max={addMonths(today(),60)} value={date} onChange={e=>setDate(e.target.value)}/>
    {date>addMonths(today(),months)&&<Note tone="warn">La fecha cae fuera del plazo seleccionado. Amplíalo para ver el efecto.</Note>}
    <small>{isCancel?'Se omitirán las futuras cuotas desde esa fecha. La suscripción real seguirá igual.':'La simulación solo afecta a esta previsión. Se descartará cuando salgas.'}</small>
  </Form>
}

export function Scenarios({items,onChange,months,result}:ScenarioProps&{result?:ProjectionResult}){
  const edit=(editing?:Scenario)=>openDialog(editing?'Editar supuesto':'Añadir supuesto',<ScenarioForm {...{editing,items,onChange,months}}/>)
  return <Panel className="scenarios" title="Simular cambios" action={<FlaskConical className="accent" size={20}/>}>
    {items.length>0?<div className="flow">
      <div className="list">{items.map(sc=><div key={sc.id} className="inline scene-line">
        <button type="button" className="flex-1" aria-label={'Editar '+sc.name} onClick={()=>edit(sc)}>
          <Mark icon={sc.mode==='cancel'?CalendarRange:sc.amount>0?ArrowDownLeft:ArrowUpRight} size={34} color={sc.amount<0?'#d77459':'#4267ea'}/>
          <span className="flex-1"><strong>{sc.name}</strong><small>{sc.mode==='monthly'?'Cada mes · ':''}{dateLabel(sc.date,'long')}{sc.date>addMonths(today(),months)?' · Fuera del plazo':''}</small></span>
          {sc.mode!=='cancel'&&<Money cents={sc.amount} sign paint/>}
        </button>
        <IconButton label={'Quitar '+sc.name} icon={X} size={16} onClick={()=>onChange(items.filter(x=>x.id!==sc.id))}/>
      </div>)}</div>
      {result&&<div className="inset tight" aria-live="polite">
        <KV label="Sin cambios">{money(result.baseFinalBalance)}</KV>
        <KV label="Con supuestos">{money(result.finalBalance)}</KV>
        <KV label="Diferencia"><Money cents={result.scenarioDelta} sign paint/></KV>
      </div>}
      <div className="spread wrap"><Button size="sm" icon={Plus} onClick={()=>edit()}>Añadir supuesto</Button><LinkButton arrow={false} onClick={()=>onChange([])}>Quitar todos</LinkButton></div>
      <small>Al salir se descartan estos supuestos.</small>
    </div>:<div className="flow">
      <p className="body-copy">¿Y si subiera el alquiler? ¿Y si cancelaras una suscripción?</p>
      <small>Combina ingresos, gastos o bajas y compara el resultado sin cambiar tus cuentas.</small>
      <Button variant="primary" icon={Plus} onClick={()=>edit()}>Añadir supuesto</Button>
    </div>}
  </Panel>
}
