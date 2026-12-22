import type {ReactNode} from 'react'
import {lazyView} from './ui/DeferredView'
import {openDialog,type DialogOptions} from './store'
import type {Kind,Movement,Subscription,Wallet,Mail,Ticket} from './domain/model'

const MovementForm=lazyView(()=>import('./features/MovementForm'))
const Detail=lazyView(()=>import('./features/MovementDetail'))
const TicketEditor=lazyView(()=>import('./features/TicketEditor'))
const WalletForm=lazyView(()=>import('./features/WalletForm'))
const Transfer=lazyView(()=>import('./features/Transfer'))
const WalletDetail=lazyView(()=>import('./features/WalletDetail'))
const SubscriptionForm=lazyView(()=>import('./features/SubscriptionForm'))
const SubscriptionDetail=lazyView(()=>import('./features/SubscriptionDetail'))
const History=lazyView(()=>import('./features/History'))
const MailDetail=lazyView(()=>import('./features/MailDetail'))
const Simulator=lazyView(()=>import('./features/Simulator'))
const CategoryForm=lazyView(()=>import('./features/CategoryForm'))
export function present(title:string,view:ReactNode,options?:DialogOptions){openDialog(title,view,options)}
export type InitialMovement={kind?:Kind;date?:string;walletId?:string;concept?:string;amount?:number;withdrawal?:boolean;mail?:Mail}
export const createMovement=(initial:InitialMovement={})=>present(initial.mail?'Revisar movimiento':initial.withdrawal?'Retirar efectivo':'Nuevo movimiento',<MovementForm initial={initial}/>)
export const viewMovement=(m:Movement|string)=>present('Detalle del movimiento',<Detail id={typeof m==='string'?m:m.id}/>)
export const scanTicket=(file?:File)=>present('Escanear ticket',<TicketEditor file={file}/>,{width:'wide'})
export const editWallet=(wallet?:Wallet)=>present(wallet?'Editar cartera':'Nueva cartera',<WalletForm wallet={wallet}/>)
export const transferFunds=(from?:string,loan=false)=>present(loan?'Préstamo entre carteras':'Traspasar dinero',<Transfer from={from} loan={loan}/>)
export const viewWallet=(wallet:Wallet)=>present(wallet.name,<WalletDetail id={wallet.id}/>)
export const editSubscription=(subscription?:Subscription,detected?:string)=>present(detected||!subscription?'Nueva suscripción':'Editar suscripción',<SubscriptionForm subscription={subscription} detected={detected}/>)
export const viewSubscription=(s:Subscription)=>present(s.name,<SubscriptionDetail id={s.id}/>)
export const openHistory=()=>present('Historial completo',<History/>,{width:'wide'})
export const viewMail=(mail:Mail)=>present(mail.status==='pending'?'Revisar correo':'Correo procesado',<MailDetail id={mail.id}/>,{width:'wide'})
export const simulate=()=>present('Simular operación',<Simulator/>)
export const createCategory=(kind?:Kind,onSaved?:(id:string)=>void)=>present('Nueva categoría',<CategoryForm kind={kind} onSaved={onSaved}/>)
