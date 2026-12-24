// El reloj es reversible. El estado financiero y la preferencia del usuario no dependen de él.
type Theme='light'|'dark'
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const root=document.documentElement
const ease=(x:number)=>x*x*(3-2*x)
const phase=(a:number,b:number,t:number)=>ease(Math.max(0,Math.min(1,(t-a)/(b-a))))
const toPercent=(n:number)=>n.toFixed(3)+'%'
const duration=1190
let layer:HTMLElement|null=null, playhead=0, dir=1, raf=0, lastTime=0, target:Theme='light'
let context='', initialized=false
// Las variables del cielo se ponen solo en quien las usa: en el body, cada fotograma recalculaba toda la página.
let skies:HTMLElement[]=[]
// La marea ya muestra la paleta final. Evita que, al retirar su capa,
// las transiciones de los controles vuelvan a interpolar desde el tema anterior.
function setPalette(theme:Theme){
 if(root.dataset.theme===theme)return
 root.classList.add('applying-theme')
 root.dataset.theme=theme
 // Resuelve los colores antes de reactivar las transiciones de interacción.
 void root.offsetWidth
 root.classList.remove('applying-theme')
}

function tideMask(){
 const arc=innerWidth<700?'M-50 -40H1050V1176C658 1060 419 1390 -50 1290Z':'M-50 -40H1050V1060C756 877 645 1220 362 1182S134 1242 -50 1340Z'
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1400" viewBox="0 0 1000 1400" preserveAspectRatio="none"><defs><filter id="silk" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation=".9"/></filter></defs><g transform="translate(1000 0) scale(-1 1)" filter="url(#silk)"><path opacity=".065" d="'+arc+'" transform="translate(0 9)"/><path d="'+arc+'"/></g></svg>'
 return 'url("data:image/svg+xml,'+encodeURIComponent(svg)+'")'
}

function prepare(workspace:HTMLElement){
 // La capa inerte se destruye en cuanto se interactúa con la vista o cambian los permisos.
 const copy=workspace.cloneNode(true) as HTMLElement
 copy.inert=true
 // cloneNode no copia lo escrito, lo elegido ni lo dibujado en los lienzos.
 const fields=workspace.querySelectorAll<HTMLInputElement>('input,textarea,select')
 copy.querySelectorAll<HTMLInputElement>('input,textarea,select').forEach((el,i)=>{
  if(el.type==='file')return
  el.value=fields[i].value
  if(el.type==='checkbox'||el.type==='radio')el.checked=fields[i].checked
 })
 const canvases=workspace.querySelectorAll('canvas')
 copy.querySelectorAll('canvas').forEach((el,i)=>el.getContext('2d')?.drawImage(canvases[i],0,0))
 copy.setAttribute('aria-hidden','true')
 copy.classList.add('tide-overlay')
 copy.querySelectorAll('[id]').forEach(node=>{
  if(node.id==='content')node.classList.add('tide-content')
  node.id='tide-'+node.id
 })
 for(const attr of ['clip-path','fill','stroke','filter','mask']){
  copy.querySelectorAll('['+attr+'^="url(#"]').forEach(node=>node.setAttribute(attr,node.getAttribute(attr)!.replace('url(#','url(#tide-')))
 }
 // Solo se pinta lo que cabe en pantalla: al desplazar o redimensionar la marea termina. `clip` no rompe lo «sticky».
 copy.style.height=scrollY+innerHeight+'px'
 copy.style.overflow='clip'
 copy.style.maskImage=tideMask()
 copy.style.maskSize='100% '+innerHeight*1.68+'px'
 document.body.appendChild(copy)
 root.classList.add('changing')
 setPalette('light')
 const nav=copy.querySelector('.sidebar')
 if(nav)nav.scrollTop=workspace.querySelector('.sidebar')?.scrollTop??0
 layer=copy
 skies=Array.from(document.querySelectorAll<HTMLElement>('.coast .daypic,.coast .nightpic,.coast .dusk,.coast .sky i,.theme-switch'))
 // Sincroniza las aves, el velero y los reflejos con la capa de día.
 const sceneAnimations=(el:HTMLElement)=>el.querySelector('.marine')?.getAnimations({subtree:true}).filter(a=>'animationName' in a)
 const original=sceneAnimations(workspace)
 sceneAnimations(copy)?.forEach((a,i)=>{if(original?.[i])a.currentTime=original[i].currentTime})
}
function draw(t:number){
 if(!layer)return
 // El borde de la marea avanza por el fondo mientras el cielo pasa por la hora dorada.
 const p=(a:number,b:number)=>phase(a,b,t),pulse=(a:number,b:number,c:number)=>p(a,b)*(1-p(b,c))
 const sun=p(.012,.449),moon=p(.444,.883)
 const turn=p(.01,.405)
 const state={
   'sx': toPercent(64.7-(innerWidth<530?-2.68:11.82)*sun),
   'sy': toPercent(16.22+26.6*sun+17.1*sun*sun),
   'mx': toPercent(71.78-7.26*moon),
   'my': toPercent(56.4-61.8*moon+21.64*moon*moon),
   'cover-sun':p(.002,.045), 'cover-moon':1-p(.879,.948),
   sun:p(.002,.053)*(1-p(.378,.46)),
   moon:p(.452,.544)*(1-p(.872,.946)),
   dusk:p(.012,.412),blue:p(.423,.858),
   embers:pulse(.18,.405,.626),flash:pulse(.39,.568,.822)*.66+p(.72,.87)*.4,
   stars:pulse(.635,.804,1)*.65,
   rise:toPercent((turn-1)*110),fall:toPercent(turn*110),
   angle:(turn*90+90*p(.612,.992))+'deg',onlight:p(.1,.32),onmoon:1-p(.02,.24)
 }
 for(const [key,value] of Object.entries(state)) for(const el of skies) el.style.setProperty('--sky-'+key,String(value))
 const sweep=p(.112,.784)
 layer.style.maskPosition='0 '+Math.round(scrollY+(-1.68+1.6*sweep)*innerHeight)+'px'
}
function finish(){
 if(!layer)return
 cancelAnimationFrame(raf)
 layer.remove()
 layer=null
 root.classList.remove('changing')
 for(const el of skies) for(const n of Array.from(el.style)) if(n.startsWith('--sky-'))el.style.removeProperty(n)
 skies=[]
 setPalette(target)
}
function tick(time:number){
 const delta=Math.min(62,Math.max(0,time-lastTime))
 lastTime=time
 playhead=Math.max(0,Math.min(1,playhead+dir*delta/duration))
 draw(playhead)
 if(playhead===Number(dir>0))finish()
 else raf=requestAnimationFrame(tick)
}

export function applyTheme(theme:Theme,scope:string,allow:boolean){
 const changed=target!==theme
 target=theme
 const animate=allow&&initialized&&context===scope&&!reduced.matches&&CSS.supports('mask-image','linear-gradient(black,transparent)')
 context=scope
 initialized=true
 if(animate&&layer){dir=target==='dark'?1:-1;return}
 finish()
 const workspace=document.querySelector<HTMLElement>('.workspace')
 // La marea va en todas las pantallas; el cielo y el faro solo existen en Resumen.
 if(!animate||!changed||!workspace){
  setPalette(theme)
  return
 }
 dir=theme==='dark'?1:-1
 playhead=dir===1?0:1
 prepare(workspace)
 draw(playhead)
 lastTime=performance.now()
 raf=requestAnimationFrame(tick)
}
window.addEventListener('resize',finish)
window.addEventListener('scroll',finish,{passive:true})
window.addEventListener('pointerdown',e=>{if(layer&&!(e.target instanceof Element&&e.target.closest('.theme-switch')))finish()},{capture:true})
window.addEventListener('keydown',e=>{if(layer&&e.key.toLowerCase()!=='d'&&!(e.target instanceof Element&&e.target.closest('.theme-switch')&&['Enter',' '].includes(e.key)))finish()},true)
reduced.addEventListener('change',finish)
document.addEventListener('visibilitychange',()=>{if(document.hidden)finish()})
