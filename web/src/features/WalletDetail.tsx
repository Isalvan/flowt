import {useState} from 'react'
import {remote} from '../data/aether/writes'
import {ArrowRightLeft,ArrowUpRight,Check,ChartNoAxesCombined,ChevronRight,ClipboardCheck,CreditCard,Handshake,History,Landmark,Link2,PenLine,PiggyBank,Plus,Repeat2,RotateCcw,ShieldCheck,Tag,Target,Trash2,Undo2} from 'lucide-react'
import {openDialog,closeDialog,commit,message,useBook,go,change,useApp} from '../store'
import {createMovement,editWallet,transferFunds} from '../actions'
import {active,bankWallets,ensure,matchesWallet,recentFirst,sum,toMoney,walletName} from '../domain/common'
import {associate} from '../domain/activity'
import {debtInfo,distributableWallets,retireWallet,retireImpact,reverseDebt,topUp,walletStatus} from '../domain/ledger'
import {Amount,Badge,Button,Empty,Form,IconButton,KV,LinkButton,Metric,Money,Note,Row,Segmented,Switch,confirmDialog} from '../ui/kit'
import {WalletSelect} from '../ui/fields'
import {Mark,shade} from '../ui/icons'
import {money,number,percent} from '../ui/format'
import {CompactMovement} from './ActivityRows'
import type {Wallet,Book} from '../domain/model'
import './wallets.css'

export function ruleLabel(w:Wallet){
  if(w.kind==='cash')return 'Dinero en metálico'
  const value=w.rule.type==='fixed'?money(w.rule.value)+(w.kind==='subscriptions'?' al mes':' por ingreso'):w.rule.type==='percent'?percent(w.rule.value/10000,2)+' de cada ingreso':''
  return [value,w.remainder?'Remanente':''].filter(Boolean).join(' + ')||'Sin aportación automática'
}
export function WalletProgress({w}:{w:Wallet}){
  const progress=walletStatus(w)
  if(!w.goal)return null
  return <div className="tight goal-progress" style={shade(w.color)}>
    <div className="spread"><small>Objetivo de {money(w.goal)}</small><strong>{progress.reached?'Conseguido':percent(progress.progress!,0)}</strong></div>
    <div className="progress-track" role="progressbar" aria-label={'Objetivo de '+w.name} aria-valuenow={Math.round(100*progress.progress!)} aria-valuemin={0} aria-valuemax={100}><i style={{width:100*progress.progress!+'%'}}/></div>
  </div>
}
function Retire({walletId}:{walletId:string}){
  const b=useBook()
  const w=b.wallets.find(w=>w.id===walletId)
  const [mode,setMode]=useState<'automatic'|'manual'>('automatic'),[amounts,setAmounts]=useState<Record<string,string>>({})
  const [assume,setAssume]=useState('')
  if(!w?.active)return <Note>Esta cartera ya no está disponible.</Note>
  const impact=retireImpact(b,walletId,assume)
  const targets=distributableWallets(b).filter(x=>x.id!==w.id)
  const manual=mode==='manual'?targets.filter(x=>amounts[x.id]?.trim()&&toMoney(amounts[x.id])!==0).map(x=>({walletId:x.id,amount:toMoney(amounts[x.id])})):undefined
  const difference=w.balance-sum(manual??[],x=>x.amount)
  const temp=structuredClone(b)
  const apply=(d:Book)=>retireWallet(d,walletId,manual,assume||undefined)
  let error=''
  try{apply(temp)}catch(e){error=message(e)}
  const deltas=temp.wallets.filter(x=>x.id!==walletId&&x.balance!==b.wallets.find(y=>y.id===x.id)?.balance)
  return <Form submit="Retirar cartera" variant="danger" disabled={!!error} onSubmit={async()=>{
    await commit(apply,'Cartera guardada en Inactivas',false,remote.retire(walletId,manual,assume||undefined));closeDialog(true)
  }}>
    <Note tone="neutral">Podrás restaurar «{w.name}» desde Inactivas. Sus movimientos se conservan. La redistribución del saldo y la deuda no se deshará al restaurarla.</Note>
    {w.balance>0&&<><Metric label="Saldo por redistribuir" value={<Money cents={w.balance}/>}/>
      <Segmented<'automatic'|'manual'> label="Distribuir el saldo" value={mode} onChange={setMode} options={[{key:'automatic',name:'Automáticamente'},{key:'manual',name:'Elegir importes'}]}/>
      {mode==='manual'&&<div className="flow">{targets.map(x=><Amount key={x.id} required={false} label={x.name} value={amounts[x.id]??''} onChange={e=>setAmounts({...amounts,[x.id]:e.target.value})}/>)}
        <KV label="Pendiente de asignar"><Money cents={difference} className={difference===0?'up':'down'}/></KV></div>}
    </>}
    {impact.debt&&<div className="flow">
      <WalletSelect label={'¿Quién asume la deuda de '+money(impact.debt.amount)+'?'} value={assume} wallets={targets.filter(x=>!x.debt||x.id===impact.debt?.lenderId||x.debt.lenderId===impact.debt?.lenderId)} onChange={setAssume}/>
      {impact.debtCancelledLoss>0&&<Note tone="warn">La prestamista original perderá {money(impact.debtCancelledLoss)}. La deuda se cancelará sin devolución.</Note>}
    </div>}
    {!error&&deltas.length>0&&<div className="inset"><h3>Saldos después del reparto</h3>{deltas.map(x=><KV key={x.id} label={x.name}><Money cents={x.balance}/></KV>)}</div>}
    {(impact.affectedCategoryIds.length+impact.affectedSubscriptionIds.length+impact.affectedMinimumWalletIds.length>0||impact.isReferenceWallet)&&<Note tone="warn">Se desvincularán las categorías, suscripciones y preferencias que hacen referencia a esta cartera.</Note>}
    {error&&<Note tone="warn">{error}</Note>}
  </Form>
}
export const retire=(w:Wallet)=>openDialog('Eliminar '+w.name,<Retire walletId={w.id}/>)
function TopUp({id}:{id:string}){
  const b=useBook()
  const temp=structuredClone(b)
  let error=''
  try{topUp(temp,id)}catch(e){error=message(e)}
  const w=b.wallets.find(w=>w.id===id)!,next=temp.wallets.find(w=>w.id===id)!
  return <Form submit="Cubrir diferencia" disabled={!!error} onSubmit={async()=>{await commit(book=>topUp(book,id),'Saldo mínimo recuperado',false,remote.topUp(id));closeDialog()}}>
    {error?<Note tone="warn">{error}</Note>:<><Metric label="Importe del préstamo" value={<Money cents={next.balance-w.balance}/>}/><div className="inset">
      <KV label="Prestamista">{walletName(b,next.debt?.lenderId)}</KV>
      <KV label={'Nuevo saldo de '+w.name}><Money cents={next.balance}/></KV>
      <KV label="Deuda total"><Money cents={next.debt!.amount}/></KV>
      <KV label="Devolución">{next.debt!.installment?money(next.debt!.installment!)+' por nómina':'Con futuras aportaciones'}</KV></div></>}
  </Form>
}
function LinkedCategories({w}:{w:Wallet}){
  const b=useBook()
  const cats=b.categories.filter(c=>c.kind!=='income')
  const [ids,set]=useState(cats.filter(c=>c.walletId===w.id).map(c=>c.id))
  return <Form onSubmit={async()=>{
    await commit(d=>{for(const c of cats){if(ids.includes(c.id))associate(d,c.id,w.id);else if(c.walletId===w.id)associate(d,c.id,undefined)}},'Asociaciones guardadas');closeDialog()
  }}>
    <p>Esta cartera se propondrá en las próximas revisiones. Los gastos anteriores no cambian.</p>
    <div className="list">{cats.map(c=><Row key={c.id} title={c.name} icon={<Mark size={32} color={c.color} icon={c.icon}/>} description={c.walletId&&c.walletId!==w.id?'Actualmente en '+walletName(b,c.walletId):undefined} tail={<input type="checkbox" aria-label={c.name} checked={ids.includes(c.id)} onChange={e=>set(e.target.checked?[...ids,c.id]:ids.filter(k=>k!==c.id))}/>}/>)}</div>
  </Form>
}
export default function WalletDetail({id}:{id:string}){
  const b=useBook()
  const w=b.wallets.find(x=>x.id===id)
  const debt=debtInfo(b,id)
  const cats=b.categories.filter(c=>c.walletId===id)
  const rows=b.movements.filter(m=>matchesWallet(m,id)).sort(recentFirst)
  if(!w||!w.active)return <Empty title="Cartera no disponible"/>
  return <div className="stack">
    <div className="spread"><div className="inline"><Mark icon={w.icon} color={w.color} size={49}/><Metric label="Saldo actual" value={<Money cents={w.balance}/>}/></div>
      <Button size="sm" icon={PenLine} onClick={()=>editWallet(w)}>Editar</Button></div>
    {w.goal&&<WalletProgress w={w}/>}
    <div className="inline wrap wallet-actions">
      {w.kind!=='subscriptions'&&<Button size="sm" icon={Plus} variant="soft" onClick={()=>createMovement({walletId:id})}>Movimiento</Button>}
      <Button icon={ArrowRightLeft} size="sm" onClick={()=>transferFunds(w.id)}>Traspasar</Button>
      {w.kind!=='cash'&&<Button icon={Handshake} size="sm" onClick={()=>transferFunds(w.id,true)}>Prestar</Button>}
    </div>
    <div className="inset">
      <KV label="Aportación">{ruleLabel(w)}</KV>
      {w.main&&<KV label="Uso">Principal para gastos</KV>}
      {w.kind==='bank'&&w.rule.type!=='none'&&<KV label="Prioridad">{w.priority}</KV>}
      {w.extra&&<KV label="Extra por nómina">{money(w.extra.amount)} · {w.extra.months.map(n=>['ene','feb','mar','abr','may','jun','jul','ago','sept','oct','nov','dic'][n-1]).join(', ')}</KV>}
      {w.cap&&<KV label="Tope">Activado</KV>}
      {w.minimum&&<><KV label="Saldo mínimo">{money(w.minimum.amount)}</KV><KV label="Prestamista">{w.minimum.lenderId?walletName(b,w.minimum.lenderId):'Remanente o principal'}</KV></>}
    </div>
    {w.minimum&&w.balance<w.minimum.amount&&<Button icon={ShieldCheck} onClick={()=>openDialog('Recuperar saldo mínimo',<TopUp id={id}/>)}>Cubrir {money(w.minimum.amount-w.balance)} con un préstamo</Button>}
    {debt&&<div className="inset flow"><h3>Deuda con {debt.lenderName}</h3>
      <KV label="Pendiente"><Money cents={debt.amount}/></KV>
      <small>{debt.installment?'Se devolverán '+money(debt.installment)+' por nómina.':'Se devolverá con las aportaciones a esta cartera.'}</small>
      <Button icon={Undo2} disabled={!debt.canReverse} onClick={()=>confirmDialog('¿Devolver la deuda pendiente?','Se devolverán '+money(debt.amount)+' a '+debt.lenderName+'. El saldo de '+w.name+' quedará en '+money(w.balance-debt.amount)+'.',()=>commit(book=>reverseDebt(book,id),'Deuda devuelta',false,remote.settleDebt(id)),'Devolver',false)}>Devolver ahora</Button>
    </div>}
    {w.kind==='bank'&&<Row title="Categorías asociadas" description={cats.map(c=>c.name).join(' · ')||'Ninguna'} icon={<Mark icon={Tag}/>} onClick={()=>openDialog('Categorías de '+w.name,<LinkedCategories w={w}/>)} arrow/>}
    {w.kind==='subscriptions'&&<LinkButton onClick={()=>go('suscripciones')}>Gestionar las cuotas que alimentan esta cartera</LinkButton>}
    <div className="flow"><div className="spread"><h3>Últimos movimientos</h3><LinkButton onClick={()=>go('movimientos',{cartera:id})}>Ver todos</LinkButton></div>
    <div className="list">{rows.slice(0,4).map(m=><CompactMovement key={m.id} movement={m}/>)}{!rows.length&&<small>Sin movimientos todavía.</small>}</div></div>
    {w.kind!=='subscriptions'&&<div><Button variant="danger-soft" size="sm" icon={Trash2} onClick={()=>retire(w)}>Eliminar cartera</Button></div>}
  </div>
}
