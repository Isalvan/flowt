import {useReceipt} from './useReceipt'
import {RentaPicker} from './Renta'
import {remote} from '../data/aether/writes'
import {useState} from 'react'
import {ArrowLeftRight,Check,ChevronRight,Clock3,ExternalLink,Link2,Mail,PenLine,ReceiptText,Repeat,ScanLine,Sparkles,Tag,Trash2,Undo2,Wallet} from 'lucide-react'
import {closeDialog,commit,change,openDialog,useApp,useBook} from '../store'
import {createCategory,scanTicket,viewMail,viewMovement,viewSubscription} from '../actions'
import {active,bankWallets,catName,ensure,linked,net,norm,signed,walletName} from '../domain/common'
import {removeMovement,reassignExpense,distributableWallets} from '../domain/ledger'
import {associate,classify,propose,rename} from '../domain/activity'
import {setCompensations} from '../domain/reviews'
import {contextFor} from '../domain/insights'
import {ticketDifference,ticketPayments,ticketText} from '../domain/tickets'
import {Badge,Button,Empty,Form,IconButton,Input,KV,LinkButton,Metric,Money,Note,Row,Select,ShareButtons,Switch,confirmDialog} from '../ui/kit'
import {CategorySelect,DistributionView,WalletSelect} from '../ui/fields'
import {dateLabel,money,percent,timeLabel} from '../ui/format'
import {Mark} from '../ui/icons'
import type {Movement} from '../domain/model'
import {CompactMovement,MovementIcon,sourceLabel,typeName} from './ActivityRows'
import {compensate} from './Compensate'
import {Conversion} from './Conversion'

function Rename({m}:{m:Movement}){
  const [text,set]=useState(m.concept)
  return <Form onSubmit={async()=>{await commit(b=>rename(b,m.id,text),'Concepto actualizado');closeDialog()}}>
    <Input label="Concepto" required data-focus value={text} onChange={e=>set(e.target.value)}/>
    <small>Se conservará el concepto original «{m.originalConcept??m.concept}».</small>
  </Form>
}
export function Classification({m}:{m:Movement}){
  const b=useBook()
  const suggested=propose(b,m.kind,m.concept,m.merchant)
  const [id,setId]=useState(m.categoryId??suggested?.categoryId??'')
  const [saveAssociation,setSaveAssociation]=useState(false)
  const [wallet,setWallet]=useState(m.walletId??'')
  const cat=b.categories.find(c=>c.id===id)
  const suggestion=id===m.categoryId?m.suggestion:id===suggested?.categoryId?suggested:undefined
  return <Form submit="Confirmar categoría" onSubmit={async()=>{
    await commit(book=>{
      classify(book,m.id,id)
      if(saveAssociation)associate(book,id,wallet||undefined)
    },'Categoría confirmada')
    closeDialog()
  }}>
    <div className="inline"><MovementIcon movement={m}/><strong>{m.concept}</strong></div>
    <CategorySelect value={id} onChange={id=>{setId(id);setSaveAssociation(false)}} kind={m.kind} required blank="Elige una categoría"/>
    {suggestion&&<Note icon={Sparkles} tone="neutral">{suggestion.reason} Confianza del {percent(suggestion.confidence,0)}.</Note>}
    {m.kind==='expense'&&cat&&<>
      <Switch label="Asociar una cartera a esta categoría" checked={saveAssociation} onChange={v=>{setSaveAssociation(v);if(v)setWallet(cat.walletId??(bankWallets(b).some(w=>w.id===m.walletId)?m.walletId!:'') )}} hint={cat.walletId?'Cartera actual, '+walletName(b,cat.walletId):'Se propondrá al revisar nuevos gastos. No cambia gastos anteriores.'}/>
      {saveAssociation&&<WalletSelect value={wallet} onChange={setWallet} blank="Sin asociación" showBalance={false}/>}
    </>}
  </Form>
}
export const chooseCategory=(m:Movement)=>openDialog('Clasificar movimiento',<Classification m={m}/>)
function Reassign({m}:{m:Movement}){
  const b=useBook()
  const choices=distributableWallets(b).filter(w=>w.id!==m.walletId)
  const [id,setId]=useState(choices[0]?.id??'')
  const src=b.wallets.find(w=>w.id===m.walletId),dst=choices.find(w=>w.id===id)
  return <Form submit="Reasignar gasto" disabled={!dst||!src?.active} onSubmit={async()=>{
    await commit(book=>reassignExpense(book,m.id,id),'Gasto reasignado',false,remote.reassign(m.id,id));closeDialog()
  }}>
    <WalletSelect label="Nueva cartera" wallets={choices} value={id} onChange={setId}/>
    {!src?.active?<Note tone="error">Restaura la cartera anterior para poder devolverle el importe.</Note>:!dst?<Note>No hay otra cartera disponible.</Note>:
    <div className="inset">
      <KV label={src.name}><small>{money(src.balance)} → </small><Money cents={src.balance+m.amount}/></KV>
      <KV label={dst.name}><small>{money(dst.balance)} → </small><Money cents={dst.balance-m.amount}/></KV>
    </div>}
  </Form>
}
export function TicketDetail({id}:{id:string}){
  const b=useBook()
  const m=b.movements.find(m=>m.id===id),t=m?.ticket
  if(!m||!t)return <Empty title="El ticket ya no está disponible"/>
  const paid=ticketPayments(b,id)
  const amount=(value:number)=>t.currency==='EUR'?money(value):money(value).replace('€',t.currency)
  return <div className="stack">
    <div className="receipt"><div className="center tight"><ReceiptText size={28}/><h2>{t.merchant}</h2><small>{dateLabel(t.date,'long')}</small></div>
      {t.lines.map((l,i)=><KV key={i} label={<>{l.description}{paid.length>0&&<small>{l.people.join(', ')||'Entre todos'}</small>}</>}>{amount(l.amount)}</KV>)}
      {ticketDifference(t).difference!==0&&t.lines.length>0&&<KV label={paid.length?'Ajuste proporcional':'Diferencia con las líneas'}>{amount(ticketDifference(t).difference)}</KV>}
      <KV label="Total">{amount(t.total)}</KV>
    </div>
    {paid.length>0&&<div className="flow"><h3>Reparto</h3><div className="list">{paid.map((x,i)=><Row key={x.name} title={x.name} description={i===0?'Mi parte':x.paid>=x.amount?'Recibido':x.paid?amount(x.paid)+' recibidos · '+amount(x.pending)+' pendientes':'Pendiente de cobro'} icon={<span className="avatar">{x.name.slice(0,1)}</span>} tail={<strong>{amount(x.amount)}</strong>}/>)}</div>
    <Button icon={Link2} onClick={()=>compensate(m)}>Vincular pagos recibidos</Button><ShareButtons text={ticketText(t)} title={'Reparto · '+t.merchant}/></div>}
  </div>
}
export const showTicket=(id:string)=>openDialog('Detalle del ticket',<TicketDetail id={id}/>)
export default function MovementDetail({id}:{id:string}){
  const receipt=useReceipt()
  const {conceal}=useApp()
  const b=useBook()
  const m=b.movements.find(m=>m.id===id)
  if(!m)return <Empty title="Esta operación ya no está disponible" hint="Puede haberse eliminado en otra sesión."/>
  const c=b.categories.find(c=>c.id===m.categoryId)
  const links=linked(b,id)
  const original=m.amount,n=net(b,m)
  const {proportion,hours}=contextFor(b,m)
  const mail=b.mail.find(e=>e.id===m.gmailId)
  const sub=b.subscriptions.find(s=>s.id===m.subscriptionId)
  const gmail=m.gmailId&&/^[a-f0-9]{10,32}$/i.test(m.gmailId)?'https://mail.google.com/mail/u/0/#all/'+m.gmailId:undefined
  const canMove=!m.internal&&m.kind==='expense'&&m.method==='bank'
  const suggestion=m.suggestion??(!m.confirmed?propose(b,m.kind,m.concept,m.merchant,m.categoryId):undefined)
  const remove=()=>confirmDialog('¿Eliminar este movimiento?',<>
    <strong>{m.concept} · {money(original)}</strong><p>{m.internal==='withdrawal'?'Se revertirán juntos el cargo bancario y la entrada en efectivo.':m.distribution?'Se revertirá el reparto guardado y se restaurarán las deudas amortizadas.':'Se deshará su efecto sobre el saldo.'}</p>{links.length>0&&<p>Se retirarán también sus compensaciones.</p>}</>,async()=>{
    await commit(book=>removeMovement(book,id),'Movimiento eliminado');closeDialog()
  })
  return <div className="flow detail-view" ref={receipt}>
    <div className="movement-intro"><MovementIcon movement={m} size={53}/><div className="inline"><h2>{m.concept}</h2><IconButton icon={PenLine} label="Editar concepto" size={16} onClick={()=>openDialog('Editar concepto',<Rename m={m}/>)}/></div>
      <small>{dateLabel(m.date,'full')}{m.time?' · '+m.time:''}</small>
      <strong><Money cents={signed(m,n)} sign className={m.kind==='income'&&!m.internal?'up':''}/></strong>
      {n!==original&&<small>Original {money(original)} · Compensado {money(original-n)}</small>}
    </div>
    {!conceal&&(hours||proportion)&&<div className="inline wrap contextual">{hours&&<Badge><Clock3 size={14}/>{timeLabel(hours)} de trabajo</Badge>}{proportion&&<Badge>{percent(proportion)} del presupuesto de {walletName(b,m.walletId)}</Badge>}</div>}
    {!m.internal&&<div className="tight">
      <Row icon={<Mark icon={c?.icon??Tag} color={c?.color} size={36}/>} title={catName(b,m.categoryId)} description={m.confirmed&&c?'Categoría confirmada':c?'Categoría propuesta':'Sin confirmar'} arrow onClick={()=>chooseCategory(m)}/>
      {!m.confirmed&&suggestion&&<Note tone="neutral" icon={Sparkles} action={m.categoryId?<Button variant="soft" size="sm" onClick={()=>change(book=>classify(book,id,m.categoryId!),'Categoría confirmada')}>Confirmar</Button>:undefined}>{suggestion.reason} Confianza del {percent(suggestion.confidence,0)}.</Note>}
    </div>}
    <div className="inset">
      <KV label="Operación">{typeName(m)} · {sourceLabel(m)}</KV>
      {m.originalConcept&&<KV label="Concepto original">{m.originalConcept}</KV>}
      <KV label="Medio de pago">{m.method==='cash'?'Efectivo':m.bank??'Banco sin asignar'}</KV>
      <KV label="Cartera">{canMove?<LinkButton onClick={()=>openDialog('Reasignar gasto',<Reassign m={m}/>)} arrow={false}>{walletName(b,m.walletId)} <PenLine size={14}/></LinkButton>:(m.distribution?.allocations.some(a=>a.reason==='explicit')?'Reparto personalizado':walletName(b,m.walletId))}</KV>
      <KV label="Importe original"><Money cents={m.amount}/></KV>
      <KV label="Importe neto"><Money cents={n}/></KV>
    </div>
    <RentaPicker m={m}/>
    {m.distribution&&<DistributionView value={m.distribution} title="Reparto registrado"/>}
    {m.pairId&&<Button icon={ArrowLeftRight} onClick={()=>viewMovement(m.pairId!)}>Ver apunte vinculado</Button>}
    {m.ticket&&<Row icon={<Mark icon={ReceiptText}/>} title="Ver ticket" description={m.ticket.people.length?'Repartido entre '+m.ticket.people.length+' personas':m.ticket.merchant} arrow onClick={()=>showTicket(id)}/>}
    {sub&&<Row icon={<Mark icon={Repeat}/>} title={sub.name} description="Suscripción asociada" arrow onClick={()=>viewSubscription(sub)}/>}
    {!m.internal&&<>
      <div className="spread wrap"><h3>Compensaciones</h3><LinkButton arrow={false} onClick={()=>compensate(m)}>{links.length?'Editar vínculos':m.kind==='expense'?'Vincular ingresos':'Repartir entre gastos'}</LinkButton></div>
      {links.length?<div className="list">{links.map(link=>{
        const target=b.movements.find(x=>x.id===(link.incomeId===m.id?link.expenseId:link.incomeId))
        return target&&<CompactMovement key={link.id} movement={target} tail={<Money cents={link.amount}/>}/>
      })}<Button size="sm" variant="ghost" icon={Undo2} onClick={()=>confirmDialog('¿Deshacer las compensaciones?','Se recalcularán los importes netos de las operaciones vinculadas.',()=>commit(d=>setCompensations(d,id,[]),'Compensaciones retiradas'),'Deshacer')}>Deshacer vínculos</Button></div>:<small>Sin operaciones vinculadas. Puedes asignar pagos completos o parciales.</small>}
    </>}
    {mail||gmail?<div className="inline wrap">{mail&&<Button size="sm" icon={Mail} onClick={()=>viewMail(mail)}>Ver correo</Button>}{gmail&&<a href={gmail} target="_blank" rel="noreferrer" className="text-link">Abrir en Gmail <ExternalLink size={14}/></a>}</div>:null}
    <hr/><div className="spread wrap">{!m.internal&&<Button size="sm" variant="secondary" icon={ArrowLeftRight} onClick={()=>openDialog('Convertir en '+(m.kind==='income'?'gasto':'ingreso'),<Conversion id={id}/>)}>Convertir en {m.kind==='income'?'gasto':'ingreso'}</Button>}
      <Button variant="danger-soft" size="sm" className="right" icon={Trash2} onClick={remove}>Eliminar</Button>
    </div>
  </div>
}
