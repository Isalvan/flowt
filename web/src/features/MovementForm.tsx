import {useState} from 'react'
import {ArrowDownLeft,ArrowUpRight,ArrowDownToLine,Banknote,Check,CreditCard,ScanLine,Sparkles} from 'lucide-react'
import {scanTicket,type InitialMovement} from '../actions'
import {closeDialog,commit,useBook} from '../store'
import {Amount,Button,Form,Input,LinkButton,Note,Segmented,Switch} from '../ui/kit'
import {BankSelect,CategorySelect,DistributionView,WalletSelect} from '../ui/fields'
import {decimal,money,percent} from '../ui/format'
import {bankWallets,defaultWallet,ensure,isSalary,today,toMoney,uid,validDay} from '../domain/common'
import {distribute,postMovement,withdraw} from '../domain/ledger'
import {propose,mailDecision} from '../domain/activity'
import type {Kind,Movement,Distribution} from '../domain/model'

type Type=Kind|'withdrawal'
export default function MovementForm({initial}:{initial:InitialMovement}){
  const b=useBook()
  const mail=initial.mail,p=mail?.proposal
  const [type,setType]=useState<Type>(initial.withdrawal?'withdrawal':p?.kind??initial.kind??'expense')
  const [method,setMethod]=useState<'bank'|'cash'>(b.wallets.find(w=>w.id===initial.walletId)?.kind==='cash'?'cash':'bank')
  const [amount,setAmount]=useState(decimal(p?.amount??initial.amount)),[date,setDate]=useState(p?.date??initial.date??today())
  const [concept,setConcept]=useState(p?.concept??initial.concept??'')
  const [bank,setBank]=useState(p?.bank??b.banks[0]?.name??'')
  const [category,setCategory]=useState<string>()
  const [wallet,setWallet]=useState(initial.walletId)
  const [auto,setAuto]=useState(!initial.walletId&&!p?.walletId)
  const [confirm,setConfirm]=useState(!!mail&&!!p?.categoryId)
  const income=type==='income',withdrawal=type==='withdrawal'
  const kind=income?'income':'expense'
  const suggestion=withdrawal?undefined:propose(b,kind,concept,undefined,p?.categoryId)
  const catId=category??suggestion?.categoryId??''
  const cat=b.categories.find(c=>c.id===catId)
  const wallets=bankWallets(b)
  const associated=cat?.walletId&&wallets.some(w=>w.id===cat.walletId)?cat.walletId:undefined
  const preferred=wallet??(mail&&!income?associated??p?.walletId:p?.walletId)
  const bankId=preferred&&wallets.some(w=>w.id===preferred)?preferred:defaultWallet(b)?.id??''
  const target=method==='cash'||income&&auto?undefined:bankId
  const value=toMoney(amount)
  const base:Movement={kind,amount:value,date,concept,method,bank:method==='bank'?bank||undefined:undefined,walletId:target,
    categoryId:catId||undefined,confirmed:!!catId&&(category!==undefined||confirm),suggestion:category===undefined&&!confirm?suggestion:undefined,
    source:mail?'gmail':'manual',id:'',createdAt:''}
  const current=b.wallets.find(w=>w.id===bankId)
  const valid=value>0&&validDay(date)
  let preview:Distribution|undefined
  if(valid&&income&&auto&&method==='bank'){
    try{preview=distribute(b,value,date,isSalary(b,base))}catch{/* validación en envío */}
  }
  const submit=async()=>{
    ensure(Number.isSafeInteger(value)&&value>0,'Escribe un importe positivo con un máximo de dos decimales.')
    ensure(validDay(date),'Selecciona una fecha válida.')
    if(!withdrawal)ensure(concept.trim(),'Indica un concepto.')
    if(method==='bank'&&b.banks.length)ensure(bank,'Selecciona un banco.')
    await commit(book=>{
      if(withdrawal){withdraw(book,bankId,value,date,bank||undefined);return}
      const m={...base,id:uid(),createdAt:new Date().toISOString()}
      if(mail)mailDecision(book,mail.id,m)
      else postMovement(book,m)
    },mail?'Correo aprobado y movimiento registrado':withdrawal?'Efectivo retirado':income?'Ingreso registrado':'Gasto registrado')
    closeDialog(!!mail)
  }
  const choose=(t:Type)=>{setType(t);setCategory(undefined);setConfirm(false);if(t==='withdrawal')setMethod('bank')}
  return <Form submit={mail?'Aprobar correo':withdrawal?'Retirar efectivo':income?'Guardar ingreso':'Guardar gasto'} onSubmit={submit}>
    <Segmented<Type> label="Operación" value={type} onChange={choose} className="full" options={[
      {key:'expense',name:'Gasto',icon:ArrowUpRight},{key:'income',name:'Ingreso',icon:ArrowDownLeft},
      ...(!mail?[{key:'withdrawal' as const,name:'Retirada',icon:ArrowDownToLine}]:[])
    ]}/>
    <Amount label="Importe" big data-focus value={amount} onChange={e=>setAmount(e.target.value)}/>
    {!withdrawal&&<Input label="Concepto" required value={concept} placeholder={income?'Ej. Nómina de diciembre':'Ej. Compra semanal'} onChange={e=>{setConcept(e.target.value);if(category===undefined)setConfirm(false)}}/>}
    <div className="grid-2 keep"><Input type="date" required label="Fecha de operación" value={date} onChange={e=>setDate(e.target.value)}/>
      {!mail&&!withdrawal?<div className="field"><span className="field-label">Medio de pago</span><Segmented<'bank'|'cash'> value={method} label="Medio de pago" onChange={setMethod} className="pay-method" options={[{key:'bank',name:'Banco',icon:CreditCard},{key:'cash',name:'Efectivo',icon:Banknote}]}/></div>:
       <BankSelect value={bank} onChange={setBank}/>}
    </div>
    {!withdrawal&&<div className="tight">
      <CategorySelect kind={kind} value={catId} onChange={v=>{setCategory(v);setConfirm(true)}}/>
      {suggestion&&category===undefined&&<div className="suggestion-bar"><Sparkles size={16}/><small>{suggestion.reason} Confianza del {percent(suggestion.confidence,0)}.</small><Button variant="soft" icon={confirm?Check:undefined} size="sm" onClick={()=>setConfirm(!confirm)}>{confirm?'Confirmada':'Confirmar'}</Button></div>}
    </div>}
    {income&&method==='bank'&&<Switch checked={auto} label="Reparto automático" hint="Según las aportaciones y los límites de tus carteras." onChange={setAuto}/>}
    {method==='bank'?<div className={!mail&&!withdrawal&&(!income||!auto)?'grid-2':'flow'}>
      {!mail&&!withdrawal&&<BankSelect value={bank} onChange={setBank}/>}
      {(!income||!auto)&&<WalletSelect label={income?'Cartera de destino':withdrawal?'Cartera de origen':'Cartera'} value={bankId} onChange={setWallet} hint={mail&&associated===bankId?'Propuesta por la categoría asociada.':undefined}/>}
    </div>:<Note tone="neutral" icon={Banknote}>El importe se {income?'añadirá a':'descontará de'} la cartera de efectivo, sin asociarlo a un banco.</Note>}
    {!!preview&&<DistributionView value={preview}/>}
    {withdrawal&&<Note tone={current&&valid&&value>current.balance?'error':'neutral'}>{current&&valid&&value>current.balance?'El saldo de origen es insuficiente.':('Se mueve el mismo importe a Efectivo. No cuenta como gasto ni ingreso.'+(current&&valid?' Saldo de origen tras la retirada, '+money(current.balance-value)+'.':''))}</Note>}
    {!withdrawal&&!mail&&!income&&<LinkButton arrow={false} onClick={()=>{closeDialog();scanTicket()}}><ScanLine size={17}/>Escanear un ticket</LinkButton>}
  </Form>
}
