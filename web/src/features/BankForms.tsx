import {useEffect,useState} from 'react'
import {aetherEnabled} from '../data/aether/service'
import {isOnlineAccount} from '../data/service'
import {remote,withoutBankIds} from '../data/aether/writes'
import {Check,Landmark} from 'lucide-react'
import {active,defaultWallet,ensure,norm,toMoney} from '../domain/common'
import {addBank,assignBank,estimate,previewReconcile,reconciliation,reconcile,setReference,withoutBank} from '../domain/banking'
import {movementBanks} from '../domain/activity'
import {useAccount,useBook,closeDialog,commit,message} from '../store'
import {bankCatalog,bankIdentity} from '../data/bankIdentity'
import {BankWord,bankColors} from '../ui/BankWord'
import {Amount,Button,Empty,Form,Input,KV,Money,Note,Select} from '../ui/kit'
import {WalletSelect} from '../ui/fields'
import {money,readable} from '../ui/format'
import {CompactMovement} from './ActivityRows'

export function BankForm(){
  const b=useBook()
  const [name,set]=useState(''),[balance,setBalance]=useState('')
  const available=(s:string)=>!b.banks.some(x=>norm(x.name)===norm(s))
  const match=(n:string)=>[n,...bankIdentity(n).aliases].some(s=>norm(s).includes(norm(name)))
  const detected=movementBanks(b).filter(n=>available(n)&&match(n))
  const list=bankCatalog.filter(s=>match(s)&&available(s)&&!detected.some(n=>norm(n)===norm(s)))
  const chips=(names:string[])=><div className="bank-chips">{names.map(n=><button type="button" aria-label={n} title={n} style={bankColors(n)} onClick={()=>set(norm(name)===norm(n)?'':n)} key={n} aria-pressed={norm(name)===norm(n)}>{norm(name)===norm(n)&&<Check size={15}/>}<BankWord name={n} compact/></button>)}</div>
  return <Form submit="Añadir banco" onSubmit={async()=>{
    await commit(book=>{
      const bank=addBank(book,name)
      if(balance.trim())setReference(book,bank.id,toMoney(balance))
    },'Banco añadido')
    closeDialog()
  }}>
    <Input label="Nombre del banco" placeholder="Busca o añade un banco" value={name} data-focus onChange={e=>set(e.target.value)} required maxLength={40}/>
    {name.trim()&&!available(name)&&<Note tone="warn">Ya tienes esta entidad en tu lista.</Note>}
    {!!name.trim()&&!list.length&&!detected.length&&available(name)&&<div className="bank-example" style={bankColors(name)}><BankWord name={name}/></div>}
    {(!!detected.length||!!list.length)&&<div className="bank-catalog flow">
    {detected.length>0&&<div className="tight"><h3>Detectados en movimientos</h3>{chips(detected)}</div>}
    {list.length>0&&<div className="tight"><h3>Catálogo</h3>{chips(list)}</div>}
    </div>}
    <Amount label="Saldo actual (opcional)" required={false} value={balance} onChange={e=>setBalance(e.target.value)} hint="Puedes anotarlo más tarde. No se modificará el dinero de tus carteras."/>
  </Form>
}

export function ReferenceForm({id}:{id:string}){
  const b=useBook()
  const [value,setValue]=useState('')
  const bank=b.banks.find(x=>x.id===id)
  if(!bank)return <Empty title="Banco no disponible"/>
  const current=estimate(b,bank)
  const balance=toMoney(value)
  const diff=current.balance===undefined?undefined:balance-current.balance
  return <Form submit="Guardar saldo" onSubmit={async()=>{
    await commit(book=>setReference(book,id,balance),'Saldo de referencia actualizado')
    closeDialog()
  }}>
    <p className="body-copy">Comprueba el saldo que aparece ahora en {bank.name}. A partir de esta anotación, Flowt tendrá en cuenta los ingresos y cargos posteriores.</p>
    <Amount big label="Saldo real" value={value} onChange={e=>setValue(e.target.value)} data-focus hint="Admite saldos negativos de hasta un millón y positivos de hasta cien millones de euros."/>
    {current.balance!==undefined&&<div className="inset">
      <KV label="Estimación anterior"><Money cents={current.balance}/></KV>
      <KV label="Diferencia">{value&&Number.isFinite(diff)?<Money cents={diff!} sign paint/>:'—'}</KV>
    </div>}
    <Note tone="neutral">Esta operación solo cambia la referencia del banco. Podrás decidir si quieres ajustar una cartera después.</Note>
  </Form>
}
/** Cuántos movimientos sin banco hay en todo el historial del servidor (0 fuera del modo API). */
export function useHistoryWithoutBank(){
  const b=useBook(),account=useAccount()
  const online=aetherEnabled&&isOnlineAccount(account)
  const [count,setCount]=useState(0)
  useEffect(()=>{
    let alive=true
    if(online)withoutBankIds().then(ids=>{if(alive)setCount(ids.length)},()=>{})
    return()=>{alive=false}
  },[online,b.movements])
  return online?count:0
}

export function AssignBankForm(){
  const b=useBook()
  const total=useHistoryWithoutBank()
  const rows=withoutBank(b)
  const [id,set]=useState(b.banks[0]?.id??'')
  const count=Math.max(total,rows.length)
  if(!count)return <Empty title="Ya está todo asignado"/>
  return <Form submit={'Asignar '+readable(count,'movimiento')} onSubmit={async()=>{
    await commit(d=>{
      const ids=new Set(rows.map(m=>m.id))
      const current=withoutBank(d)
      ensure(current.length===rows.length&&current.every(m=>ids.has(m.id)),'Los movimientos pendientes han cambiado. Revisa la lista actualizada.')
      assignBank(d,id)
    },'Movimientos asociados al banco',false,remote.assignAllWithoutBank(id))
    closeDialog()
  }}>
    <Select label="Banco de destino" value={id} onChange={e=>set(e.target.value)} required>{b.banks.map(bank=><option key={bank.id} value={bank.id}>{bank.name}</option>)}</Select>
    <Note tone="neutral">Se asignarán todos los movimientos bancarios sin entidad. Se excluyen el efectivo y las operaciones internas.</Note>
    <div className="list">{rows.map(m=><CompactMovement key={m.id} movement={m}/>)}</div>
  </Form>
}
export function ReconcileForm(){
  const b=useBook()
  const wallets=active(b).filter(w=>w.kind!=='cash')
  const [id,set]=useState(defaultWallet(b)?.id??wallets[0]?.id??'')
  const summary=reconciliation(b)
  let adjustment:ReturnType<typeof previewReconcile>|undefined,error=''
  try{adjustment=previewReconcile(b,id)}catch(e){error=message(e)}
  return <Form submit="Confirmar ajuste" disabled={!adjustment} onSubmit={async()=>{
    await commit(d=>{
      const preview=previewReconcile(d,id)
      ensure(adjustment&&preview.currentBalance===adjustment.currentBalance&&preview.difference===adjustment.difference,'Los saldos han cambiado. Revisa el ajuste actualizado.')
      reconcile(d,id)
    },'Bancos y carteras cuadrados')
    closeDialog()
  }}>
    <p className="body-copy">La diferencia se registrará como un ajuste interno. No contará como ingreso ni como gasto.</p>
    <WalletSelect label="Cartera para el ajuste" wallets={wallets} value={id} onChange={set}/>
    {adjustment&&<div className="inset">
      <KV label="Saldo actual"><Money cents={adjustment.currentBalance}/></KV>
      <KV label="Ajuste"><Money cents={adjustment.difference} sign paint/></KV>
      <hr/><KV label="Nuevo saldo"><Money cents={adjustment.newBalance}/></KV>
    </div>}
    {adjustment&&adjustment.newBalance<0&&<Note tone="warn">La cartera quedará con saldo negativo.</Note>}
    {error&&<Note tone="error">{error}</Note>}
  </Form>
}
