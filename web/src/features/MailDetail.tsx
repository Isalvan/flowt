import {useState,useMemo} from 'react'
import DOMPurify from 'dompurify'
import {ArrowRight,FileText,MailCheck,MailOpen,ShieldCheck,Trash2} from 'lucide-react'
import {closeDialog,commit,useApp,useBook} from '../store'
import {mailDecision} from '../domain/activity'
import {bankWallets,defaultWallet,signed,walletName} from '../domain/common'
import {createMovement} from '../actions'
import {Badge,Button,Empty,Note,Row,Segmented,confirmDialog} from '../ui/kit'
import {Mark} from '../ui/icons'
import {PrivateNotice} from '../ui/sections'
import {dateLabel,dateTime,money} from '../ui/format'
import {CompactMovement} from './ActivityRows'
import type {Mail} from '../domain/model'

function RestrictedMessage({html}:{html:string}){
  const dark=useApp().theme==='dark'
  const doc=useMemo(()=>{
    const clean=DOMPurify.sanitize(html,{
      ALLOWED_TAGS:['article','section','header','footer','main','aside','div','strong','em','i','b','u','s','br','p','span','small','table','caption','thead','tbody','tfoot','tr','td','th','h1','h2','h3','h4','h5','h6','blockquote','ul','ol','li','pre','code','hr','center'],
      ALLOWED_ATTR:['colspan','rowspan','align','dir','lang'],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false,
    })
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><style>html{color-scheme:${dark?'dark':'light'}}body{font:14px/1.5 system-ui;color:${dark?'#edf4ff':'#11244a'};background:${dark?'#111c31':'#fff'};padding:16px;margin:0;overflow-wrap:anywhere}article>strong{color:${dark?'#90afff':'#3155df'}}h1,h2,h3{letter-spacing:-.03em}p:last-child{margin-bottom:0}table{width:100%;border-collapse:collapse}pre{white-space:pre-wrap}td,th{padding:3px}</style></head><body>${clean}</body></html>`
  },[dark,html])
  return <iframe referrerPolicy="no-referrer" sandbox="" srcDoc={doc} title="Correo original con contenido externo bloqueado" style={{width:'100%',height:245,border:'1px solid var(--line)',borderRadius:13}}/>
}
function Proposal({mail}:{mail:Mail}){
  const b=useBook()
  const p=mail.proposal
  const category=b.categories.find(c=>c.id===p.categoryId)
  const candidate=p.kind==='expense'?category?.walletId??p.walletId:p.walletId
  const dest=p.kind==='income'&&!p.walletId?'Reparto automático':bankWallets(b).find(w=>w.id===candidate)?.name??defaultWallet(b)?.name??'Selecciona una cartera'
  return <div className="tight">
    <h3>Movimiento propuesto</h3>
    <Row icon={<Mark icon={category?.icon??MailOpen} color={category?.color}/>} title={p.concept||'Concepto pendiente'} description={[p.kind==='expense'?'Gasto':'Ingreso',dateLabel(p.date,'long'),dest].join(' · ')} tail={<strong>{p.amount?money(signed(p),true):'Sin importe'}</strong>}/>
    <Note tone="warn">{mail.reason}</Note>
    <div className="form-actions">
      <Button variant="danger-soft" icon={Trash2} onClick={()=>confirmDialog('¿Descartar este correo?','Se retirará de pendientes sin crear ningún movimiento. El mensaje de Gmail se conservará.',async()=>{await commit(book=>mailDecision(book,mail.id),'Correo descartado');closeDialog()},'Descartar')}>Descartar</Button>
      <Button variant="primary" onClick={()=>createMovement({mail})}>Revisar datos <ArrowRight size={16}/></Button>
    </div>
  </div>
}
export default function MailDetail({id}:{id:string}){
  const b=useBook()
  const hidden=useApp().conceal
  const mail=b.mail.find(x=>x.id===id)
  const [mode,setMode]=useState<'text'|'html'>('text')
  if(!mail||mail.status==='dismissed')return <Empty title="El aviso ya se ha resuelto" icon={MailCheck} hint="Este correo ya no está en la bandeja."/>
  if(hidden)return <PrivateNotice hint="El contenido del correo puede incluir información sobre el saldo y el importe de la operación."/>
  const linked=b.movements.filter(m=>mail.movementIds.includes(m.id))
  return <div className="stack">
    <div className="tight"><div className="spread wrap"><h3>{mail.subject}</h3><small>{dateTime(mail.at)}</small></div><small>{mail.sender}</small></div>
    <div className="tight">
      {mail.html&&<div className="spread wrap"><Segmented<'text'|'html'> label="Formato del correo" value={mode} onChange={setMode} options={[{key:'text',name:'Texto',icon:FileText},{key:'html',name:'Original',icon:MailOpen}]}/><small className="inline"><ShieldCheck size={16}/>Contenido externo bloqueado</small></div>}
      {mode==='html'&&mail.html?<RestrictedMessage html={mail.html}/>:<div className="inset body-copy" style={{whiteSpace:'pre-wrap',maxHeight:280,overflow:'auto'}}>{mail.body||'Texto no disponible.'}</div>}
    </div>
    {mail.status==='pending'?<Proposal mail={mail}/>:<div className="flow">
      <div className="spread wrap"><h3>Movimientos generados</h3><Badge tone="positive">{mail.status==='approved'?'Aprobado a mano':'Automático'}</Badge></div>
      {mail.processedAt&&<small>Procesado el {dateTime(mail.processedAt)}</small>}
      {linked.length?<div className="list">{linked.map(m=><CompactMovement movement={m} key={m.id}/>)}</div>:<Note tone="neutral">El movimiento ya no está disponible.</Note>}
    </div>}
  </div>
}
