import Dexie, {type EntityTable} from 'dexie'
import type { Account, Book, Connection, Ticket } from '../domain/model'
import { ensure,uid } from '../domain/common'
import {demo,localGoogle,localPass} from './catalog'
import {createSample} from './seed'
import * as aether from './aether/service'
import type {Remote} from './aether/writes'

/** Puerto de datos. El servicio real identifica la cuenta por cookie, nunca por el correo del cliente. */
export interface Version {id:string;version:number;book:Book}
export type Operation=(b:Book)=>void
export type SubscriptionRequest={id:string;app:string;destination:string;write:boolean}
export interface Security {
  id:string;digest?:string;salt?:string;attempts:number;until:number;credential?:string
}
export interface DataService {
  load(a:Account):Promise<Version>
  update(a:Account,version:number,op:Operation,remote?:Remote):Promise<Version>
  watch(a:Account,refresh:()=>void):()=>void
  history(a:Account):Promise<Version>
}
export const endpoint=(import.meta.env.VITE_FLOWT_API??'').trim().replace(/\/$/,'')
export const assistantURL=(import.meta.env.VITE_FLOWT_CONNECTOR??'').trim()
export const hasReviews=import.meta.env.VITE_FLOWT_REVIEWS!=='false'
/** Hay un servicio real detrás: el antiguo de `/book` o aether-backend (`VITE_DATA_SOURCE=api`). */
export const hasService=!!endpoint||aether.aetherEnabled
export const isOnlineAccount=(a:Account)=>a.mode!=='demo'&&hasService
export class ServiceError extends Error {
  status:number
  constructor(message:string,status=0){super(message);this.status=status}
}
export async function api<T>(path:string,method='GET',data?:unknown,signal?:AbortSignal):Promise<T> {
  if(!endpoint)throw new ServiceError('Configura el servicio para continuar.')
  let res:Response
  const body=data instanceof FormData?data:data!==undefined?JSON.stringify(data):undefined
  try{
    res=await fetch(endpoint+path,{method,signal:signal??AbortSignal.timeout(20000),credentials:'include',headers:typeof body==='string'?{'Content-Type':'application/json'}:undefined,body})
  }catch{throw new ServiceError('No se pudo conectar. Comprueba tu conexión y vuelve a intentarlo.')}
  if(!res.ok){
    const messages:Record<number,string>={401:'Vuelve a identificarte para continuar.',403:'Esta cuenta no tiene acceso a Flowt.',409:'Los datos han cambiado en otra sesión. Revisa los cambios e inténtalo de nuevo.',429:'Demasiados intentos. Espera un momento antes de volver a probar.'}
    const details=await res.json().catch(()=>({}))
    throw new ServiceError(messages[res.status]??details.message??'El servicio no está disponible. Inténtalo más tarde.',res.status)
  }
  if(res.status===204)return undefined as T
  return res.json()
}
const db=new Dexie('flowt_local_v1') as Dexie&{books:EntityTable<Version,'id'>;security:EntityTable<Security,'id'>;shared:EntityTable<{id:string;image:File},'id'>}
db.version(1).stores({books:'id',security:'id',shared:'id'})
const bus=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('flowt.books'):null
export const device={
  async security(id:string):Promise<Security>{return await db.security.get(id)??{id,attempts:0,until:0}},
  async secure(s:Security){await db.security.put(s);bus?.postMessage({id:s.id,security:true})},
  async keepShare(image:File){await db.shared.put({id:'ticket',image})},
  async shared(){return (await db.shared.get('ticket'))?.image},
  async clearShare(){await db.shared.delete('ticket')},
  async resetDemo(){await db.transaction('rw',db.books,db.security,async()=>{await db.books.delete(demo.id);await db.security.delete(demo.id)});bus?.postMessage({id:demo.id})},
}
function watchDevice(a:Account,callback:()=>void){
  const receive=(e:MessageEvent)=>{if(e.data.id===a.id)callback()}
  bus?.addEventListener('message',receive)
  return ()=>bus?.removeEventListener('message',receive)
}
const local:DataService={
  async load(a){
    return db.transaction('rw',db.books,async()=>{
      const v=await db.books.get(a.id)
      if(v)return v
      const book=createSample()
      if(a.id===localPass.id){
        book.connections=[];book.mail=[];book.revisions=[]
      }
      if(a.id!==demo.id){
        book.mail=book.mail.map(m=>({...m,body:m.body.replace('Clara',a.name.split(' ')[0]),html:m.html?.replace('Clara',a.name.split(' ')[0])}))
      }
      const initial={id:a.id,version:1,book}
      await db.books.put(initial)
      return initial
    })
  },
  async update(a,version,op){
    const next=await db.transaction('rw',db.books,async()=>{
      const v=await db.books.get(a.id)
      ensure(v,'No se ha podido abrir esta cuenta.')
      if(v.version!==version)throw new ServiceError('Otra pestaña ha cambiado los datos. Vuelve a revisar la operación.',409)
      op(v.book)
      v.version++
      await db.books.put(v)
      return v
    })
    bus?.postMessage({id:a.id,version:next.version})
    return next
  },
  watch:watchDevice,
  async history(a){return this.load(a)}
}

const online:DataService={
  async load(){return api<Version>('/book')},
  async history(){return api<Version>('/book?history=all')},
  async update(a,version,op){
    const current=await this.history(a)
    if(current.version!==version)throw new ServiceError('Los datos han cambiado en otra sesión. Revisa los cambios.',409)
    op(current.book)
    const {savedFilters:localFilters,...settings}=current.book.settings
    return api<Version>('/book','PUT',{version,book:{...current.book,settings},requestId:uid()})
  },
  watch(a,refresh){
    const sub=new EventSource(endpoint+'/events',{withCredentials:true})
    sub.onmessage=refresh
    sub.addEventListener('bank-mail',refresh)
    const stop=watchDevice(a,refresh)
    return ()=>{stop();sub.close()}
  }
}
const backend:DataService={
  load:a=>aether.loadBook(a),
  history:a=>aether.loadBook(a,true),
  update:(a,version,op,remote)=>aether.updateBook(a,version,op,remote),
  watch(a,refresh){
    const stop=aether.watchBook(refresh)
    const stopDevice=watchDevice(a,refresh)
    return ()=>{stop();stopDevice()}
  }
}
export const serviceFor=(a:Account)=>!isOnlineAccount(a)?local:aether.aetherEnabled?backend:online
const sessionKey='flowt.account'
export const remember=(a?:Account)=>localStorage.setItem(sessionKey,a?(isOnlineAccount(a)?'service':a.id):'signed-out')
export const storedAccount=async():Promise<Account|undefined>=>{
  const id=localStorage.getItem(sessionKey)
  if(aether.aetherEnabled){
    if(id===demo.id)return demo
    if(id==='signed-out')return undefined
    return aether.currentAccount()
  }
  if(endpoint&&(!id||id==='service')){
    try{return await api<Account>('/session')}
    catch(e){if(!(e instanceof ServiceError)||e.status!==401)throw e;return undefined}
  }
  if(id===null||id===demo.id)return demo
  if(!endpoint)return [localPass,localGoogle].find(a=>a.id===id)
}
export async function passwordLogin(username:string,password:string){
  if(aether.aetherEnabled)return aether.passwordSignIn(username,password)
  if(endpoint)return api<Account>('/auth/password','POST',{username,password})
  if(!navigator.onLine)throw new ServiceError('No hay conexión. Vuelve a intentarlo cuando recuperes la red.')
  const now=Date.now(),key='flowt.login.limit'
  const {attempts,until}=JSON.parse(localStorage.getItem(key)??'{"attempts":0,"until":0}')
  if(until>now)throw new ServiceError('Demasiados intentos. Vuelve a probar en '+Math.ceil((until-now)/1000)+' s.',429)
  if(username.trim().toLowerCase()!=='mar'||password!=='costa2026'){
    localStorage.setItem(key,JSON.stringify({attempts:(attempts+1)%5,until:attempts===4?now+30000:0}))
    throw new ServiceError(attempts===4?'Demasiados intentos. Espera 30 segundos.':'Este usuario o contraseña no tiene acceso.',attempts===4?429:403)
  }
  localStorage.removeItem(key)
  return localPass
}
declare global {
  interface Window {FlowtNative?: {
    google:(purpose:'login'|'recover')=>Promise<{token:string}>
    registerNotifications:()=>Promise<string>
    unregisterNotifications:()=>Promise<void>
    receiveShare?:(callback:(image:File)=>void)=>void
  }}
}
export async function googleLogin(purpose:'login'|'recover'):Promise<Account>{
  if(aether.aetherEnabled){
    const intent=purpose==='login'?'login':'reauth'
    if(window.FlowtNative){
      const {token}=await window.FlowtNative.google(purpose)
      return aether.googleTokenSignIn(token,intent)
    }
    // En la web el backend lleva a Google y vuelve aquí con la sesión abierta.
    localStorage.removeItem(sessionKey)
    location.assign(aether.googleRedirectUrl(intent))
    return new Promise<Account>(()=>{})
  }
  if(!endpoint)return localGoogle
  if(window.FlowtNative){
    const {token}=await window.FlowtNative.google(purpose)
    return api<Account>('/auth/google/native','POST',{token,purpose})
  }
  const nonce=uid()
  const url=endpoint+'/auth/google?'+new URLSearchParams({purpose,nonce,origin:location.origin})
  const popup=window.open(url,'flowt-signin','width=490,height=650,popup')
  ensure(popup,'Permite las ventanas emergentes para entrar con Google.')
  return new Promise((resolve,reject)=>{
    const stop=()=>{clearInterval(check);window.removeEventListener('message',receive);popup.close()}
    const receive=async(e:MessageEvent)=>{
      if(e.source!==popup||e.origin!==new URL(endpoint,location.href).origin||e.data?.nonce!==nonce)return
      stop()
      if(!e.data.ok){reject(new Error('Esta cuenta no tiene autorización para entrar en Flowt.'));return}
      try{resolve(await api<Account>(purpose==='login'?'/session':'/auth/recovered','POST',{nonce}))}catch(error){reject(error)}
    }
    const check=setInterval(()=>{if(popup.closed){stop();reject(new Error('Has cancelado el acceso con Google.'))}},500)
    window.addEventListener('message',receive)
  })
}
/** Cierra la sesión en el servidor que corresponda. */
export async function signOutService(){
  if(aether.aetherEnabled){await aether.signOut();return}
  await api('/auth/logout','POST',{removeDevice:true})
}
export async function readTicket(account:Account,file:File):Promise<Ticket>{
  if(aether.aetherEnabled&&isOnlineAccount(account))return aether.scanReceipt(file)
  const form=new FormData();form.append('file',file)
  ensure(isOnlineAccount(account),'El lector no está disponible en la demo.')
  return api<Ticket>('/tickets/read','POST',form)
}
export const connector={
  list:()=>aether.aetherEnabled?aether.listConnections():api<Connection[]>('/connections'),
  request:(id:string)=>api<SubscriptionRequest>('/connections/request/'+encodeURIComponent(id)),
  resolve:(id:string,allow:boolean,write:boolean)=>api<{redirect?:string}>('/connections/request/'+encodeURIComponent(id),'POST',{allow,write}),
  revoke:(id:string)=>aether.aetherEnabled?aether.revokeConnection(id):api<void>('/connections/'+encodeURIComponent(id),'DELETE')
}
