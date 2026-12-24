/** Lo que pasa antes de pintar la app publicada: la portada para quien llega sin sesión y las direcciones de la app anterior. */
const SIGNED_IN_HINT='flowt:signed-in'

export function rememberSignedIn(signedIn:boolean){
  try{if(signedIn)localStorage.setItem(SIGNED_IN_HINT,'1');else localStorage.removeItem(SIGNED_IN_HINT)}
  catch{/* sin almacenamiento solo se vuelve a ver la portada */}
}
const hinted=()=>{try{return localStorage.getItem(SIGNED_IN_HINT)==='1'}catch{return false}}

/** La app instalada, quien ya entró y la vuelta de Google (o de Gmail) van directos a Flowt. */
export function shouldOpenLanding(url:URL,installed:boolean){
  return url.pathname==='/'&&!url.hash&&!url.search&&!installed&&!hinted()
}

const OLD:Record<string,string>={
  '/entrar':'acceso','/calendario':'calendario','/nomina':'analisis?tab=habitos','/correos':'bandeja?tab=correos',
  '/ajustes':'ajustes','/ajustes/suscripciones':'suscripciones','/ajustes/bancos':'bancos','/inicio':'resumen','/docs':'documentacion',
}
/** La dirección nueva de una antigua, o nada si no lo era. */
export function oldPathTarget(pathname:string):string|undefined{
  const path=pathname.replace(/\/+$/,'')
  const screen=OLD[path]??(path.startsWith('/ajustes/')?'ajustes':path.startsWith('/docs/')?'documentacion':undefined)
  return screen&&'/#/'+screen
}
