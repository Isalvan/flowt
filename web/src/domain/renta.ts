import catalog from '../../../tracker-backend/prompts/renta.json'
import type {Movement, RentaType} from './model'
import {norm} from './common'

export type RentaItem={id:RentaType;label:string;apartado:string;tipo:'gasto'|'ingreso'|'ambos'}
export const RENTA=catalog as RentaItem[]
const ids=new Set(RENTA.map(t=>t.id))
export const isRentaType=(v:unknown):v is RentaType=>ids.has(v as RentaType)
export const rentaLabel=(id:RentaType)=>RENTA.find(t=>t.id===id)?.label??'Renta'
/** Primero los tipos que casan con el signo del movimiento. */
export function rentaOptions(kind:Movement['kind']){
  const own=kind==='income'?'ingreso':'gasto'
  const fits=(t:RentaItem)=>t.tipo===own||t.tipo==='ambos'
  return [...RENTA.filter(fits),...RENTA.filter(t=>!fits(t))]
}
/** Hasta junio se presenta la del año pasado; desde julio se va formando la de este. */
export const defaultRentaYear=(day:string)=>Number(day.slice(5,7))<=6?Number(day.slice(0,4))-1:Number(day.slice(0,4))
export type RentaMark={type:RentaType;by:'manual'|'ia'}
/** La marca de la persona gana siempre, «no» incluido; después la de Gemini; y antes de que mire, los intereses. */
export function rentaMark(m:Movement):RentaMark|null{
  if(m.renta==='no')return null
  if(isRentaType(m.renta))return {type:m.renta,by:'manual'}
  if(m.internal)return null
  if(isRentaType(m.rentaSuggested))return {type:m.rentaSuggested,by:'ia'}
  if(m.rentaReviewed||m.kind!=='income')return null
  const concept=norm(m.concept)
  if(/\bdividendo/.test(concept))return {type:'dividendos',by:'ia'}
  if(m.categoryCode==='intereses'||/\bintereses\b/.test(concept))return {type:'intereses',by:'ia'}
  return null
}
export interface RentaGroup extends RentaItem {income:number;expenses:number;rows:{m:Movement;by:RentaMark['by']}[]}
export function rentaSummary(movements:readonly Movement[],year:number){
  const groups=new Map<RentaType,RentaGroup>()
  let pending=0,total=0
  for(const m of movements){
    if(Number(m.date.slice(0,4))!==year)continue
    const mark=rentaMark(m)
    if(!mark)continue
    let g=groups.get(mark.type)
    if(!g)groups.set(mark.type,g={...RENTA.find(t=>t.id===mark.type)!,income:0,expenses:0,rows:[]})
    if(m.kind==='income')g.income+=m.amount
    else g.expenses+=m.amount
    g.rows.push({m,by:mark.by})
    if(mark.by==='ia')pending++
    total++
  }
  const order=RENTA.map(t=>t.id)
  const list=[...groups.values()].sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id))
  for(const g of list)g.rows.sort((a,b)=>a.m.date.localeCompare(b.m.date))
  return {year,groups:list,pending,total}
}
const cell=(v:string)=>{
  const safe=/^[=+\-@\t\r]/.test(v)?"'"+v:v
  return /[";\n\r]/.test(safe)?'"'+safe.replace(/"/g,'""')+'"':safe
}
const amount=(cents:number)=>(cents/100).toFixed(2).replace('.',',')
export function rentaCsv(summary:ReturnType<typeof rentaSummary>):string{
  const header=['Apartado','Tipo','Fecha','Concepto','Banco','Ingreso','Gasto','Marcado por']
  const rows=summary.groups.flatMap(g=>g.rows.map(({m,by})=>[g.apartado,g.label,m.date,m.concept,m.bank??'',m.kind==='income'?amount(m.amount):'',m.kind==='expense'?amount(m.amount):'',by==='manual'?'Tú':'IA']))
  return [header,...rows].map(r=>r.map(cell).join(';')).join('\r\n')
}

/** Los identificadores del backend (TaxKind) van en inglés; la pantalla y el catálogo, en español. */
const API_KINDS:Record<string,string>={intereses:'interest',dividendos:'dividends',venta_inversion:'investment_sale',compra_inversion:'investment_purchase',
  pension:'pension',donativo:'donation',sindicato:'union_fee',colegio:'professional_fee',alquiler:'rent',otro:'other'}
export const rentaToApi=(value:RentaType|'no'|null)=>value===null?null:value==='no'?'none':API_KINDS[value]??null
export function rentaFromApi(value:string|null|undefined):RentaType|'no'|undefined{
  if(value==='none')return 'no'
  const id=Object.keys(API_KINDS).find(k=>API_KINDS[k]===value)
  return isRentaType(id)?id:undefined
}
