import type {LucideIcon} from 'lucide-react'
import {CalendarCheck,Coffee,Plane,PiggyBank,ShoppingBag,Sparkles,TrendingUp} from 'lucide-react'
import type {Book,Day,Money,ReportFilters} from '../../domain/model'
import type {Summary} from '../../domain/insights'
import {monthEnd,monthStart,norm,walletName} from '../../domain/common'
import {cap,dateLabel,number,percent,readable} from '../../ui/format'

/**
 * Formatea un importe en céntimos a euros con estilo español para textos exportables
 * (independiente del enmascarado visual en pantalla).
 */
export function formatExportEur(cents:Money,plus=false):string {
  if(!Number.isFinite(cents))return '—'
  const sign=plus&&cents>0?'+':cents<0?'−':''
  return sign+number(Math.abs(cents)/100,2)+'\u00A0€'
}

export function isPartialAnnual(s:Summary):boolean {
  return s.annual&&s.id.endsWith('-partial')
}

export function isNaturalMonth(from:Day,to:Day):boolean {
  return from===monthStart(from)&&to===monthEnd(from)
}

export function recapRangeLabel(s:Summary):string {
  const sameYear=s.range.from.slice(0,4)===s.range.to.slice(0,4)
  return dateLabel(s.range.from,sameYear?'short':'long')+' – '+dateLabel(s.range.to,'long')
}

export function recapTitle(s:Summary):string {
  if(s.annual){
    const year=s.range.from.slice(0,4)
    return isPartialAnnual(s)?'Resumen parcial de '+year:'Resumen de '+year
  }
  if(isNaturalMonth(s.range.from,s.range.to)){
    return cap(dateLabel(s.range.from,'month'))
  }
  return recapRangeLabel(s)
}

export function recapKindLabel(s:Summary):string {
  if(!s.annual)return 'Período mensual'
  return isPartialAnnual(s)?'Anual parcial':'Anual completo'
}

export interface ProfileInfo {
  icon:LucideIcon
  description:string
}

export function profileMeta(profile:string):ProfileInfo {
  switch(profile){
    case 'Ahorro constante':
      return {icon:PiggyBank,description:'El gasto se ha mantenido por debajo del 65\u00A0% de tus ingresos.'}
    case 'Compras planificadas':
      return {icon:CalendarCheck,description:'Has enlazado al menos una semana entera sin compras.'}
    case 'Pequeños placeres':
      return {icon:Coffee,description:'Más del 30\u00A0% de tus compras han sido importes pequeños.'}
    case 'Costumbres fieles':
      return {icon:ShoppingBag,description:'Repites con frecuencia en tu comercio habitual.'}
    case 'Espíritu viajero':
      return {icon:Plane,description:'Los viajes han liderado el gasto de este período.'}
    case 'Un período de mayor gasto':
      return {icon:TrendingUp,description:'Los gastos netos han superado a los ingresos del período.'}
    default:
      return {icon:Sparkles,description:'Reparto estable entre categorías, comercios y días de compra.'}
  }
}

/**
 * Genera el texto plano compartible de un resumen mensual o anual (req. 102)
 * incluyendo gasto total, número de compras, ahorro, categoría principal,
 * comercio favorito y perfil de consumo según los datos disponibles.
 */
export function recapText(s:Summary):string {
  const lines:string[]=[
    'Flowt · '+recapTitle(s),
    'Período: '+recapRangeLabel(s),
    '',
    'Gasto total: '+formatExportEur(s.totals.expenses)+' ('+readable(s.totals.count,'compra')+')',
  ]

  if(s.totals.income>0){
    if(s.totals.balance>=0){
      const rate=percent(Math.max(0,1-s.totals.ratio))
      lines.push('Ahorro: '+formatExportEur(s.totals.balance)+' ('+rate+' de los ingresos)')
    }else{
      lines.push('Ahorro: '+formatExportEur(s.totals.balance)+' (gasto por encima de los ingresos)')
    }
  }else{
    lines.push('Ahorro: sin ingresos registrados en este período')
  }

  const topCat=s.cats.find(c=>c.key!=='others')??s.cats[0]
  if(topCat){
    lines.push('Categoría principal: '+topCat.name+' ('+formatExportEur(topCat.amount)+' · '+percent(topCat.share)+')')
  }

  const topShop=s.shops[0]
  if(topShop){
    lines.push('Comercio favorito: '+topShop.name+' ('+readable(topShop.count,'compra')+' · '+formatExportEur(topShop.amount)+')')
  }

  if(s.profile){
    lines.push('Perfil de consumo: '+s.profile)
  }

  return lines.join('\n')
}

export function periodSettingLabel(setting:Book['settings']['period']):string {
  if(setting==='salary')return 'Períodos según fecha de nómina'
  if(setting===1)return 'Meses naturales (día 1)'
  return 'Períodos desde el día '+setting+' de cada mes'
}

export function normalizeFilters(f:ReportFilters):ReportFilters {
  return {
    from:f.from.trim(),
    to:f.to.trim(),
    kind:f.kind,
    walletId:f.walletId.trim(),
    search:f.search.trim(),
  }
}

export function hasActiveFilters(f:ReportFilters):boolean {
  const n=normalizeFilters(f)
  return Boolean(n.from||n.to||n.kind||n.walletId||n.search)
}

export function activeFilterCount(f:ReportFilters):number {
  const n=normalizeFilters(f)
  return [n.from||n.to,n.kind,n.walletId,n.search].filter(Boolean).length
}

export function filtersEqual(a:ReportFilters,b:ReportFilters):boolean {
  const na=normalizeFilters(a),nb=normalizeFilters(b)
  return na.from===nb.from&&na.to===nb.to&&na.kind===nb.kind&&na.walletId===nb.walletId&&norm(na.search)===norm(nb.search)
}

export function describeFilters(book:Book,f:ReportFilters):string {
  const n=normalizeFilters(f)
  const parts:string[]=[]
  if(n.from&&n.to){
    const sameYear=n.from.slice(0,4)===n.to.slice(0,4)
    parts.push(dateLabel(n.from,sameYear?'short':'long')+' – '+dateLabel(n.to,'long'))
  }else if(n.from){
    parts.push('Desde '+dateLabel(n.from,'long'))
  }else if(n.to){
    parts.push('Hasta '+dateLabel(n.to,'long'))
  }
  if(n.kind==='expense')parts.push('Solo gastos')
  if(n.kind==='income')parts.push('Solo ingresos')
  if(n.walletId){
    const exists=book.wallets.some(w=>w.id===n.walletId)
    parts.push(exists?walletName(book,n.walletId):'Cartera no disponible')
  }
  if(n.search)parts.push('«'+n.search+'»')
  return parts.length?parts.join(' · '):'Todo el historial'
}

export function csvFilename(f:ReportFilters,day:Day):string {
  const n=normalizeFilters(f)
  if(n.from&&n.to)return 'Flowt-informe-'+n.from+'_'+n.to+'.csv'
  if(n.from)return 'Flowt-informe-desde-'+n.from+'.csv'
  if(n.to)return 'Flowt-informe-hasta-'+n.to+'.csv'
  return 'Flowt-informe-'+day+'.csv'
}
