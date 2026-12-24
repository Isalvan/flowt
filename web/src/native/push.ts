import {PushNotifications} from '@capacitor/push-notifications'
import {api} from '../data/aether/client'
import {insideAether} from './platform'
import {standaloneInstalled} from './standalone'

const DEVICES='/api/v1/account/push-devices'
let current:string|null=null

/** Pide permiso a Android y guarda el token de este móvil en aether-backend. Se puede llamar en cada entrada. */
export async function enablePush():Promise<string>{
  // HUB-APP-MOVIL-4: dentro de Aether, si está Flowt suelta, los avisos los da solo la suelta.
  if(insideAether()&&await standaloneInstalled()){await disablePush();return ''}
  let permission=await PushNotifications.checkPermissions()
  if(permission.receive==='prompt'||permission.receive==='prompt-with-rationale')permission=await PushNotifications.requestPermissions()
  if(permission.receive!=='granted')throw new Error('Android no ha dado permiso para los avisos.')
  await PushNotifications.createChannel({id:'movimientos',name:'Movimientos',description:'Gastos e ingresos nuevos que Flowt lee de tu banco',importance:3,visibility:0})
  await PushNotifications.removeAllListeners()
  await PushNotifications.addListener('registration',({value:token})=>{
    void api.put(DEVICES,{application:'flowt',token,platform:'android'})
      .then(()=>{current=token},error=>console.error('Push token could not be saved:',error))
  })
  await PushNotifications.addListener('registrationError',({error})=>console.error('Push registration failed:',error))
  await PushNotifications.register()
  return ''
}

export async function disablePush():Promise<void>{
  const token=current
  current=null
  if(token)await api.delete(DEVICES,{token}).catch(()=>undefined)
  await PushNotifications.unregister().catch(()=>undefined)
  await PushNotifications.removeAllListeners().catch(()=>undefined)
}
