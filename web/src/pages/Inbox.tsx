import {useMemo,useState} from 'react'
import {Check,CheckCheck,ChevronRight,CopyCheck,EyeOff,Inbox as InboxIcon,Link2,Mail,MailCheck,ShieldCheck,Tags} from 'lucide-react'
import {createMovement,viewMail,viewMovement} from '../actions'
import {go,change,useBook,useApp,useHistory} from '../store'
import {hasReviews} from '../data/service'
import type {Mail as MailData,Movement} from '../domain/model'
import {catName,recentFirst,signed,net} from '../domain/common'
import {duplicates,suggestions,pendingCategories,dismissDuplicate,dismissPair} from '../domain/reviews'
import {Badge,Button,Empty,HistoryError,LinkButton,Money,Note,Panel,Row} from '../ui/kit'
import {Mark} from '../ui/icons'
import {Paginator,Sections, type Section} from '../ui/sections'
import {dateLabel,dateTime,money,readable} from '../ui/format'
import {MovementIcon} from '../features/ActivityRows'
import {chooseCategory} from '../features/MovementDetail'
import {acceptMatch,compensate} from '../features/Compensate'
import {Revisions} from '../features/Revisions'
import './inbox.css'

function MailList({mails,processed=false}:{mails:MailData[];processed?:boolean}){
  const [page,set]=useState(0)
  const hidden=useApp().conceal
  const size=10
  const shown=Math.min(page,Math.max(0,Math.ceil(mails.length/size)-1))
  return <Panel className="mail-list" title={processed?'Últimos correos procesados':'Correos por revisar'}
    subtitle={processed?'Los 50 avisos más recientes con movimientos automáticos o aprobados a mano.':'Comprueba los datos que faltan antes de guardar cada movimiento.'}
    action={<Badge tone={processed?'':'info'}>{mails.length}</Badge>}>
    {mails.length?<div className="list">{mails.slice(shown*size,(shown+1)*size).map(m=>{
      const bank=m.proposal.bank||m.sender.split('<')[0]
      return <button key={m.id} type="button" className="mail-preview" onClick={()=>viewMail(m)}>
        <Mark icon={processed?MailCheck:Mail} color={processed?'#738993':'#4060de'} size={43}/>
        <span className="mail-copy">
          <span className="spread"><strong>{bank}</strong><small>{dateTime(m.at)}</small></span>
          <span>{hidden?'Aviso bancario':m.subject}</span>
          <small className="excerpt">{hidden?'Contenido oculto':m.body.replace(/\s+/g,' ').slice(0,230)||'Contenido disponible en el correo original'}</small>
          {processed?<span className="inline wrap"><Badge tone={m.status==='approved'?'positive':''}>{m.status==='approved'?'Aprobado a mano':'Automático'}</Badge><small>{readable(m.movementIds.length,'movimiento')}</small></span>:<span className="reason">{hidden?'Necesita tu revisión':m.reason}</span>}
        </span>
        <span className="mail-amount"><Money cents={signed(m.proposal)} sign className={m.proposal.kind==='income'?'up':''}/><ChevronRight size={17}/></span>
      </button>
    })}</div>:<Empty icon={processed?Mail:CheckCheck} title={processed?'No hay correos procesados':'Todo al día'} hint={processed?'Los avisos de tu banco se guardarán aquí al procesarse.':'No tienes avisos bancarios pendientes de revisión.'}>{!processed&&<LinkButton onClick={()=>go('bandeja',{tab:'procesados'})}>Ver procesados</LinkButton>}</Empty>}
    <Paginator total={mails.length} size={size} page={shown} onChange={v=>{set(v);window.scrollTo(0,0)}}/>
  </Panel>
}
function Compare({m}:{m:Movement}){
  return <Row icon={<MovementIcon movement={m} size={35}/>} title={m.concept} description={[dateLabel(m.date,'long'),m.time,m.bank].filter(Boolean).join(' · ')} tail={<Money cents={signed(m)} className={m.kind==='income'?'up':''} sign/>} arrow onClick={()=>viewMovement(m)}/>
}
function getPending(b:ReturnType<typeof useBook>){
  const cats=pendingCategories(b).sort(recentFirst)
  const pairs=suggestions(b),same=duplicates(b)
  return {cats,pairs,same,count:cats.length+pairs.length+same.length}
}
function Pending({items}:{items:ReturnType<typeof getPending>}){
  const b=useBook()
  const {cats,pairs,same,count}=items
  const [limit,set]=useState(10)
  if(!count)return <Panel><Empty icon={CheckCheck} title="Todo al día" hint="Aquí verás movimientos con la categoría pendiente, posibles reembolsos y cargos duplicados."/></Panel>
  return <div className="review-grid">
    {pairs.length>0&&<Panel title={<span className="inline"><Link2 size={19} className="accent"/>Posibles reembolsos</span>} action={<Badge>{pairs.length}</Badge>}>
      <div className="list">{pairs.map(x=><div key={x.key} className="review-item flow">
        <small>{x.reason}</small><div className="inset"><Compare m={x.expense}/><Compare m={x.income}/></div>
        <div className="spread wrap"><span className="small">Gasto neto tras vincular</span><strong><Money cents={net(b,x.expense)-x.amount}/></strong></div>
        <div className="inline wrap"><Button size="sm" variant="primary" icon={Check} onClick={()=>change(d=>acceptMatch(d,x),'Compensación aplicada')}>Vincular {money(x.amount)}</Button>
          <Button size="sm" onClick={()=>compensate(x.expense,x)}>Editar reparto</Button>
          <Button size="sm" variant="ghost" onClick={()=>change(d=>dismissPair(d,x.expense.id,x.income.id),'Propuesta descartada')}>Descartar</Button>
        </div>
      </div>)}</div>
    </Panel>}
    {same.length>0&&<Panel title={<span className="inline"><CopyCheck size={19} className="warning"/>Posibles duplicados</span>} action={<Badge>{same.length}</Badge>}>
      <div className="list">{same.map(x=><div key={x.key} className="review-item flow">
        <small>{x.minutes===undefined?'El mismo día, sin hora exacta':x.minutes===0?'A la misma hora':readable(x.minutes,'minuto')+' de diferencia'} · Mismo importe y concepto</small>
        <div className="inset"><Compare m={x.a}/><Compare m={x.b}/></div>
        <small>Abre cada cargo para revisarlo. Descartar el aviso conserva ambos.</small>
        <div><Button size="sm" onClick={()=>change(d=>dismissDuplicate(d,x.a.id,x.b.id),'Aviso descartado. Se conservan ambos cargos.')}>Descartar aviso</Button></div>
      </div>)}</div>
    </Panel>}
    {cats.length>0&&<Panel className="categories-review" title={<span className="inline"><Tags size={18} className="accent"/>Categorías pendientes</span>} action={<Badge>{cats.length}</Badge>}>
      <div className="list">{cats.slice(0,limit).map(m=><Row key={m.id} icon={<MovementIcon movement={m}/>} title={m.concept} description={[dateLabel(m.date,'long'),m.categoryId?'Propuesta · '+catName(b,m.categoryId):'Sin categoría'].join(' · ')} tail={<><Money cents={signed(m)} sign/><small className="accent">Clasificar</small></>} onClick={()=>chooseCategory(m)} arrow/>)}</div>
      {cats.length>limit&&<div className="panel-footer"><Button onClick={()=>set(limit+10)}>Mostrar más</Button></div>}
    </Panel>}
  </div>
}
export default function Inbox(){
  const b=useBook(),{query}=useApp()
  const history=useHistory()
  const pending=useMemo(()=>getPending(b),[b])
  const mails=b.mail.filter(m=>m.status==='pending').sort((a,b)=>b.at.localeCompare(a.at))
  const processed=b.mail.filter(m=>m.status==='approved'||m.status==='automatic').sort((a,b)=>(b.processedAt||b.at).localeCompare(a.processedAt||a.at)).slice(0,50)
  const tabs:Section[]=[
    {key:'correos',label:'Correos',icon:Mail,count:mails.length},
    {key:'revisar',label:'Movimientos',icon:InboxIcon,count:pending.count},
    {key:'procesados',label:'Procesados',icon:MailCheck},
  ]
  if(hasReviews)tabs.push({key:'automaticas',label:'Revisiones automáticas',compact:'Revisiones',icon:ShieldCheck,count:b.revisions.filter(x=>x.issue&&!x.answer).length})
  const tab=tabs.find(x=>x.key===query.get('tab'))?.key??'correos'
  return <div className="stack inbox-page">
    <Sections items={tabs} selected={tab} label="Bandeja"/>
    {history==='error'&&<HistoryError partial/>}
    {tab==='revisar'?<Pending items={pending}/>:tab==='automaticas'?<Revisions/>:<MailList key={tab} processed={tab==='procesados'} mails={tab==='procesados'?processed:mails}/>}
  </div>
}
