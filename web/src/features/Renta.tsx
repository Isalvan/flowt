import {Check,CheckSquare,Square,X} from 'lucide-react'
import type {Movement,RentaType} from '../domain/model'
import {rentaToApi,isRentaType,rentaLabel,rentaMark,rentaOptions} from '../domain/renta'
import {apiTransactionId} from '../data/aether/book'
import {api} from '../data/aether/client'
import {closeDialog,commit,fail,openDialog,useApp} from '../store'
import {Button,IconButton,Row} from '../ui/kit'

/** `null` deja que vuelva a decidir la IA. */
function save(id:string,value:RentaType|'no'|null){
  return commit(b=>{
    const m=b.movements.find(m=>m.id===id)
    if(!m)return
    if(value)m.renta=value
    else delete m.renta
  },'Renta actualizada',false,()=>api.patch('/api/v1/flowt/transactions/'+apiTransactionId(id),{tax_kind:rentaToApi(value)}))
}

function Choose({m}:{m:Movement}){
  const mark=rentaMark(m)
  const pick=(value:RentaType|'no'|null)=>void save(m.id,value).then(()=>closeDialog()).catch(fail)
  return <div className="flow">
    <small>{m.concept}</small>
    <div className="list">{rentaOptions(m.kind).map(t=><Row key={t.id} title={t.label} description={t.apartado} tail={mark?.type===t.id?<Check size={16}/>:undefined} onClick={()=>pick(t.id)}/>)}</div>
    <div className="inline wrap">
      <Button onClick={()=>pick('no')}>No cuenta para la Renta</Button>
      {m.renta&&<Button variant="ghost" onClick={()=>pick(null)}>Dejar que decida la IA</Button>}
    </div>
  </div>
}

/** La casilla «Renta» de un movimiento. Lo que marca Gemini sale como «IA» hasta que se confirma. */
export function RentaPicker({m}:{m:Movement}){
  const {conceal}=useApp()
  if(conceal||m.internal)return null
  const mark=rentaMark(m)
  return <div className="inline wrap">
    <Button size="sm" variant={mark?'soft':'ghost'} icon={mark?CheckSquare:Square} onClick={()=>openDialog('Para la Renta',<Choose m={m}/>)}>{mark?'Renta · '+rentaLabel(mark.type):'Renta'}</Button>
    {mark?.by==='ia'&&isRentaType(mark.type)&&<>
      <small>IA</small>
      <IconButton icon={Check} label={'Confirmar '+m.concept+' para la Renta'} onClick={()=>void save(m.id,mark.type).catch(fail)}/>
      <IconButton icon={X} label={'Quitar '+m.concept+' de la Renta'} onClick={()=>void save(m.id,'no').catch(fail)}/>
    </>}
  </div>
}
