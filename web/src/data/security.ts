import type {Security} from './service'
import {device} from './service'
import { ensure,uid } from '../domain/common'

const encode=(value:string)=>new TextEncoder().encode(value)
const hex=(bytes:ArrayBuffer)=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
async function pinDigest(pin:string,salt:string) {
  const key=await crypto.subtle.importKey('raw',encode(pin),'PBKDF2',false,['deriveBits'])
  const bytes=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:encode(salt),iterations:310000},key,256)
  return hex(bytes)
}
export async function setPin(id:string,pin?:string) {
  const salt=uid()
  const next:Security={id,attempts:0,until:0}
  if(pin!==undefined){
    ensure(/^\d{4}$/.test(pin),'El PIN debe tener cuatro cifras.')
    next.digest=await pinDigest(pin,salt); next.salt=salt
  }
  await device.secure(next)
  return next
}
export async function checkPin(id:string,pin:string){
  const s=await device.security(id)
  ensure(s.digest&&s.salt,'No hay un PIN configurado.')
  ensure(s.until<=Date.now(),'Espera antes de volver a probar.')
  const ok=await pinDigest(pin,s.salt)===s.digest
  s.attempts=ok?0:s.attempts+1
  s.until=ok?0:Date.now()+1000*Math.min(30,2**(s.attempts-1))
  await device.secure(s)
  return {ok,security:s}
}
export const supportsDevice=async()=>typeof PublicKeyCredential!=='undefined'&&await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(()=>false)
const challenge=()=>crypto.getRandomValues(new Uint8Array(32))
export async function configureDevice(s:Security,enable:boolean){
  ensure(s.digest,'Primero configura un PIN.')
  const next={...s}
  if(enable){
    const credential=await navigator.credentials.create({publicKey:{
      rp:{name:'Flowt'},user:{id:encode(s.id),name:'Flowt',displayName:'Desbloquear Flowt'},
      challenge:challenge(),pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
      authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required'},timeout:60000
    }}) as PublicKeyCredential|null
    ensure(credential,'No se pudo activar el desbloqueo en este dispositivo.')
    next.credential=btoa(String.fromCharCode(...new Uint8Array(credential.rawId)))
  }else delete next.credential
  await device.secure(next)
  return next
}
/** Verificación local de presencia. La sesión de servicio sigue dependiendo del servidor. */
export async function verifyDevice(s:Security){
  ensure(s.digest&&s.credential,'La credencial del dispositivo no está disponible.')
  const id=Uint8Array.from(atob(s.credential),x=>x.charCodeAt(0))
  const result=await navigator.credentials.get({publicKey:{challenge:challenge(),allowCredentials:[{type:'public-key',id}],timeout:45000,userVerification:'required'}})
  ensure(result instanceof PublicKeyCredential&&btoa(String.fromCharCode(...new Uint8Array(result.rawId)))===s.credential,'Usa el PIN para desbloquear.')
}
