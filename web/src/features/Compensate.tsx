import {useState} from 'react'
import {Check,Plus,Trash2,X} from 'lucide-react'
import {closeDialog,commit,openDialog,useBook,useHistory} from '../store'
import {ensure,linked,net,norm,recentFirst,sum} from '../domain/common'
import {setCompensations,type CompensationSuggestion} from '../domain/reviews'
import type {Movement,Book} from '../domain/model'
import {Amount,Button,Empty,Form,HistoryError,IconButton,Metric,Money,Note,Row,SearchBox,Select} from '../ui/kit'
import {decimal,money,relative} from '../ui/format'
import {toMoney} from '../domain/common'
import {MovementIcon} from './ActivityRows'

function matchPerson(m:Movement,x:Movement){
  const expense=m.kind==='expense'?m:x
  const income=m.kind==='income'?m:x
  return expense.ticket?.people.slice(1).find(n=>norm(income.concept).includes(norm(n)))
}
export function acceptMatch(b:Book,proposal:CompensationSuggestion){
  const {expense,income,amount}=proposal
  const current=linked(b,expense.id)
  ensure(!current.some(c=>c.incomeId===income.id),'Estos dos movimientos ya están vinculados.')
  setCompensations(b,expense.id,[...current.map(c=>({id:c.incomeId,amount:c.amount,person:c.person})),{id:income.id,amount,person:matchPerson(expense,income)}])
}
export function compensate(m:Movement,proposal?:CompensationSuggestion){
  openDialog(m.kind==='expense'?'Compensar gasto':'Repartir ingreso',<CompensationForm source={m} proposal={proposal}/>,{width:'wide'})
}
type Entry={id:string;amount:string;person?:string}
function CompensationForm({source,proposal}:{source:Movement;proposal?:CompensationSuggestion}){
  const b=useBook()
  const history=useHistory()
  const m=b.movements.find(m=>m.id===source.id)??source
  const isExpense=m.kind==='expense'
  const original=linked(b,m.id)
  const [query,setQuery]=useState(''),[limit,setLimit]=useState(7)
  const [entries,setEntries]=useState<Entry[]>(()=>{
    const initial:Entry[]=original.map(c=>({id:isExpense?c.incomeId:c.expenseId,amount:decimal(c.amount),person:c.person}))
    if(proposal){
      const other=isExpense?proposal.income:proposal.expense
      if(!initial.some(e=>e.id===other.id))initial.push({id:other.id,amount:decimal(proposal.amount),person:matchPerson(m,other)})
    }
    return initial
  })
  const total=sum(entries,x=>toMoney(x.amount)||0)
  const left=m.amount-total
  const available=(x:Movement)=>net(b,x)+sum(original.filter(y=>y.expenseId===x.id||y.incomeId===x.id),c=>c.amount)
  const candidates=b.movements.filter(x=>!x.internal&&x.kind!==m.kind&&!entries.some(e=>e.id===x.id)&&available(x)>0&&(!query||norm(x.concept).includes(norm(query))||x.amount===toMoney(query))).sort(recentFirst)
  const update=(i:number,patch:Partial<Entry>)=>setEntries(entries.map((x,j)=>i===j?{...x,...patch}:x))
  const add=(x:Movement)=>setEntries([...entries,{id:x.id,amount:decimal(Math.max(0,Math.min(left,available(x)))),person:matchPerson(m,x)}])
  const exceeds=entries.some(e=>{
    const op=b.movements.find(x=>x.id===e.id)
    return !op||!(toMoney(e.amount)>0)||toMoney(e.amount)>available(op)
  })
  return <Form submit={entries.length?'Guardar vínculos':'Deshacer vínculos'} disabled={left<0||exceeds||!entries.length&&!original.length} onSubmit={async()=>{
    await commit(book=>setCompensations(book,m.id,entries.map(e=>({...e,amount:toMoney(e.amount)}))),'Importes netos actualizados')
    closeDialog()
  }}>
    <div className="inset flow"><div className="inline"><MovementIcon movement={m} size={34}/><strong>{m.concept}</strong></div>
      <div className="grid-3 keep"><Metric label="Original" value={<Money cents={m.amount}/>}/><Metric label="Asignado" value={<Money cents={total}/>}/><Metric label="Pendiente" value={<Money cents={left} className={left<0?'down':'up'}/>}/></div>
    </div>
    {entries.map((e,i)=>{
      const x=b.movements.find(x=>x.id===e.id)
      const people=(isExpense?m:x)?.ticket?.people.slice(1)??[]
      return <div key={i} className="tight">
        <div className="inline"><div className="flex-1 tight"><strong className="small">{x?.concept??'Movimiento eliminado'}</strong>{x&&<small>Hasta {money(available(x))} · {relative(x.date)}</small>}</div>
          <Amount className="comp-amount" label={'Asignación '+(i+1)} value={e.amount} onChange={ev=>update(i,{amount:ev.target.value})}/>
          <IconButton label={'Quitar asignación '+(i+1)} icon={X} onClick={()=>setEntries(entries.filter((_,idx)=>idx!==i))}/>
        </div>
        {!!people.length&&<Select label="Participante que pagó" value={e.person??''} onChange={ev=>update(i,{person:ev.target.value||undefined})}><option value="">Sin identificar</option>{people.map(p=><option key={p}>{p}</option>)}</Select>}
      </div>
    })}
    {(left<0||exceeds)&&<Note tone="error">Revisa los importes. Cada asignación debe ser positiva y respetar los dos saldos disponibles.</Note>}
    <div className="flow"><h3>{isExpense?'Buscar ingresos o Bizum':'Buscar gastos'}</h3>
      <SearchBox value={query} onChange={v=>{setQuery(v);setLimit(7)}} placeholder="Concepto o importe"/>
      {history==='error'&&<HistoryError partial/>}
      <div className="list">{candidates.slice(0,limit).map(x=><Row key={x.id} icon={<MovementIcon movement={x} size={34}/>} title={x.concept} description={relative(x.date)} tail={<span className="inline"><Money cents={available(x)}/><Plus size={16}/></span>} onClick={()=>add(x)} disabled={left<=0}/>)}</div>
      {!candidates.length&&<small>No hay más operaciones disponibles.</small>}
      {candidates.length>limit&&<Button size="sm" onClick={()=>setLimit(limit+15)}>Ver más operaciones</Button>}
    </div>
  </Form>
}
