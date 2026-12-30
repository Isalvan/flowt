/**
 * Flowt Wrapped en historias, traído del front anterior (`../src/components/wrapped`): los cálculos
 * son los mismos (`../src/utils/wrapped`) y lo visto se apunta en la misma clave de este navegador.
 */
import {useCallback,useMemo,useState} from 'react'
import {Sparkles} from 'lucide-react'
import {availableWrappeds,featuredWrapped,type WrappedPeriod} from '../../../../src/utils/wrapped'
import {periodRangeLabel,type InicioPeriodo} from '../../../../src/utils/periods'
import {categoryLabel as codeLabel} from '../../../../src/utils/movementSuggestions'
import {legacyMovements} from '../../domain/legacy'
import {closeDialog,openDialog,useApp,useBook,useHistory} from '../../store'
import {Button,Panel,Row} from '../../ui/kit'
import {WrappedStories} from './WrappedStories'

const seenKey=(user:string)=>'flowt:wrapped-seen:'+user
function readSeen(user:string):string[]{
  try{const list:unknown=JSON.parse(localStorage.getItem(seenKey(user))??'[]');return Array.isArray(list)?list.filter(k=>typeof k==='string'):[]}
  catch{return []}
}

function useWrapped(){
  const b=useBook()
  const {account,conceal}=useApp()
  const history=useHistory()
  const user=account?.id??'demo'
  const movimientos=useMemo(()=>legacyMovements(b),[b])
  const inicio:InicioPeriodo=b.settings.period==='salary'?'nomina':b.settings.period
  const [seen,setSeen]=useState(()=>readSeen(user))
  const [period,setPeriod]=useState<WrappedPeriod>()
  // La categoría llega como código del servidor o como id de una propia.
  const label=useCallback((id:string)=>{
    const code=b.movements.find(m=>m.categoryCode===id)?.categoryId
    return b.categories.find(c=>c.id===(code??id))?.name??codeLabel(id)
  },[b])
  function open(next:WrappedPeriod){
    const list=[...new Set([...readSeen(user),next.key])]
    try{localStorage.setItem(seenKey(user),JSON.stringify(list))}catch{/* sin almacenamiento solo se pierde la marca */}
    setSeen(list);setPeriod(next)
  }
  // Con los importes ocultos no se enseña, como en el front anterior.
  const stories=period&&!conceal
    ? <WrappedStories period={period} movimientos={movimientos} categoryLabel={label} onClose={()=>setPeriod(undefined)}/>
    : null
  return {ready:history==='ready'&&!conceal,movimientos,inicio,seen,open,stories}
}

function Selector({periods,onPick}:{periods:WrappedPeriod[];onPick:(p:WrappedPeriod)=>void}){
  if(!periods.length)return <p className="muted">Todavía no hay períodos cerrados con suficientes movimientos para generar un Wrapped.</p>
  const row=(p:WrappedPeriod)=><Row key={p.key} icon={<Sparkles size={18}/>}
    title={p.scope==='anio'?`Tu ${p.label} en Flowt`:p.label.charAt(0).toUpperCase()+p.label.slice(1)}
    description={p.scope==='anio'?(p.parcial?'Resumen del año hasta hoy':'Resumen anual completo'):periodRangeLabel(p)}
    onClick={()=>{closeDialog();onPick(p)}}/>
  const groups:[string,WrappedPeriod[]][]=[['Anual',periods.filter(p=>p.scope==='anio')],['Mensual',periods.filter(p=>p.scope==='mes')]]
  return <div className="flow">{groups.map(([name,list])=>list.length
    ?<section key={name}><h3>{name}</h3><div className="list">{list.map(row)}</div></section>:null)}</div>
}

/** Aviso del Wrapped recién cerrado y sin ver; con `always`, además la entrada a todos los demás. */
export function WrappedBanner({always=false}:{always?:boolean}){
  const w=useWrapped()
  const pending=useMemo(()=>w.ready?featuredWrapped(w.movimientos,new Date(),w.inicio,w.seen):null,[w.ready,w.movimientos,w.inicio,w.seen])
  if(!w.ready||(!pending&&!always))return w.stories
  const all=()=>openDialog('Flowt Wrapped',<Selector periods={availableWrappeds(w.movimientos,new Date(),w.inicio)} onPick={w.open}/>,{width:'narrow'})
  return <>
    <Panel className="wrapped-banner" title="Flowt Wrapped">
      <div className="spread wrap">
        <p className="muted">{pending?`Tu ${pending.label}${pending.parcial?' (hasta hoy)':''} ya está listo en formato historias.`:'Tus meses y tus años contados en formato historias.'}</p>
        <div className="inline wrap">
          {pending&&<Button variant="primary" icon={Sparkles} onClick={()=>w.open(pending)}>Ver mi {pending.label}</Button>}
          {always&&<Button icon={Sparkles} onClick={all}>Ver todos</Button>}
        </div>
      </div>
    </Panel>
    {w.stories}
  </>
}
