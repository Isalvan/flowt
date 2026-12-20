import {isSalary,net,shareOf,sum} from './common'
import {balances,categoriesOf} from './insights'
import type {Book,Movement} from './model'

/** Asigna los decimales sobrantes por los mayores restos, sin deformar la geometría del gráfico. */
export function roundedShares(values:number[],precision=1){
  const total=sum(values,v=>v)
  if(!total)return values.map(()=>0)
  const scale=100*10**precision
  const exact=values.map(v=>v*scale/total)
  const units=exact.map(Math.floor)
  const remaining=scale-sum(units,u=>u)
  const order=exact.map((v,i)=>({i,part:v-units[i]})).sort((a,b)=>b.part-a.part)
  for(const {i} of order.slice(0,remaining)) units[i]++
  return units.map(v=>v/scale)
}
type FlowItem={id:string;name:string;color:string;amount:number;rows:Movement[];custom?:boolean}
export function moneyFlow(b:Book,rows:Movement[]){
  const {salary,income,balance,expenses}=balances(b,rows)
  const total=Math.max(income,expenses)
  const sources:FlowItem[]=[
    {id:'salary',name:'Nómina',amount:salary,color:'#4267ea',rows:rows.filter(m=>isSalary(b,m)&&net(b,m)>0)},
    {id:'other',name:'Otros ingresos',amount:income-salary,color:'#4b91df',rows:rows.filter(m=>m.kind==='income'&&!m.internal&&!isSalary(b,m)&&net(b,m)>0)},
    {id:'reserve',name:'Ahorro previo',amount:-balance,color:'#d88043',rows:[]}
  ].filter(x=>x.amount>0)
  const destinations:FlowItem[]=categoriesOf(b,rows,Infinity).map(g=>({
    id:'category-'+g.key,name:g.name,color:g.color,amount:g.amount,rows:g.rows,
    custom:b.categories.find(c=>c.id===g.key)?.custom
  }))
  if(balance>0) destinations.push({name:'Sin gastar',id:'leftover',color:'#7464e0',amount:balance,rows:[]})
  const pieces=(xs:FlowItem[])=>{
    const rounded=roundedShares(xs.map(x=>x.amount))
    return xs.map((x,i)=>({...x,ratio:shareOf(x.amount,total),share:rounded[i]}))
  }
  return {sources:pieces(sources),destinations:pieces(destinations),total,balance}
}
export type MoneyFlow=ReturnType<typeof moneyFlow>
export type Branch=MoneyFlow['sources'][number]
export type PublicBranch=Pick<Branch,'name'|'color'|'share'|'ratio'>
// No se transmiten al lienzo textos libres que puedan contener importes u otros datos personales.
export function publicBranches(branches:Branch[]):PublicBranch[]{
  let custom=0
  return branches.map(({name,color,share,ratio,custom:privateName})=>({
    name:privateName||/[\d€$£]/.test(name)?'Personalizada '+(++custom):name,
    color,share,ratio
  }))
}
