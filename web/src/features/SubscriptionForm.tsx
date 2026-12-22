import {useState} from 'react'
import {Users} from 'lucide-react'
import type {Subscription} from '../domain/model'
import {active,ensure,today,toMoney,uid,validDay} from '../domain/common'
import {acceptService,detectServices,monthly,nextUnpaid,saveSubscription} from '../domain/planning'
import {useBook,useApp,commit,closeDialog} from '../store'
import {CategorySelect,WalletSelect} from '../ui/fields'
import {Amount,Form,Input,KV,Note,Select,Switch} from '../ui/kit'
import {PrivateNotice} from '../ui/sections'
import {dateLabel,decimal,frequency,money} from '../ui/format'
import {ServiceMark} from '../ui/icons'

type Props={subscription?:Subscription;detected?:string}
export default function SubscriptionForm({subscription:s,detected}:Props){
  const b=useBook()
  const hidden=useApp().conceal
  const editing=!!s&&!detected
  const [name,setName]=useState(s?.name??''),[amount,setAmount]=useState(decimal(s?.amount))
  const [share,setShare]=useState(s?.own!==undefined),[own,setOwn]=useState(decimal(s?.own))
  const [start,setStart]=useState(s?.start??today())
  const [interval,setInterval]=useState<Subscription['interval']>(s?.interval??1)
  const [categoryId,setCat]=useState(s?.categoryId??''),[walletId,setWallet]=useState(s?.walletId??'')
  const [link,setLink]=useState(true)
  const [enabled,setEnabled]=useState(s?.active??true)
  const choices=active(b).filter(w=>w.kind!=='internal')
  const found=detected?detectServices(b).find(d=>d.key===detected):undefined
  const total=toMoney(amount),personal=share?toMoney(own):total
  const valid=total>0&&personal>=0&&personal<=total
  const sub:Subscription={id:editing?s.id:'',name,amount:total,interval,categoryId,start,walletId:walletId||undefined,own:share?personal:undefined,active:enabled,cancelOn:s?.cancelOn}
  const due=validDay(start)&&nextUnpaid(b,sub)
  const auto=!walletId||choices.find(w=>w.id===walletId)?.kind==='subscriptions'
  if(hidden)return <PrivateNotice/>
  return <Form submit={editing?'Guardar cambios':'Crear suscripción'} onSubmit={async()=>{
    ensure(name.trim(),'Escribe el nombre del servicio.')
    ensure(total>0,'Escribe una cuota positiva con un máximo de dos decimales.')
    ensure(valid,'Tu parte debe estar entre cero y la cuota completa.')
    ensure(!walletId||choices.some(w=>w.id===walletId),'Selecciona una cartera disponible.')
    const entry={...sub,id:sub.id||uid()}
    await commit(book=>{
      if(editing)ensure(book.subscriptions.some(x=>x.id===entry.id),'La suscripción ya no existe.')
      if(detected)acceptService(book,detected,entry,link)
      else saveSubscription(book,entry)
    },editing?'Suscripción actualizada':'Suscripción creada')
    closeDialog()
  }}>
    <div className="inline" style={{alignItems:'flex-end'}}><ServiceMark name={name} icon="Repeat" size={44}/><Input label="Nombre del servicio" placeholder="Ej. Club de lectura" className="flex-1" required data-focus value={name} onChange={e=>setName(e.target.value)}/></div>
    <div className="grid-2 keep"><Amount label="Cuota completa" value={amount} onChange={e=>setAmount(e.target.value)}/><Select label="Frecuencia" value={interval} onChange={e=>setInterval(+e.target.value as Subscription['interval'])}>{[1,3,6,12].map(i=><option key={i} value={i}>{frequency(i)}</option>)}</Select></div>
    <Switch label="Compartida" hint="Resta la parte que te devuelven otras personas." checked={share} onChange={setShare}/>
    {share&&<div className="inset flow"><Amount label="Tu parte por cobro" value={own} onChange={e=>setOwn(e.target.value)}/>
      {valid?<KV label="A recuperar por cobro">{money(total-personal)}</KV>:own&&<Note tone="warn">Tu parte puede ir de 0 € al importe completo.</Note>}
    </div>}
    <Input type="date" label="Primer o próximo cobro" required value={start} onChange={e=>setStart(e.target.value)} hint={due?'Próxima cuota el '+dateLabel(due,'full')+'.':undefined}/>
    <CategorySelect required kind="expense" blank="Elige una categoría" value={categoryId} onChange={setCat}/>
    <WalletSelect blank="Reserva automática" value={walletId} onChange={setWallet} wallets={choices} showBalance={false} hint={valid&&auto&&enabled?'La cartera de suscripciones reservará '+money(monthly(sub,true))+' al mes para este servicio.':undefined}/>
    {found&&<Switch label={'Vincular los '+found.months.length+' cargos detectados'} checked={link} onChange={setLink} hint="Se identificarán como cuotas de esta suscripción sin volver a descontar dinero."/>}
    {s?.cancelOn?<Note tone="warn">La baja seguirá programada para el {dateLabel(s.cancelOn,'full')}. Puedes deshacerla en el detalle.</Note>:<Switch label="Suscripción activa" checked={enabled} onChange={setEnabled}/>}
  </Form>
}
