import {addDays,asDate,today} from '../domain/common'
import type {Day} from '../domain/model'

const formatters=new Map<number,Intl.NumberFormat>()
export function number(n:number,decimals=2){
  if(!Number.isFinite(n))return '—'
  if(!formatters.has(decimals))formatters.set(decimals,new Intl.NumberFormat('es-ES',{minimumFractionDigits:decimals,maximumFractionDigits:decimals,useGrouping:'always'}))
  return formatters.get(decimals)!.format(n)
}
export const percent=(n:number,d=1)=>number(n*100,Number.isInteger(100*n)?0:d)+' %'
export const MASK='••••••'
let hidden=false
export function maskAmounts(conceal:boolean){hidden=conceal}
export const money=(cents:number,plus=false,d=2)=>hidden?MASK:Number.isFinite(cents)?((plus&&cents>0?'+':cents<0?'−':'')+number(Math.abs(cents)/100,d)+' €'):'—'
export const decimal=(cents?:number)=>cents===undefined?'':(cents/100).toFixed(2).replace('.',',')
export const cap=(s:string)=>s?s.charAt(0).toUpperCase()+s.slice(1):s
const dates=new Map<string,Intl.DateTimeFormat>()
export function dateLabel(date:Day,format:'short'|'long'|'month'|'mini'|'weekday'|'full'|'iso'|'tiny'='short'){
  if(!date)return '—'
  const params:Record<string,Intl.DateTimeFormatOptions>={
    short:{day:'numeric',month:'short'},long:{day:'numeric',month:'short',year:'numeric'},
    month:{month:'long',year:'numeric'},mini:{month:'short'},weekday:{weekday:'long',day:'numeric',month:'long'},
    full:{day:'numeric',month:'long',year:'numeric'},iso:{day:'2-digit',month:'2-digit',year:'numeric'},tiny:{day:'2-digit',month:'2-digit'}
  }
  if(!dates.has(format))dates.set(format,new Intl.DateTimeFormat('es-ES',params[format]))
  const d=asDate(date.slice(0,10))
  return isNaN(d.getTime())?'—':dates.get(format)!.format(d).replace(/\./g,'')
}
export const relative=(date:Day)=>date===today()?'Hoy':date===addDays(today(),-1)?'Ayer':date===addDays(today(),1)?'Mañana':dateLabel(date,date.slice(0,4)===today().slice(0,4)?'short':'long')
export const dateTime=(iso:string)=>new Date(iso).toLocaleString('es-ES',{dateStyle:'medium',timeStyle:'short'})
export const frequency=(months:number)=>({1:'Mensual',3:'Trimestral',6:'Semestral',12:'Anual'})[months]??''
export const timeLabel=(hours:number)=>{
  const minutes=Math.round(hours*60)
  return [minutes>=60?Math.floor(minutes/60)+' h':'',minutes%60?minutes%60+' min':''].filter(Boolean).join(' ')||'0 min'
}
export const daysLabel=(n:number)=>n===0?'Hoy':n===1?'Mañana':n<0?'Hace '+(-n)+' días':'En '+n+' días'
export const readable=(n:number,one:string,many=one+'s')=>n+' '+(n===1?one:many)
export function download(data:Blob,filename:string) {
  // La vista web de Android ignora las descargas: el fichero sale por el menú de compartir.
  if(window.FlowtNative){
    void navigator.share({files:[new File([data],filename,{type:data.type})],title:filename})
      .catch(e=>{if((e as Error).name!=='AbortError')void import('../store').then(s=>s.fail(e))})
    return
  }
  const url=URL.createObjectURL(data)
  const anchor=document.createElement('a')
  anchor.href=url;anchor.download=filename
  document.body.appendChild(anchor);anchor.click();anchor.remove()
  setTimeout(()=>URL.revokeObjectURL(url),2000)
}
export const csvFile=(content:string,file:string)=>download(new Blob([content.startsWith('\ufeff')?'':'\ufeff',content],{type:'text/csv;charset=utf-8'}),file)
export async function copyText(text:string){
  if(navigator.clipboard?.writeText){
    try{await navigator.clipboard.writeText(text);return}catch{/* intentar el portapapeles clásico */}
  }
  const area=document.createElement('textarea')
  area.value=text
  area.style.cssText='position:fixed;inset:auto 0 0;opacity:0'
  const parent=document.querySelector('[role=dialog]:last-of-type')??document.body
  parent.appendChild(area);area.select()
  const copied=document.execCommand('copy')
  area.remove()
  if(!copied)throw new Error('El navegador ha bloqueado el portapapeles. Permite copiar y vuelve a intentarlo.')
}
