import {useMemo,useSyncExternalStore} from 'react'
import {endpoint} from '../../data/service'
import {previousFilters} from '../../data/aether/previous'
import type {Settings} from '../../domain/model'
import {ensure} from '../../domain/common'
import {commit,getState,notify,useAccount,useBook} from '../../store'

type Presets=Settings['savedFilters']
const changed='flowt:filters'
function subscribe(update:()=>void){
  window.addEventListener('storage',update)
  window.addEventListener(changed,update)
  return ()=>{
    window.removeEventListener('storage',update)
    window.removeEventListener(changed,update)
  }
}
function parse(raw:string|null):Presets{
  if(!raw)return []
  try{
    const list=JSON.parse(raw)
    if(!Array.isArray(list))return []
    return list.filter(item=>typeof item?.id==='string'&&typeof item.name==='string'&&
      ['from','to','walletId','search','kind'].every(field=>typeof item.filters?.[field]==='string'))
  }catch{return []}
}

// La demo ya reside íntegramente en IndexedDB y se borra junto con sus filtros.
// Las demás cuentas conservan sus búsquedas fuera del libro que se envía al servicio.
export function useSavedFilters(){
  const account=useAccount()
  const book=useBook()
  const demo=account.mode==='demo'
  const key='flowt.report-filters.'+JSON.stringify([endpoint,account.mode,account.id])
  const read=()=>{
    try{return demo?null:localStorage.getItem(key)}
    catch{return null}
  }
  const raw=useSyncExternalStore(subscribe,read)
  const legacy=demo||!endpoint?book.settings.savedFilters:undefined
  // Los del front anterior se suman hasta el primer cambio, que ya los deja guardados aquí.
  const imported=key+'.anterior'
  const merge=(current:string|null):Presets=>{
    const own=current===null?legacy??[]:parse(current)
    if(demo||localStorage.getItem(imported))return own
    return [...previousFilters(account.id).filter(old=>!own.some(item=>item.id===old.id)),...own]
  }
  const savedFilters=useMemo(()=>merge(raw),[legacy,raw,account.id,demo])

  async function updateSaved(edit:(items:Presets)=>Presets,message:string){
    const live=getState()
    ensure(live.status==='ready'&&live.account?.id===account.id,'Vuelve a abrir la cuenta para modificar el filtro.')
    if(demo){
      await commit(draft=>{draft.settings.savedFilters=edit(draft.settings.savedFilters??[])},message)
      return
    }
    const next=edit(merge(read()))
    try{localStorage.setItem(key,JSON.stringify(next));localStorage.setItem(imported,'1')}
    catch{throw new Error('No se pudo guardar el filtro en este dispositivo. Revisa el almacenamiento del navegador.')}
    window.dispatchEvent(new Event(changed))
    notify(message)
  }
  return {savedFilters,updateSaved}
}
