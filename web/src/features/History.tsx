import {useState,useDeferredValue} from 'react'
import {Search,ChevronLeft,ChevronRight} from 'lucide-react'
import {useBook,useHistory} from '../store'
import {Button,Empty,HistoryError,Loading,SearchBox,Segmented} from '../ui/kit'
import {emptyActivity,filterActivity} from '../domain/activity'
import {CompactMovement} from './ActivityRows'
import type {Kind} from '../domain/model'
export default function History(){
  const b=useBook(),status=useHistory()
  const [query,setQuery]=useState(''),[type,setType]=useState<Kind|''>(''),[page,setPage]=useState(0)
  const term=useDeferredValue(query)
  const rows=filterActivity(b,{...emptyActivity(),query:term,kind:type})
  const pages=Math.ceil(rows.length/15),offset=Math.max(0,Math.min(page,pages-1))
  const step=(delta:number)=>{setPage(offset+delta);const body=document.querySelectorAll('.dialog-body');body[body.length-1]?.scrollTo({top:0})}
  return <div className="flow">
    <SearchBox value={query} onChange={v=>{setQuery(v);setPage(0)}} placeholder="Concepto o importe" autoFocus/>
    <Segmented<Kind|''> value={type} onChange={v=>{setType(v);setPage(0)}} label="Limitar por tipo" options={[{key:'',name:'Todos'},{key:'income',name:'Ingresos'},{key:'expense',name:'Gastos'}]}/>
    {status==='error'?<HistoryError partial/>:status!=='ready'?<Loading label="Recuperando movimientos antiguos…"/>:<small>{rows.length} movimientos</small>}
    {rows.length>0?<div className="list">{rows.slice(offset*15,(offset+1)*15).map(m=><CompactMovement key={m.id} movement={m}/>)}</div>:<Empty icon={Search} title="Sin coincidencias" hint="Cambia el texto o el tipo de operación."/>}
    {pages>1&&<div className="spread"><Button size="sm" icon={ChevronLeft} onClick={()=>step(-1)} disabled={offset===0}>Anterior</Button><small>{offset+1} de {pages}</small><Button size="sm" onClick={()=>step(1)} disabled={offset+1>=pages}>Siguiente <ChevronRight size={16}/></Button></div>}
  </div>
}
