import {createRoot} from 'react-dom/client'
import './styles/base.css'
import './styles/forms.css'
import {App} from './App'
import './styles/motion.css'
import {boot,fail,getState,notify} from './store'
import {device} from './data/service'
import {scanTicket} from './actions'
import {oldPathTarget,shouldOpenLanding} from './entry'
import {startErrors} from './utils/errors'
import {gmailReturned} from './pages/settings/MailTab'

createRoot(document.getElementById('root')!).render(<App/>)
async function init(){
  // Los asistentes piden permiso en `/conectar?…`; aquí esa pantalla es `#/autorizar?…`.
  const base=import.meta.env.BASE_URL
  if(location.pathname.replace(/\/$/,'')===base+'conectar')history.replaceState(null,'',base+'#/autorizar'+location.search)
  const gmail=new URL(location.href).searchParams.get('gmail')
  if(gmail){
    gmailReturned(gmail)
    const url=new URL(location.href);url.searchParams.delete('gmail');url.hash='#/ajustes?tab=correos'
    history.replaceState(null,'',url)
  }
  const shared=new URL(location.href).searchParams.get('ticket')
  // Publicado bajo una subruta (p. ej. pruebas en /nuevo/) no se registra: el worker de la raíz es de otra app.
  if('serviceWorker'in navigator&&import.meta.env.BASE_URL==='/')navigator.serviceWorker.register('/sw.js').catch(()=>{})
  if(shared){
    try{
      if(shared==='error')throw new Error('Elige una imagen de hasta 20 MB.')
      const cache=await caches.open('flowt-ticket-queue')
      const data=await cache.match('/ticket-pendiente')
      if(data){
        const blob=await data.blob()
        await device.keepShare(new File([blob],'ticket',{type:blob.type}))
        await cache.delete('/ticket-pendiente')
      }
    }catch(e){fail(e)}
    const url=new URL(location.href);url.searchParams.delete('ticket');history.replaceState(null,'',url)
  }
  if('Capacitor' in window)await import('./native/bridge')
  window.FlowtNative?.receiveShare?.(file=>{
    if(getState().status==='ready')scanTicket(file)
    else void device.keepShare(file).catch(fail)
  })
  await boot()
  if(shared==='error')notify('No se pudo recibir el ticket. Prueba con otra imagen.',true)
}
const installed='Capacitor' in window||matchMedia('(display-mode: standalone)').matches
const moved=import.meta.env.BASE_URL==='/'?oldPathTarget(location.pathname):undefined
if(moved)history.replaceState(null,'',moved.replace('#',location.search+'#'))
startErrors(import.meta.env.VITE_SENTRY_DSN,import.meta.env.VITE_RELEASE)
if(import.meta.env.PROD&&import.meta.env.VITE_DATA_SOURCE==='api'&&!moved&&shouldOpenLanding(new URL(location.href),installed))location.replace('/landing/index.html')
else void init()
