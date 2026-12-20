import {ChevronRight,Clock3,ReceiptText,Repeat,ScanLine} from 'lucide-react'
import {useBook} from '../store'
import {viewMovement} from '../actions'
import {catName,net,signed,walletName} from '../domain/common'
import {dateLabel,money,relative} from '../ui/format'
import {Money,Badge,Row} from '../ui/kit'
import {MovementIcon} from '../ui/MovementIcon'
export {MovementIcon} from '../ui/MovementIcon'
import type {Movement} from '../domain/model'
import './activity.css'

export const sourceLabel=(m:Movement)=>({manual:'Manual',gmail:'Gmail',ticket:'Ticket',subscription:'Suscripción',simulation:'Simulación',transfer:'Transferencia',adjustment:'Ajuste'})[m.source]
export const typeName=(m:Movement)=>m.internal?({withdrawal:'Retirada',transfer:'Traspaso',loan:'Préstamo',reversal:'Devolución de deuda',adjustment:'Ajuste'})[m.internal]:m.kind==='expense'?'Gasto':'Ingreso'
export function CompactMovement({movement:m,action,tail}:{movement:Movement;action?:()=>void;tail?:React.ReactNode}){
  const b=useBook()
  return <Row icon={<MovementIcon movement={m} size={37}/>} title={m.concept} description={[relative(m.date),m.internal?typeName(m):catName(b,m.categoryId),walletName(b,m.walletId)].join(' · ')} onClick={action??(()=>viewMovement(m))} tail={tail??<Money cents={signed(m,net(b,m))} sign className={m.kind==='income'?'up':''}/>}/>
}
export function ActivityRows({rows}:{rows:Movement[]}){
  const b=useBook()
  return <div className="activity-rows">
    <div className="activity-grid columns" aria-hidden><span>Operación</span><span>Categoría</span><span>Cartera / banco</span><span>Fecha</span><span>Importe neto</span><span/></div>
    {rows.map(m=>{
      const c=b.categories.find(c=>c.id===m.categoryId),n=net(b,m)
      const wallet=walletName(b,m.walletId)
      const method=m.method==='cash'?'En efectivo':m.bank??'Sin banco'
      const cat=m.internal?typeName(m):c?.name??'Sin categoría'
      return <button type="button" className="activity-grid activity-item" key={m.id} onClick={()=>viewMovement(m)}>
        <span className="act-name"><MovementIcon movement={m}/><span><strong>{m.concept}{m.ticket&&<ReceiptText size={14} aria-label="Con ticket"/>}{m.subscriptionId&&<Repeat size={14} aria-label="Suscripción"/>}</strong>
          <small className="act-meta"><span className="act-source">{typeName(m)} · {sourceLabel(m)}</span><span className="act-narrow">{cat}{!m.confirmed&&!m.internal?' · Por confirmar':<span className="act-place"> · {wallet}</span>}</span></small></span></span>
        <span className="act-category"><span><i style={{background:c?.color??'var(--subtle)'}}/>{cat}</span>{!m.confirmed&&!m.internal&&<small className="warning">{c?'Por confirmar':'Pendiente'}</small>}</span>
        <span className="act-wallet"><span>{wallet}</span><small>{method}</small></span>
        <span className="act-date"><span>{dateLabel(m.date,'long')}</span>{m.time&&<small>{m.time}</small>}</span>
        <span className="act-amount"><Money cents={signed(m,n)} sign className={m.kind==='income'&&!m.internal?'up':''}/>{n!==m.amount&&<del className="money">{money(m.amount)}</del>}<small className="act-narrow">{relative(m.date)}</small></span>
        <ChevronRight className="muted" size={16}/>
      </button>
    })}
  </div>
}
