import {useState} from 'react'
import {ArrowDownLeft,ArrowUpRight,FlaskConical} from 'lucide-react'
import {closeDialog,commit,useBook} from '../store'
import {Amount,Form,Input,Note,Segmented} from '../ui/kit'
import {WalletSelect,DistributionView} from '../ui/fields'
import {decimal,money} from '../ui/format'
import {defaultWallet,ensure,isSalary,today,toMoney,uid} from '../domain/common'
import type {Kind,Movement} from '../domain/model'
import {propose} from '../domain/activity'
import {distribute,postMovement} from '../domain/ledger'
import {lastSalary} from '../domain/insights'
export default function Simulator(){
  const b=useBook()
  const examples:[string,number,Kind][]=[['Café con leche',220,'expense'],['Compra en Lidl',3665,'expense'],['Bizum de Lucas',2700,'income']]
  const salary=lastSalary(b)
  if(salary)examples.push(['Nómina',salary.amount,'income'])
  const [concept,setConcept]=useState(''),[type,setType]=useState<Kind>('expense'),[amount,setAmount]=useState('')
  const [wallet,setWallet]=useState(defaultWallet(b)?.id??'')
  const value=toMoney(amount)
  const m:Movement={id:uid(),date:today(),createdAt:new Date().toISOString(),kind:type,concept,amount:value,method:'bank',source:'simulation',bank:b.banks[0]?.name,walletId:type==='expense'?wallet:undefined,categoryId:propose(b,type,concept)?.categoryId,confirmed:true}
  return <Form onSubmit={async()=>{ensure(value>0,'El importe debe ser positivo.');await commit(d=>postMovement(d,m),'Simulación registrada en la demo');closeDialog()}} submit="Simular operación">
    <Note tone="neutral" icon={FlaskConical}>Solo se modifican los datos de la demo en este dispositivo.</Note>
    <div className="grid-2 keep">{examples.map(([c,v,k])=><button type="button" className="inset tight" key={c} onClick={()=>{setType(k);setAmount(decimal(v));setConcept(c)}}><strong>{c}</strong><span className={k==='income'?'up':''}>{money(k==='expense'?-v:v,true)}</span></button>)}</div>
    <Segmented<Kind> label="Tipo" value={type} onChange={setType} options={[{key:'expense',name:'Gasto',icon:ArrowUpRight},{key:'income',name:'Ingreso',icon:ArrowDownLeft}]}/>
    <Input label="Concepto" required value={concept} onChange={e=>setConcept(e.target.value)}/>
    <Amount value={amount} onChange={e=>setAmount(e.target.value)}/>
    {type==='expense'?<WalletSelect value={wallet} onChange={setWallet}/>:value>0&&<DistributionView value={distribute(b,value,m.date,isSalary(b,m))}/>}
  </Form>
}
