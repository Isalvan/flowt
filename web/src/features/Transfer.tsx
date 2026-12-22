import {useState} from 'react'
import {remote} from '../data/aether/writes'
import {ArrowDown,ArrowDownUp,ArrowLeftRight,Handshake,Info} from 'lucide-react'
import {closeDialog,commit,message,useBook} from '../store'
import {active,defaultWallet,ensure,toMoney,walletName} from '../domain/common'
import {transfer,lend} from '../domain/ledger'
import {Amount,Form,Input,KV,Money,Note,Segmented,IconButton} from '../ui/kit'
import {WalletSelect} from '../ui/fields'
import {money} from '../ui/format'
import './wallets.css'
import type {Book} from '../domain/model'
export default function Transfer({from:initial,loan=false}:{from?:string;loan?:boolean}){
  const b=useBook()
  const [mode,setMode]=useState<'loan'|'normal'>(loan?'loan':'normal')
  const [from,setFrom]=useState(initial??defaultWallet(b)?.id??'')
  const [to,setTo]=useState(''),[amount,setAmount]=useState(''),[months,setMonths]=useState('6')
  const isLoan=mode==='loan'
  const choices=active(b).filter(w=>w.kind!=='internal'&&(!isLoan||w.kind!=='cash'))
  const source=choices.find(w=>w.id===from)??choices[0]
  const targets=choices.filter(w=>w.id!==source?.id&&(!isLoan||!w.debt))
  const target=targets.find(w=>w.id===to)??targets[0]
  const value=toMoney(amount),duration=Number(months)
  function apply(draft:Book){
    ensure(source&&target,'Necesitas dos carteras disponibles.')
    if(isLoan){lend(draft,source.id,target.id,value,duration);return}
    return transfer(draft,source.id,target.id,value)
  }
  const temp=structuredClone(b)
  let error='',extra:ReturnType<typeof transfer>|undefined
  if(amount){
    try{extra=apply(temp)}catch(e){error=message(e)}
  }
  const after=temp.wallets.filter(w=>w.active&&b.wallets.find(x=>x.id===w.id)?.balance!==w.balance)
  const installment=Math.ceil(value/duration)
  const swap=()=>{setFrom(target.id);setTo(source.id)}
  return <Form submit={isLoan?'Confirmar préstamo':'Traspasar dinero'} disabled={!target||!!error||!amount} onSubmit={async()=>{
    await commit(book=>apply(book),isLoan?'Préstamo registrado':'Traspaso realizado',true,source&&target?isLoan?remote.lend(source.id,target.id,value,duration):remote.transfer(source.id,target.id,value):undefined);closeDialog()
  }}>
    <Segmented<'loan'|'normal'> label="Tipo de traspaso" value={mode} onChange={setMode} options={[{key:'normal',name:'Traspaso',icon:ArrowLeftRight},{key:'loan',name:'Préstamo',icon:Handshake}]}/>
    <div className="transfer-selects"><WalletSelect value={source?.id??''} label="Desde" wallets={choices} onChange={setFrom}/>
      <IconButton label="Intercambiar carteras" icon={ArrowDownUp} size={16} disabled={!target||isLoan&&!!source?.debt} onClick={swap}/>
      <WalletSelect value={target?.id??''} label="Hacia" wallets={targets} onChange={setTo}/>
    </div>
    {!target&&<Note tone="warn">{isLoan?'Solo se puede prestar a otra cartera sin deudas que no sea de efectivo.':'No hay otra cartera de destino activa.'}</Note>}
    <Amount big label="Importe" data-focus value={amount} onChange={e=>setAmount(e.target.value)}/>
    {isLoan&&<><Input label="Plazo en meses" value={months} type="number" min={1} max={36} step={1} required onChange={e=>setMonths(e.target.value)} hint="De 1 a 36 meses. Los préstamos pueden superar el objetivo de ahorro."/>
      {!error&&amount&&<Note tone="neutral">Cuota por nómina de {money(installment)}. La última se ajustará a la deuda pendiente.</Note>}</>}
    {error&&<Note tone="error">{error}</Note>}
    {extra&&extra.excess>0&&<Note tone="warn">Se supera el objetivo en {money(extra.excess)}. {extra.remainderId?'El exceso se dirige a '+walletName(b,extra.remainderId)+' hasta alcanzar su tope.':'El exceso queda en '+source.name+'.'}</Note>}
    {after.length>0&&<div className="inset"><h3>Saldos resultantes</h3>{after.map(w=><KV key={w.id} label={w.name}><small>{money(b.wallets.find(x=>x.id===w.id)!.balance)} → </small><Money cents={w.balance}/></KV>)}</div>}
  </Form>
}
