import {rememberSignedIn} from './entry'
import {silenceErrors} from './utils/errors'
import {useEffect,useSyncExternalStore} from 'react'
import type {ReactNode} from 'react'
import type {Account,Book,Settings} from './domain/model'
import {uid, ensure, today} from './domain/common'
import {device,isOnlineAccount,serviceFor,storedAccount,remember,signOutService,ServiceError,type Operation,type Security,type Version} from './data/service'
import {aetherEnabled,toAccount} from './data/aether/service'
import {forgetPin,removePin} from './data/aether/pin'
import {getApiSession,refreshApiSession,startApiSession,subscribeApiSession,takeGoogleReauthResult} from './data/aether/session'
import {hasServerPin,loadSecurity} from './data/security'
import type {Remote} from './data/aether/writes'
import {demo} from './data/catalog'
import {maskAmounts} from './ui/format'
import {syncSubscriptions} from './domain/planning'

export const titles={resumen:'Resumen',movimientos:'Movimientos',carteras:'Carteras',suscripciones:'Suscripciones',calendario:'Calendario',bancos:'Bancos',analisis:'Análisis',prevision:'Previsión',informes:'Informes',bandeja:'Bandeja',ajustes:'Ajustes',documentacion:'Documentación',calculadora:'Calculadora',acceso:'Acceso',autorizar:'Autorizar acceso'}
export type Page=keyof typeof titles
export type DialogOptions={width?:'narrow'|'wide'|'large';description?:string;back?:boolean;onClose?:()=>void}
interface Panel extends DialogOptions{id:string;title:string;content:ReactNode;returnFocus?:HTMLElement}
export type HistoryStatus='idle'|'loading'|'ready'|'error'
export interface Moment{source?:string;destinations:string[];goals:string[]}
type State={
  page:Page;query:URLSearchParams
  status:'loading'|'error'|'public'|'denied'|'locked'|'ready'
  account?:Account;data?:Version;security?:Security;history:HistoryStatus
  afterUnlock?:(()=>void); verification?:boolean; lockPrompt:boolean
  /** La acción que espera necesita el PIN escrito: la huella no sirve. */
  pinOnly?:boolean
  /** Al abrir se ofrece la huella sin tocar nada; después de bloquear a mano, no. */
  autoUnlock?:boolean
  hubUrl?:string
  /** Por qué no se pudo entrar o se cerró la sesión, para la pantalla de acceso. */
  notice?:string
  error?:string;syncError?:string;panels:Panel[]
  toast?:{id:string;error?:boolean;message:string;moment?:Moment}
  theme:'light'|'dark';conceal:boolean;busy:boolean;day:string
}
function currentRoute(){
  const [route,query]=location.hash.replace(/^#\/?/,'').split('?')
  return {page:(Object.hasOwn(titles,route)?route:'resumen') as Page,query:new URLSearchParams(query)}
}
const system=matchMedia('(prefers-color-scheme: dark)')
const resolveTheme=(theme:Settings['theme'])=>theme==='system'?(system.matches?'dark':'light'):theme
let state:State={...currentRoute(),status:'loading',history:'idle',panels:[],lockPrompt:false,theme:resolveTheme((localStorage.getItem('flowt.color') as Settings['theme'])||'light'),conceal:false,busy:false,day:today()}
const listeners=new Set<()=>void>()
const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn)}}
export function getState(){return state}
export function useApp(){return useSyncExternalStore(subscribe,getState)}
export const useBook=()=>useApp().data!.book
export const useAccount=()=>useApp().account!
export function patch(part:Partial<State>){
  state={...state,...part}
  maskAmounts(state.conceal)
  listeners.forEach(fn=>fn())
}
export function message(e:unknown){return e instanceof Error?e.message:'Ha ocurrido un error. Vuelve a intentarlo.'}
let toastTimer:ReturnType<typeof setTimeout>
export function notify(message:string,error=false,moment?:Moment){
  clearTimeout(toastTimer)
  patch({toast:{id:uid(),error,message,moment}})
  toastTimer=setTimeout(()=>patch({toast:undefined}),error?6200:moment?4700:3500)
}
export const fail=(e:unknown)=>notify(message(e),true)
export function openDialog(title:string,content:ReactNode,options:DialogOptions={}){
  const focused=document.activeElement
  const menu=focused?.closest('[role=menu]')?.getAttribute('aria-labelledby')
  const trigger=menu?document.getElementById(menu):focused
  const returnFocus=trigger instanceof HTMLElement&&trigger!==document.body?trigger:undefined
  patch({toast:undefined,panels:[...state.panels,{id:uid(),title,content,returnFocus,...options}]})
}
export function closeDialog(all=false){
  const closed=all?state.panels:state.panels.slice(-1)
  patch({panels:all?[]:state.panels.slice(0,-1)})
  for(const p of closed)p.onClose?.()
}
export function go(page:Page,query:Record<string,string>={},replace=false){
  const search=new URLSearchParams(query).toString()
  const url='#/'+page+(search?'?'+search:'')
  if(replace)history.replaceState(null,'',url)
  else if(location.hash!==url)history.pushState(null,'',url)
  route()
}
function route(){
  const next=currentRoute()
  const keepTabs=state.page===next.page&&document.activeElement?.closest('.sections')
  if(state.panels.length)closeDialog(true)
  patch(next)
  if(keepTabs)return
  window.scrollTo({top:0,behavior:'instant'})
  requestAnimationFrame(()=>document.querySelector<HTMLElement>('#content')?.focus({preventScroll:true}))
}
window.addEventListener('hashchange',route)
let stopWatching=()=>{}
let generation=0
function applyVersion(v:Version,part:Partial<State>={}){
  if(v.id!==state.account?.id)return
  if(state.data&&v.version<state.data.version)return
  const theme=resolveTheme(v.book.settings.theme)
  localStorage.setItem('flowt.color',theme)
  patch({data:v,theme,syncError:undefined,...part})
}
system.addEventListener('change',()=>{if(state.data?.book.settings.theme==='system')patch({theme:resolveTheme('system')})})
export async function refresh(){
  const a=state.account,epoch=generation
  if(!a)return
  try{
    const security=await loadSecurity(a)
    if(epoch!==generation)return
    if(state.security?.digest!==security.digest&&security.digest&&state.status==='ready')lock()
    patch({security})
    if(state.status!=='ready')return
    const service=serviceFor(a)
    const v=state.history==='ready'?await service.history(a):await service.load(a)
    if(epoch===generation&&state.status==='ready')applyVersion(v)
  }catch(e){if(epoch===generation)patch({syncError:message(e)})}
}
async function loadUnlocked(a:Account,epoch:number){
  const v=await serviceFor(a).load(a)
  if(generation!==epoch)return
  ensure(v.id===a.id,'La sesión ha cambiado. Vuelve a identificarte.')
  applyVersion(v,{status:'ready',history:isOnlineAccount(a)?'idle':'ready',lockPrompt:false,verification:false,error:undefined,afterUnlock:undefined})
  if(window.FlowtNative&&isOnlineAccount(a)&&v.book.settings.notifications!==false)void window.FlowtNative.registerNotifications().catch(e=>console.error('Push could not be enabled:',e))
  if(!(aetherEnabled&&isOnlineAccount(a))&&v.book.subscriptions.some(s=>s.cancelOn&&s.cancelOn<=today()))await commit(()=>{})
}
export async function signIn(a:Account,recovered=false){
  stopWatching()
  const epoch=++generation
  patch({status:'loading',data:undefined,account:a,security:undefined,toast:undefined,syncError:undefined,history:'idle',panels:[],conceal:false,busy:false,error:undefined,verification:false,afterUnlock:undefined})
  remember(a)
  silenceErrors(a.mode==='demo')
  if(hasServerPin(a)){await openServerAccount(a,epoch);return}
  const s=await loadSecurity(a)
  if(epoch!==generation)return
  patch({security:s})
  stopWatching=serviceFor(a).watch(a,()=>void refresh())
  if(state.page==='acceso')go('resumen',{},true)
  if(s.digest||(recovered&&a.mode!=='demo')){patch({status:'locked',lockPrompt:true});return}
  await loadUnlocked(a,epoch)
}
const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
/**
 * Con aether-backend siempre se abre bloqueado. Hasta que el servidor dice si hay PIN se sigue
 * preguntando (2 s, 4 s… hasta 30 s): nunca se supone que no hay ni se ofrece crear otro.
 */
async function openServerAccount(a:Account,epoch:number){
  if(state.page==='acceso')go('resumen',{},true)
  patch({status:'locked',lockPrompt:true,autoUnlock:true,notice:undefined})
  stopWatching=serviceFor(a).watch(a,()=>void refresh())
  let security:Security|undefined
  for(let attempt=0;!security;attempt++){
    try{security=await loadSecurity(a)}
    catch{
      if(epoch!==generation)return
      await pause(Math.min(30_000,2_000*2**attempt))
    }
    if(epoch!==generation)return
  }
  const reauth=takeGoogleReauthResult()
  if(reauth?.ok&&security.digest){
    try{security=await removePin(a.id,true)}
    catch{notify('No se pudo verificar la identidad.',true)}
  }else if(reauth&&!reauth.ok)notify(reauth.message,true)
  if(epoch===generation)patch({security,...(reauth?{autoUnlock:false}:{})})
}
function leave(part:Partial<State>){
  ++generation;stopWatching();forgetPin()
  patch({account:undefined,data:undefined,security:undefined,panels:[],toast:undefined,lockPrompt:false,afterUnlock:undefined,verification:false,error:undefined,notice:undefined,conceal:false,history:'idle',busy:false,...part})
}
/** La sesión de Aether manda: cambia de cuenta, se cierra o pierde el acceso aunque Flowt esté abierto. */
function followSession(){
  const {status,user,error,hubUrl}=getApiSession()
  if(state.account?.id===demo.id)return
  patch({hubUrl:hubUrl??undefined})
  if(status!=='loading'&&status!=='error')rememberSignedIn(status==='signed-in')
  if(status==='signed-in'&&user){
    if(state.account?.id!==user.id)void signIn(toAccount(user),true).catch(e=>patch({status:'error',error:message(e)}))
  }else if(status==='loading')leave({status:'loading'})
  else if(status==='no-access')leave({status:'denied'})
  else if(status==='error')leave({status:'error',error:error??undefined})
  else leave({status:'public',notice:error??undefined})
}
let following=false
function startSession(){
  if(following){void refreshApiSession();return}
  following=true
  subscribeApiSession(followSession)
  startApiSession()
}
export async function boot(){
  patch({status:'loading',error:undefined})
  try{
    const a=await storedAccount()
    if(aetherEnabled&&!a){startSession();return}
    if(a)await signIn(a,true)
    else patch({status:'public',account:undefined,data:undefined})
  }catch(e){patch({status:'error',error:message(e)})}
}
export async function logout(keepRoute=false){
  const a=state.account
  if(aetherEnabled&&(!a||hasServerPin(a))){
    // Si el servidor no confirma el cierre, la sesión sigue abierta y se dice.
    if(a&&window.FlowtNative)await window.FlowtNative.unregisterNotifications().catch(()=>{})
    await signOutService()
    if(!keepRoute)go('acceso',{},true)
    return
  }
  if(a&&isOnlineAccount(a)){
    if(window.FlowtNative)await window.FlowtNative.unregisterNotifications()
    await signOutService()
  }
  ++generation;stopWatching();remember()
  patch({status:'public',account:undefined,data:undefined,security:undefined,panels:[],toast:undefined,lockPrompt:false,afterUnlock:undefined,verification:false,error:undefined,conceal:false,history:'idle'})
  if(!keepRoute)go('acceso',{},true)
  // Al salir de la demo puede haber una sesión de Aether abierta: se entra con ella.
  if(aetherEnabled){localStorage.removeItem('flowt.account');startSession()}
}
export async function resetDemo(){ensure(state.account?.id===demo.id,'Esta opción solo está disponible en la demo.');await device.resetDemo();go('resumen');await signIn(demo)}
export function lock(next?:()=>void,verification=false,pinOnly=false){
  if(!state.account)return
  forgetPin()
  patch({status:'locked',afterUnlock:next,lockPrompt:true,verification,pinOnly,autoUnlock:false,toast:undefined,conceal:false,panels:verification?state.panels:[]})
}
export function cancelUnlock(){
  if(state.verification)patch({status:'ready',verification:false,afterUnlock:undefined,lockPrompt:false})
  else patch({afterUnlock:undefined,lockPrompt:false})
}
export function protect(next:()=>void,pinOnly=false){
  if(state.security?.digest||state.status==='locked')lock(next,state.status==='ready',pinOnly)
  else next()
}
export async function unlock(){
  const {account:a,afterUnlock,verification}=state
  if(!a)return
  if(!verification)await loadUnlocked(a,generation)
  else patch({status:'ready',verification:false,afterUnlock:undefined,lockPrompt:false})
  if(state.status==='ready'&&state.account?.id===a.id)afterUnlock?.()
}
let updates=Promise.resolve()
/**
 * Aplica una operación sobre el libro. Con aether-backend, `remote` es la llamada propia de las
 * operaciones que el servidor calcula (traspasos, préstamos, retirar carteras…).
 */
export function commit(op:Operation,success?:string,transfer=false,remote?:Remote){
  const epoch=generation
  const run=async()=>{
    const {account,data,status}=state
    ensure(epoch===generation&&account&&data&&status==='ready','Desbloquea Flowt para continuar.')
    patch({busy:true})
    try{
      const result=await serviceFor(account).update(account,data.version,b=>{
        op(b)
        // Con aether-backend las bajas y la reserva de cuotas las aplica el servidor.
        if(!aetherEnabled||!isOnlineAccount(account))syncSubscriptions(b)
      },remote)
      if(epoch===generation&&state.status==='ready'){
        applyVersion(result)
        const previous=new Map(data.book.wallets.map(w=>[w.id,w]))
        const changed=result.book.wallets.filter(w=>w.active&&previous.get(w.id)?.active)
        const goals=changed.filter(w=>w.goal&&w.goal===previous.get(w.id)?.goal&&w.balance>=w.goal&&previous.get(w.id)!.balance<w.goal).map(w=>w.id)
        const source=transfer?changed.find(w=>w.balance<previous.get(w.id)!.balance)?.id:undefined
        const destinations=transfer?changed.filter(w=>w.balance>previous.get(w.id)!.balance).map(w=>w.id):[]
        if(goals.length||source)notify(success??'Saldo actualizado',false,{source,destinations,goals})
        else if(success)notify(success)
      }
    }catch(e){if((e as {status?:number})?.status===409)await refresh();throw e}
    finally{if(epoch===generation)patch({busy:false})}
  }
  const task=updates.then(run)
  updates=task.catch(()=>{})
  return task
}
export function change(op:Operation,success?:string){void commit(op,success).catch(fail)}
export const preference=(values:Partial<Settings>,success?:string)=>change(b=>Object.assign(b.settings,values),success)
export const toggleTheme=()=>{
  const theme=state.theme==='light'?'dark':'light'
  if(state.status==='ready')preference({theme})
  else{localStorage.setItem('flowt.color',theme);patch({theme})}
}
export async function loadHistory(){
  const {account:a,status,history}=state,epoch=generation
  if(!a||status!=='ready'||history==='loading'||history==='ready')return
  patch({history:'loading'})
  try{
    const next=await serviceFor(a).history(a)
    if(epoch===generation&&state.status==='ready'){
      ensure(next.id===a.id&&next.version>=(state.data?.version??0),'El historial está desactualizado.')
      next.book.movements=[...new Map(next.book.movements.map(m=>[m.id,m])).values()]
      applyVersion(next,{history:'ready'})
    }
  }catch{if(generation===epoch)patch({history:'error'})}
}
export function useHistory(enabled=true){
  const {history}=useApp()
  useEffect(()=>{if(enabled&&history==='idle')void loadHistory()},[enabled,history])
  return history
}
function onTick(){
  if(today()===state.day)return
  patch({day:today()})
  if(state.status==='ready'&&!(aetherEnabled&&state.account&&isOnlineAccount(state.account))&&state.data?.book.subscriptions.some(s=>s.cancelOn&&s.cancelOn<=today()))change(()=>{})
}
setInterval(onTick,30000)
window.addEventListener('online',()=>void refresh())
document.addEventListener('visibilitychange',()=>{if(!document.hidden){onTick();void refresh()}})
