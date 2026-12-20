import {useEffect,useId,useRef,useState} from 'react'
import {Download,Image,Share2,Waypoints,RotateCcw} from 'lucide-react'
import type {MoneyFlow as Flow,Branch} from '../domain/flow'
import {publicBranches} from '../domain/flow'
import {drawFlow,flowLayout,fraction} from './flowDrawing'
import {useApp,openDialog,notify,fail,message} from '../store'
import {Button,Empty,Loading,Note,Panel} from '../ui/kit'
import {download,money} from '../ui/format'
import './money-flow.css'

function FlowPreview({flow,period}:{flow:Flow;period:string}){
  const {theme}=useApp()
  const ref=useRef<HTMLCanvasElement>(null)
  const [file,setFile]=useState<File>()
  const [error,setError]=useState('')
  const [attempt,retry]=useState(0)
  useEffect(()=>{
    let current=true
    const render=async()=>{
      setFile(undefined);setError('')
      await document.fonts.ready
      const canvas=ref.current
      if(!canvas||!current)return
      drawFlow(canvas,publicBranches(flow.sources),publicBranches(flow.destinations),period,theme==='dark')
      canvas.toBlob(blob=>{
        if(!current)return
        if(!blob){setError('No se pudo preparar el PNG.');return}
        setFile(new File([blob],'Flowt-recorrido.png',{type:'image/png'}))
      },'image/png')
    }
    void render().catch(e=>{if(current)setError(message(e))})
    return ()=>{current=false}
  },[attempt,flow,period,theme])
  const share=async()=>{
    if(!file)return
    try{await navigator.share({files:[file],title:'El recorrido del dinero'})}
    catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))fail(e)}
  }
  const canShare=!!file&&typeof navigator.share==='function'&&navigator.canShare?.({files:[file]})
  return <div className="flow">
    <p className="muted small">Así se verá tu imagen. Solo incluye el período, las categorías y los porcentajes. Los nombres personalizados se sustituyen por etiquetas genéricas.</p>
    <canvas className="flow-print" aria-label={'Vista previa del recorrido en porcentajes · '+period} ref={ref} role="img"/>
    {error?<Note tone="error" action={<Button size="sm" icon={RotateCcw} onClick={()=>retry(attempt+1)}>Reintentar</Button>}>{error}</Note>:!file?<Loading label="Preparando la imagen…"/>:null}
    <div className="inline wrap"><Button disabled={!file} variant="primary" icon={Download} onClick={()=>{if(file){download(file,file.name);notify('Descarga del PNG iniciada')}}}>Descargar PNG</Button>
      {canShare&&<Button icon={Share2} onClick={()=>void share()}>Compartir</Button>}
    </div>
  </div>
}
export function MoneyFlow({flow,period,select}:{flow:Flow;period:string;select:(item:Branch)=>void}){
  const graph=flowLayout(flow.sources,flow.destinations)
  const id=useId().replace(/:/g,'')
  const [active,setActive]=useState<number>()
  const [unit,setUnit]=useState<'percent'|'amount'>('amount')
  const {conceal}=useApp()
  const shares=unit==='percent'||conceal
  function tap(node:Branch){
    if(node.rows.length)select(node)
    else openDialog(node.name,<div className="flow"><h2>{money(node.amount)} · {fraction(node.share)}</h2><p>{node.id==='reserve'?'Los gastos han superado los ingresos del período. Esta parte ha salido del saldo que ya tenías.':'Es la parte del ingreso que queda al descontar los gastos netos del período. Los traspasos entre carteras no alteran este importe.'}</p></div>,{width:'narrow'})
  }
  return <Panel className="river-panel" title="El recorrido del dinero" subtitle={period} action={flow.total>0&&<div className="inline wrap">
    {!conceal&&<div className="segmented river-unit" role="group" aria-label="Unidad del recorrido">{(['amount','percent'] as const).map(u=><button type="button" aria-label={u==='amount'?'Importes':'Porcentajes'} key={u} aria-pressed={unit===u} onClick={()=>setUnit(u)}>{u==='amount'?'€':'%'}</button>)}</div>}
    <Button size="sm" icon={Image} onClick={()=>openDialog('Vista previa para compartir',<FlowPreview flow={flow} period={period}/>,{width:'large'})}>Ver imagen</Button></div>}>
    {!flow.total?<Empty title="Sin flujo de dinero" hint="Aquí verás cómo se distribuyen tus ingresos en cuanto haya actividad externa." icon={Waypoints}/>:<>
    <div className="river" style={{height:graph.height}}>
      <svg viewBox={'0 0 560 '+graph.height} preserveAspectRatio="none" aria-hidden>
        <defs>{graph.nodes.map(({x0,x1,item},i)=><linearGradient key={i} gradientUnits="userSpaceOnUse" id={id+'-fill-'+i} x1={x0} x2={x1} y1="0" y2="0"><stop offset="0" stopColor={item.color}/><stop offset="1" stopColor="var(--chart)"/></linearGradient>)}</defs>
        {graph.nodes.map((n,i)=><g key={n.item.id} className={active!==undefined&&active!==i&&graph.nodes[active]?.source===n.source?'faded':active===i?'hot':''}
          onMouseEnter={()=>setActive(i)} onMouseLeave={()=>setActive(undefined)} onClick={()=>tap(n.item)}>
          <path fill={'url(#'+id+'-fill-'+i+')'} d={n.path}/>
          <rect x={n.x0-4} width={8} y={n.middle-n.barHeight/2} height={n.barHeight} rx={4} fill={n.item.color}/>
        </g>)}
        <rect x={211} width={8} y={graph.first} height={graph.ribbon} rx={4} fill="var(--chart)"/>
      </svg>
      {graph.nodes.map(({item,source,middle},i)=><button type="button" className={'river-node '+(source?'source':'destination')+(active===i?' hot':'')} key={item.id} style={{top:middle}}
        onMouseEnter={()=>setActive(i)} onMouseLeave={()=>setActive(undefined)} onFocus={()=>setActive(i)} onBlur={()=>setActive(undefined)} onClick={()=>tap(item)} title={item.name+' · '+fraction(item.share)}
        aria-description={shares?(conceal?undefined:money(item.amount)):fraction(item.share)}>
        <strong>{item.name}</strong><span>{shares?fraction(item.share):money(item.amount)}</span>
      </button>)}
    </div>
    <div className="panel-footer river-foot"><small>Los porcentajes se calculan sobre el total disponible, incluido el ahorro previo que hayas usado.</small><strong>{shares?'100 %':money(flow.total)}</strong></div>
    </>}
  </Panel>
}
