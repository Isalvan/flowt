import type {Book, Day, ID, Kind, Movement, Wallet, Money} from './model'

export const uid = (): ID => globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)+Math.random().toString(36).slice(2)
export function ensure(condition:unknown,message:string):asserts condition {
  if(!condition) throw new Error(message)
}
export const sum = <T>(items:readonly T[],value:(item:T)=>number) => items.reduce((total,x)=>total+value(x),0)
export const norm = (value:string='')=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ')
export const pad=(n:number)=>String(n).padStart(2,'0')
export const ymd=(d:Date):Day=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
export const today=()=>ymd(new Date())
export const asDate=(date:Day)=>new Date(date+'T12:00:00')
export const validDay=(day:string)=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&ymd(asDate(day))===day
export const addDays=(date:Day,n:number)=>{const d=asDate(date);d.setDate(d.getDate()+n);return ymd(d)}
export const daysBetween=(a:Day,b:Day)=>Math.round((asDate(b).getTime()-asDate(a).getTime())/86400000)
export const monthStart=(d:Day)=>d.slice(0,7)+'-01'
export const monthEnd=(date:Day)=>{const d=asDate(date);d.setMonth(d.getMonth()+1,0);return ymd(d)}
export const addMonths=(date:Day,n:number,anchorDay?:number)=>{
  const d=asDate(date),day=anchorDay??d.getDate()
  d.setMonth(d.getMonth()+n,1)
  d.setDate(Math.min(day,Number(monthEnd(ymd(d)).slice(-2))))
  return ymd(d)
}
export const median=(values:number[])=>{
  const a=[...values].sort((a,b)=>a-b),mid=Math.floor(a.length/2)
  return a.length?(a.length%2?a[mid]:(a[mid-1]+a[mid])/2):0
}
export const active=(b:Book)=>b.wallets.filter(w=>w.active)
export const bankWallets=(b:Book)=>active(b).filter(w=>w.kind==='bank')
export const defaultWallet=(b:Book)=>bankWallets(b).find(w=>w.main)??bankWallets(b)[0]
export const totalBalance=(b:Book)=>sum(active(b),w=>w.balance)
export const matchesWallet=(m:Movement,id:string)=>!id||m.walletId===id||!!m.distribution?.allocations.some(a=>a.walletId===id)
export const recentFirst=(a:Movement,b:Movement)=>(b.date+(b.time??'')+b.createdAt).localeCompare(a.date+(a.time??'')+a.createdAt)
export const linked=(b:Book,id:ID)=>b.compensations.filter(c=>c.expenseId===id||c.incomeId===id)
export const net=(b:Book,m:Movement):Money=>Math.max(0,m.amount-sum(linked(b,m.id),c=>c.amount))
export const signed=(m:Pick<Movement,'amount'|'kind'>,amount=m.amount)=>m.kind==='expense'?-amount:amount
export const external=(b:Book,m:Movement)=>m.internal?0:signed(m,net(b,m))
export const isSalary=(b:Book,m:Movement)=>m.kind==='income'&&!m.internal&&/(^|\W)(nominas?|sueldo|salario|salary|payroll)(\W|$)/.test(norm(m.concept+' '+(b.categories.find(c=>c.id===m.categoryId)?.name??'')))
export const compatible=(b:Book,k:Kind)=>b.categories.filter(c=>c.kind===k||c.kind==='both')
export const walletName=(b:Book,id?:ID)=>b.wallets.find(w=>w.id===id)?.name??(id?'Cartera retirada':'Reparto automático')
export const catName=(b:Book,id?:ID)=>b.categories.find(c=>c.id===id)?.name??'Sin categoría'
export const shareOf=(amount:number,total:number)=>total>0?amount/total:0
export const availableGoal=(w:Wallet)=>w.goal&&w.cap?Math.max(0,w.goal-w.balance):Infinity
export const toMoney=(text:string|number):number=>{
  const clean=String(text).replace(/[\s€]/g,'').replace(/\.(?=\d{3}(?:\.|,|$))/g,'').replace(',','.')
  if(!/^-?(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(clean)) return NaN
  const cents=Math.round(Number(clean)*100)
  return Number.isSafeInteger(cents)?cents:NaN
}
