import {useLayoutEffect,useRef} from 'react'
import {ChevronLeft, ChevronRight, EyeOff,type LucideIcon} from 'lucide-react'
import {go,patch,useApp} from '../store'
import {Badge,Button,Empty,IconButton} from './kit'
import './sections.css'
export type Section={key:string;label:string;count?:number;compact?:string;icon?:LucideIcon}
export function Sections({items,selected,label='Secciones'}:{items:Section[];selected:string;label?:string}){
  const {page}=useApp()
  const ref=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    const parent=ref.current
    const node=parent?.querySelector<HTMLElement>('[aria-current]')
    if(parent&&node)parent.scrollLeft=Math.max(0,node.offsetLeft-(parent.clientWidth-node.offsetWidth)/2)
  },[selected])
  return <nav className={'sections'+(items.every(it=>it.icon)?' section-icons':'')} aria-label={label} ref={ref}>{items.map(({label,key,count,compact,icon:Icon})=>
    <a key={key} href={'#/'+page+'?tab='+encodeURIComponent(key)} aria-current={key===selected?'page':undefined}
       onClick={e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();if(key!==selected)go(page,{tab:key})}}>
      {Icon&&<span className="section-symbol" aria-hidden="true"><Icon size={18}/>{!!count&&<Badge>{count}</Badge>}</span>}
      {compact?<><span className="section-long">{label}</span><span className="section-short">{compact}</span></>:label}
      {!!count&&<span className="section-count"><Badge>{count}</Badge></span>}
    </a>
  )}</nav>
}
export function Paginator({total,page,size,onChange}:{total:number;page:number;size:number;onChange:(page:number)=>void}){
  const pages=Math.ceil(total/size)
  if(pages<2)return null
  return <nav className="spread pager" aria-label="Paginación"><small aria-live="polite">{page*size+1}–{Math.min(total,(page+1)*size)} de {total}</small><div className="inline">
    <IconButton icon={ChevronLeft} disabled={!page} onClick={()=>onChange(page-1)} label="Página anterior"/>
    <span>{page+1} / {pages}</span>
    <IconButton icon={ChevronRight} disabled={page>=pages-1} onClick={()=>onChange(page+1)} label="Página siguiente"/>
  </div></nav>
}
export function PrivateNotice({hint='Esta vista contiene importes. Puedes mostrarlos cuando quieras.'}:{hint?:string}){
  return <Empty icon={EyeOff} title="Importes ocultos" hint={hint}><Button onClick={()=>patch({conceal:false})}>Mostrar importes</Button></Empty>
}
