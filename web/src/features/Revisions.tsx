import {useRef,useState} from 'react'
import {ArrowRight,ChevronDown,MessageCircleQuestion,Send,Undo2} from 'lucide-react'
import type {ChangeSet,Revision} from '../domain/model'
import {catName,ensure,walletName} from '../domain/common'
import {viewMovement} from '../actions'
import {closeDialog,commit,getState,openDialog,useApp,useBook} from '../store'
import {undoRevision} from '../domain/activity'
import {Badge,Button,Empty,Field,Form,LinkButton,Note,Panel,Row,confirmDialog} from '../ui/kit'
import {Mark} from '../ui/icons'
import {dateTime} from '../ui/format'
import {Paginator,PrivateNotice} from '../ui/sections'
function Reply({r}:{r:Revision}){
  const [text,set]=useState('')
  return <Form submit="Enviar respuesta" icon={Send} onSubmit={async()=>{
    const reply=text.trim()
    ensure(reply&&text.length<=3000,'Escribe una respuesta de 1 a 3.000 caracteres.')
    await commit(b=>{
      const issue=b.revisions.find(x=>x.id===r.id)
      ensure(issue?.issue&&!issue.answer,'Esta pregunta ya se ha resuelto.')
      issue.answer=reply
    })
    ensure(getState().data?.book.revisions.some(x=>x.id===r.id&&x.answer?.trim()),'La pregunta sigue pendiente. Vuelve a enviar tu respuesta.')
    closeDialog()
  }}>
    <Note icon={MessageCircleQuestion}>{r.issue}</Note>
    <Field label="Tu respuesta" hint={text.length.toLocaleString('es-ES')+' / 3.000 caracteres'}><textarea data-focus required value={text} onChange={e=>set(e.target.value)} maxLength={3000} rows={5}/></Field>
  </Form>
}
function RevisionLine({r,first}:{r:Revision;first:boolean}){
  const b=useBook()
  const m=b.movements.find(m=>m.id===r.movementId)
  const fields:[string,(s:ChangeSet)=>string][]=[
    ['Concepto',s=>s.concept],
    ['Categoría',s=>catName(b,s.categoryId)+(s.categoryId&&!s.confirmed?' · propuesta':'')],
    ['Cartera',s=>walletName(b,s.walletId)],
    ['Suscripción',s=>s.subscriptionId?b.subscriptions.find(x=>x.id===s.subscriptionId)?.name??'Retirada':'Ninguna']
  ]
  const [open,setOpen]=useState(first)
  return <div className="revision-row">
    <button className="revision-head" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>
      <span className="flex-1"><strong>{r.after?.concept??r.reason}</strong><small>{dateTime(r.at)}{r.after?' · '+r.reason:''}</small></span>
      {r.failed?<Badge tone="warn">Con error</Badge>:r.undone?<Badge>Deshecha</Badge>:r.answer?<Badge tone="positive">Resuelta</Badge>:r.issue?<Badge tone="warn">Pregunta</Badge>:null}
      <ChevronDown size={17} className="muted"/>
    </button>
    {open&&<div className="flow revision-change">
      {r.before&&r.after&&<div className="inset">
        <div className="change-grid"><small>Campo</small><small>Antes</small><span/><small>Después</small></div>
        {fields.map(([name,value])=>{
          const before=value(r.before!),after=value(r.after!)
          return <div key={name} className={'change-grid'+(before!==after?' changed':'')}><small>{name}</small><span>{before}</span><ArrowRight size={14} className="muted"/><span>{after}</span></div>
        })}
      </div>}
      {r.issue&&<Note icon={MessageCircleQuestion}>{r.issue}{r.answer&&<p className="revision-answer"><b>Tu respuesta</b> · {r.answer}</p>}</Note>}
      <div className="spread wrap">
        {m&&<LinkButton onClick={()=>viewMovement(m)}>Ver movimiento</LinkButton>}
        {!r.undone&&r.reversible&&m?<Button icon={Undo2} size="sm" onClick={()=>confirmDialog('¿Deshacer la revisión?','Se recuperarán los valores anteriores. Si la revisión movió el gasto, se actualizarán también los saldos.',()=>commit(d=>undoRevision(d,r.id),'Revisión deshecha'),'Deshacer',false)}>Deshacer revisión</Button>:r.after&&!r.undone?<small>Sin opción de deshacer</small>:null}
      </div>
    </div>}
  </div>
}
export function Revisions(){
  const b=useBook()
  const hidden=useApp().conceal
  const [index,set]=useState(0)
  const ref=useRef<HTMLDivElement>(null)
  const revisions=[...b.revisions].sort((a,b)=>b.at.localeCompare(a.at))
  const questions=revisions.filter(x=>x.issue&&!x.answer&&!x.failed)
  const size=8,page=Math.max(0,Math.min(index,Math.ceil(revisions.length/size)-1))
  if(hidden)return <Panel><PrivateNotice hint="Las preguntas y respuestas pueden incluir importes."/></Panel>
  return <div className="stack">
    {questions.length>0&&<Panel title="Preguntas pendientes" action={<Badge tone="warn">{questions.length}</Badge>}>
      <div className="list">{questions.map(r=><Row className="question-row" key={r.id} icon={<Mark icon={MessageCircleQuestion} color="#d47a35"/>} title={r.issue} description={r.reason+' · '+dateTime(r.at)} tail={<Button size="sm" variant="soft" onClick={()=>openDialog('Responder a la revisión',<Reply r={r}/>)}>Responder</Button>}/>)}</div>
    </Panel>}
    <div ref={ref} tabIndex={-1}><Panel title="Historial de revisiones" subtitle="Compara los cambios automáticos en tus movimientos.">
      {revisions.length?<div className="list">{revisions.slice(page*size,(page+1)*size).map((r,i)=><RevisionLine r={r} key={r.id} first={i===0}/>)}</div>:<Empty title="Sin revisiones automáticas"/>}
      <Paginator total={revisions.length} size={size} page={page} onChange={n=>{set(n);ref.current?.scrollIntoView({block:'start'});ref.current?.focus({preventScroll:true})}}/>
    </Panel></div>
  </div>
}
