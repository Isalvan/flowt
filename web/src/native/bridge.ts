/** Lo que la app Android añade a la web. Solo se carga dentro de Capacitor. */
import {App} from '@capacitor/app'
import {registerPlugin,SystemBars,SystemBarsStyle} from '@capacitor/core'
import {insideAether} from './platform'
import {disablePush,enablePush} from './push'
import {onSharedImage} from './shareTarget'
import {installWebShare} from './webShare'

// El código nativo lo pone el APK; registrarlo así evita traer el SDK web de Firebase.
const GoogleAuth=registerPlugin<{signInWithGoogle():Promise<{credential?:{idToken?:string}}>;signOut():Promise<void>}>('FirebaseAuthentication')

const Bars=registerPlugin<{setColor(options:{color:string}):Promise<void>}>('Bars')

async function google(purpose:'login'|'recover'){
  if(purpose==='recover')await GoogleAuth.signOut().catch(()=>undefined)
  const token=(await GoogleAuth.signInWithGoogle()).credential?.idToken
  if(!token)throw new Error('Google no ha devuelto credenciales.')
  return {token}
}

/** Atrás cierra lo que esté abierto, luego vuelve de pantalla, y en Resumen sale (dentro de Aether, al Hub). */
function startShell(){
  installWebShare()
  void App.addListener('backButton',({canGoBack})=>{
    if(document.querySelector('[role=dialog],[role=alertdialog],[role=menu]'))
      (document.activeElement??document.body).dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))
    else if(canGoBack&&(insideAether()||!/^(#\/?(resumen)?)?$/.test(location.hash)))history.back()
    else void App.minimizeApp()
  })
  const meta=document.querySelector('meta[name=theme-color]')
  const sync=()=>{
    const color=meta?.getAttribute('content')??'#f4f7fc'
    void SystemBars.setStyle({style:color==='#090f1d'?SystemBarsStyle.Dark:SystemBarsStyle.Light}).catch(()=>undefined)
    // BarsPlugin.java: sin esto el fondo de las barras sigue el tema del móvil, no el de la app.
    void Bars.setColor({color}).catch(()=>undefined)
  }
  sync()
  if(meta)new MutationObserver(sync).observe(meta,{attributes:true,attributeFilter:['content']})
}

window.FlowtNative={
  google,
  registerNotifications:enablePush,
  unregisterNotifications:disablePush,
  receiveShare:callback=>{onSharedImage(callback)},
}
startShell()
