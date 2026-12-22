import {useEffect,useRef} from 'react'
import './coast.css'

const shimmer=Array.from({length:24},(_,i)=>({
 x:1090+Math.sin(31*i)*(40+i*3),y:448+i*7.2,w:12+(i*19)%72
}))

function Yacht(){
 return <g transform="translate(1342 529)">
  <g className="cruise">
   <path fill="#fffdf3" d="M-23 -1Q-74 -1 -131 5L-43 3L-142 10L0 5Z" opacity=".8"/>
   <path fill="#061844" opacity=".66" d="M-33 3L32 2L22 7L-29 8L-11 13L20 13L-3 17L-8 22L5 23L-6 28L1 41L-12 33Z"/>
   <g className="hull">
    <path d="M-2 -94V-2" stroke="#1b335c" strokeWidth="2"/>
    <path d="M-5 -81Q-22 -39 -40 -15L-3 -18Z" fill="#fffffa"/>
    <path d="M-5 -81L-6 -19L-17 -18Q-9 -38 -5 -81" fill="#99b7ef"/>
    <path d="M0 -94Q18 -55 29 -15Q17 -20 2 -16Z" fill="var(--sail,#fffef7)"/>
    <path d="M1 -94L7 -17L1 -16Z" fill="#a2bcf3"/>
    <path d="M-42 -9Q-14 -7 33 -12Q28 -1 18 2L-30 1Z" fill="#06193d"/>
    <path d="M-42 -9Q-8 -6 33 -12" stroke="#fff9ed" strokeWidth="3" fill="none"/>
   </g>
   <path d="M-58 1Q-15 5 38 -1Q14 5 -33 5Z" fill="white"/>
  </g>
 </g>
}
// Las gaviotas planean con viento de costa. Cada ala gira desde el hombro,
// sin transformar la silueta del cuerpo ni cruzar el eje del lomo.
function Gull({distant=false}:{distant?:boolean}){
 return <g className={'glider '+(distant?'distant':'near')}>
   <g transform={distant?'scale(.58)':'scale(.88)'}>
    <g className="gull-bank">
      <g className="outer-wing">
        <path fill="#dbe5fd" d="M5 4 C-11 -7 -18 -14 -35 -10 C-52 -7 -65 10 -83 16 C-61 16 -45 2 -32 2 C-22 2 -17 9 -5 11 Z"/>
        <path fill="#fffdf5" d="M2 3 C-10 -7 -22 -14 -36 -10 C-52 -6 -63 6 -83 16 C-56 10 -51 -3 -32 -5 Q-16 -5 -5 9 Z"/>
        <path fill="#4a65ae" d="M-83 16 L-65 8 L-68 11 L-55 7 Q-72 17 -83 16Z"/>
      </g>
      <path fill="#e1e9fa" d="M-37 6 Q-25 8 -11 1 L9 1 Q15 -3 20 -1 Q23 0 25 3 L33 6 L24 6 Q17 7 11 10 Q0 16 -15 10 L-35 15 L-31 10Z"/>
      <path fill="#fffdf2" d="M-36 6 Q-23 7 -10 1 Q-2 -2 9 2 Q16 -5 23 0 L25 4 L17 4 Q10 12 -5 9 Q-17 5 -33 11Z"/>
      <path fill="#edb168" d="M23 2 Q31 4 33 6 L23 5Z"/>
      <circle cx="19" cy="1.7" r="1.25" fill="#243660"/>
      <g className="inner-wing">
        <path fill="#fffefa" d="M-12 5 C-1 -5 7 -24 25 -27 C44 -29 59 -25 83 -38 Q70 -23 44 -18 L32 -13 Q26 -12 23 -6 Q16 7 5 9 Q-4 12 -12 5Z"/>
        <path fill="#eef2ff" d="M-8 7 Q9 4 17 -10 Q22 -19 34 -20 L55 -22 L32 -13 Q25 -11 22 -5 Q12 11 2 10 Q-4 10 -8 7Z"/>
        <path fill="#4766ad" d="M59 -29 Q75 -32 83 -38 Q77 -31 65 -26 L68 -29 L56 -26Z"/>
      </g>
    </g>
   </g>
 </g>
}
function Marine(){
 return <svg className="marine" viewBox="0 0 2172 724" aria-hidden="true">
  {shimmer.map(({x,y,w},i)=><g key={i} transform={'translate('+x+' '+y+')'}>
    <path d={'M-'+w/2+' 0Q0 -4 '+w/2+' 0Q0 3 -'+w/2+' 0'} className="ripple" fill="white" style={{animationDelay:-i*.71+'s'}}/>
  </g>)}
  <Yacht/>
  <g className="birds"><Gull/><Gull distant/></g>
 </svg>
}
export function Coast(){
 const ref=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  if(!ref.current||!window.IntersectionObserver)return
  const io=new IntersectionObserver(([entry])=>entry.target.classList.toggle('still',!entry.isIntersecting))
  io.observe(ref.current)
  return ()=>io.disconnect()
 },[])
 return <div ref={ref} className="coast" aria-hidden="true">
  <div className="scene daypic"><img alt="" src={import.meta.env.BASE_URL+'cobalto-dia.webp'}/></div>
  <div className="scene dusk"><img alt="" src={import.meta.env.BASE_URL+'cobalto-ocaso.webp'}/></div>
  <div className="scene nightpic"><img alt="" src={import.meta.env.BASE_URL+'cobalto-noche.webp'}/><i className="lamp"/></div>
  <div className="scene sky">
   <div className="skyline"><i className="sun-halo"/><i className="sun-disc"/><i className="moon-halo"/><i className="moon-disc"/></div>
   <i className="embers"/><i className="lamp-flash"/><i className="star-bloom"/>
  </div>
  <div className="scene"><Marine/></div>
 </div>
}
