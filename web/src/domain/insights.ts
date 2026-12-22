import type {Book,Day,Movement,Wallet} from './model'
import {addDays,addMonths,catName,daysBetween,external,isSalary,median,monthEnd,monthStart,net,norm,recentFirst,shareOf,signed,sum,today,totalBalance} from './common'
import {distribute} from './ledger'
import {payday,schedule,period} from './planning'

export interface Range{from:Day;to:Day}
export const between=(rows:Movement[],range:Range)=>rows.filter(m=>m.date>=range.from&&m.date<=range.to)
export const allTime=(book:Book):Range=>({from:book.movements.reduce((a,m)=>m.date<a?m.date:a,today()),to:book.movements.reduce((a,m)=>m.date>a?m.date:a,today())})
export function balances(book:Book,rows:Movement[]){
  let income=0,expenses=0,count=0,salary=0
  for(const m of rows){
    if(m.internal)continue
    const amount=net(book,m)
    if(m.kind==='income'){
      income+=amount
      if(isSalary(book,m))salary+=amount
    }else if(amount>0){expenses+=amount;count++}
  }
  return {income,expenses,count,salary,balance:income-expenses,ratio:shareOf(expenses,income)}
}
function aggregate(book:Book,rows:Movement[],key:(m:Movement)=>string){
  const map=new Map<string,{key:string;amount:number;count:number;rows:Movement[]}>()
  let total=0
  for(const m of rows){
    if(m.internal||m.kind!=='expense')continue
    const value=net(book,m)
    if(value<=0)continue
    const k=key(m)
    const group=map.get(k)??{key:k,amount:0,count:0,rows:[]}
    group.amount+=value;group.count++;group.rows.push(m)
    map.set(k,group);total+=value
  }
  return [...map.values()].sort((a,b)=>b.amount-a.amount).map(g=>({...g,share:shareOf(g.amount,total)}))
}
export function categoriesOf(book:Book,rows:Movement[],max=6){
  const groups=aggregate(book,rows,m=>m.categoryId??'')
  const result=groups.slice(0,max).map(g=>{
    const c=book.categories.find(c=>c.id===g.key)
    return {...g,name:catName(book,g.key),color:c?.color??'#8295a1',icon:c?.icon??'Tag'}
  })
  if(groups.length>max){
    const others=groups.slice(max)
    result.push({key:'others',name:'Otras',icon:'Tag',color:'#b8c5cb',share:sum(others,g=>g.share),count:sum(others,g=>g.count),amount:sum(others,g=>g.amount),rows:others.flatMap(g=>g.rows)})
  }
  return result
}
export type Breakdown=ReturnType<typeof categoriesOf>
export function merchants(book:Book,rows:Movement[]){
  return aggregate(book,rows,m=>norm(m.merchant||m.concept))
    .map(g=>({...g,name:g.rows[0].merchant||g.rows[0].concept})).sort((a,b)=>b.count-a.count||b.amount-a.amount)
}
export function smallPayments(book:Book,rows:Movement[]){
  const payments=rows.filter(m=>m.kind==='expense'&&!m.internal&&!m.subscriptionId&&net(book,m)>0&&net(book,m)<book.settings.small)
  const amount=sum(payments,m=>net(book,m))
  return {count:payments.length,amount,share:shareOf(amount,balances(book,rows).expenses),merchants:merchants(book,payments),payments}
}
export const lastSalary=(book:Book)=>book.movements.filter(m=>m.date<=today()&&isSalary(book,m)).sort(recentFirst)[0]
export function usualIncome(book:Book,now=today()){
  const amounts:number[]=[]
  for(let offset=-3;offset<0;offset++){
    const from=addMonths(monthStart(now),offset),to=monthEnd(from)
    const {income}=balances(book,between(book.movements,{from,to}))
    if(income)amounts.push(income)
  }
  return Math.round(median(amounts))||lastSalary(book)?.amount||0
}
export const hourly=(book:Book)=>{
  const salary=lastSalary(book)
  return salary&&book.settings.hours?salary.amount/(book.settings.hours*52/12):0
}
export function monthlyBudget(book:Book,w:Wallet){
  if(w.rule.type==='fixed')return w.rule.value
  const salary=lastSalary(book)
  if(!salary)return 0
  if(w.rule.type==='percent')return Math.round(salary.amount*w.rule.value/10000)
  const dist=salary.distribution
  return dist?sum(dist.allocations.filter(a=>a.walletId===w.id),a=>a.amount):0
}
export function contextFor(book:Book,m:Movement){
  if(m.kind!=='expense'||m.internal)return {}
  const value=net(book,m)
  const wallet=book.wallets.find(w=>w.id===m.walletId)
  const budget=wallet?monthlyBudget(book,wallet):0
  const proportion=shareOf(value,budget)
  const hours=shareOf(value,hourly(book))
  return {proportion:proportion>=.05?proportion:undefined,hours:hours>=.5?hours:undefined}
}
export function byDay(book:Book,rows:Movement[]){
  const map=new Map<Day,Movement[]>()
  for(const m of rows){const xs=map.get(m.date)??[];xs.push(m);map.set(m.date,xs)}
  return [...map.entries()].map(([date,xs])=>({date,rows:xs,...balances(book,xs)})).sort((a,b)=>b.expenses-a.expenses)
}

export type Point={date:Day;value:number}
export function series(book:Book,range:Range,mode:'balance'|'net'|'income'|'expense'='net',walletId?:string):Point[]{
  const w=book.wallets.find(w=>w.id===walletId&&w.active)
  const current=w?.balance??totalBalance(book)
  const values=new Map<string,number>()
  let initial=current
  const to=range.to>today()?today():range.to
  for(const m of book.movements){
    if(m.date<range.from)continue
    let amount=0
    if(mode==='balance'){
      if(w){
        if(m.distribution)amount=sum(m.distribution.allocations.filter(a=>a.walletId===w.id),a=>a.amount)
        else if(m.walletId===w.id)amount=signed(m)
      }else amount=signed(m)- (m.distribution?.unassigned??0)
      initial-=amount
    }else if(mode==='net')amount=external(book,m)
    else if(m.kind===mode&&!m.internal)amount=net(book,m)
    if(m.date<=to)values.set(m.date,(values.get(m.date)??0)+amount)
  }
  const span=daysBetween(range.from,to)
  if(span<0)return []
  const step=Math.max(1,Math.ceil(span/750))
  let value=mode==='balance'?initial:0
  const result:Point[]=[]
  const events=[...values.entries()].sort(([a],[b])=>a.localeCompare(b))
  let p=0
  for(let i=0;i<span+step;i+=step){
    const date=addDays(range.from,Math.min(span,i))
    while(p<events.length&&events[p][0]<=date)value+=events[p++][1]
    result.push({date,value})
    if(i>=span)break
  }
  return result
}
export function monthlySeries(book:Book,count=6,now=today()){
  return Array.from({length:count},(_,i)=>{
    const from=addMonths(monthStart(now),i-count+1),to=monthEnd(from)
    return {from,to,...balances(book,between(book.movements,{from,to}))}
  })
}
export function salaryCycle(book:Book,now=today()){
  const {last,previous,next,days}=payday(book,now)
  if(!last)return
  const registered=!!last.distribution||!!last.walletId
  const dist=last.distribution??(last.walletId?{allocations:[{walletId:last.walletId,amount:last.amount,reason:'explicit' as const}],unassigned:0,extras:[],repayments:[]}:distribute(book,last.amount,last.date,true))
  const split=book.wallets.map(wallet=>({wallet,amount:sum(dist.allocations.filter(a=>a.walletId===wallet.id),a=>a.amount)})).filter(a=>a.amount>0)
  const subs=sum(split.filter(a=>a.wallet.kind==='subscriptions'),a=>a.amount)
  const savings=sum(split.filter(a=>a.wallet.goal&&a.wallet.kind!=='subscriptions'),a=>a.amount)
  const free=last.amount-subs-savings-dist.unassigned
  const transactions=between(book.movements,{from:last.date,to:now})
  const spend=sum(transactions.filter(m=>{
    if(m.kind!=='expense'||m.internal)return false
    const wallet=book.wallets.find(w=>w.id===m.walletId)
    return !wallet?.goal&&wallet?.kind!=='subscriptions'&&(!!wallet||!m.subscriptionId)
  }),m=>net(book,m))
  const remaining=free-spend
  const upcoming=next?schedule(book,now,addDays(next,-1)):[]
  const prior=previous?balances(book,between(book.movements,{from:previous.date,to:addDays(last.date,-1)})):undefined
  return {current:balances(book,transactions),last,previous,next,days,registered,split,subs,savings,free,spend,remaining,daily:Math.max(0,Math.floor(remaining/Math.max(1,days??1))),upcoming,prior,unassigned:dist.unassigned}
}

export interface Highlight {kind:'change'|'new'|'lost'|'small'|'subscriptions'|'repeated';name:string;value:number;count?:number}
export function summary(book:Book,range:Range,prior:Range,avoid:string[]=[]){
  const rows=between(book.movements,range),prev=between(book.movements,prior)
  const totals=balances(book,rows),before=balances(book,prev)
  const cats=categoriesOf(book,rows),previousCats=categoriesOf(book,prev,Infinity)
  const shops=merchants(book,rows),oldShops=merchants(book,prev)
  const spendDays=byDay(book,rows).filter(g=>g.expenses>0)
  const sorted=spendDays.map(d=>d.date).sort()
  let last=addDays(range.from,-1),streak=0
  for(const d of [...sorted,addDays(range.to,1)]){
    streak=Math.max(streak,daysBetween(last,d)-1)
    last=d
  }
  const small=smallPayments(book,rows),oldSmall=smallPayments(book,prev)
  const subs=(ms:Movement[])=>balances(book,ms.filter(m=>!!m.subscriptionId)).expenses
  const highlights:Highlight[]=[]
  const change=cats.filter(c=>c.key!=='others').map(c=>({...c,delta:c.amount-(previousCats.find(x=>x.key===c.key)?.amount??0)})).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta))[0]
  if(change?.delta)highlights.push({kind:'change',name:change.name,value:change.delta})
  const fresh=shops.find(s=>!oldShops.some(o=>o.key===s.key)),lost=oldShops.find(s=>!shops.some(o=>o.key===s.key))
  if(fresh)highlights.push({kind:'new',name:fresh.name,value:fresh.amount,count:fresh.count})
  if(lost)highlights.push({kind:'lost',name:lost.name,value:lost.amount,count:lost.count})
  if(small.amount||oldSmall.amount)highlights.push({kind:'small',name:'Compras pequeñas',value:small.amount-oldSmall.amount,count:small.count})
  if(subs(rows)||subs(prev))highlights.push({kind:'subscriptions',name:'Suscripciones',value:subs(rows)-subs(prev)})
  if(shops[0]?.count>1)highlights.push({kind:'repeated',name:shops[0].name,value:shops[0].amount,count:shops[0].count})
  highlights.sort((a,b)=>Number(avoid.includes(a.kind))-Number(avoid.includes(b.kind))||Math.abs(b.value)-Math.abs(a.value))
  const profile=totals.income&&totals.ratio<.65?'Ahorro constante':streak>=7?'Compras planificadas':small.count>totals.count*.3?'Pequeños placeres':shops[0]?.count>=5?'Costumbres fieles':cats[0]?.key==='travel'?'Espíritu viajero':totals.balance<0?'Un período de mayor gasto':'Gasto equilibrado'
  return {range,totals,before,cats,shops,spendDays,streak,profile,highlights:highlights.slice(0,3)}
}
export type Summary=ReturnType<typeof summary>&{id:string;annual:boolean}
export function recaps(book:Book,now=today()):Summary[]{
  const values:Summary[]=[]
  let avoid:string[]=[]
  for(let i=-11;i<0;i++){
    const r=period(book,now,i),prev=period(book,now,i-1)
    const result=summary(book,r,prev,avoid)
    if(result.totals.count<5||r.to>=now)continue
    avoid=result.highlights.map(h=>h.kind)
    values.unshift({...result,id:r.from+'_'+r.to,annual:false})
  }
  const month=Number(now.slice(5,7))
  if(month===12||month===1){
    const year=Number(now.slice(0,4))-(month===1?1:0)
    const range={from:year+'-01-01',to:month===12?now:year+'-12-31'}
    const result=summary(book,range,{from:(year-1)+'-01-01',to:addMonths(range.to,-12)})
    if(result.totals.count>=5)values.unshift({...result,id:'year-'+year+(month===12?'-partial':''),annual:true})
  }
  return values
}
