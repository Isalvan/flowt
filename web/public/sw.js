// No se almacenan respuestas financieras en caché.
const shareCache='flowt-ticket-queue'
self.addEventListener('install',()=>self.skipWaiting())
// Borra lo que dejó guardado la app anterior (Workbox): este no guarda páginas.
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key!==shareCache)await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url)
  if(url.origin!==self.location.origin||url.pathname!=='/compartir'||event.request.method!=='POST')return
  event.respondWith((async()=>{
    try{
      const data=await event.request.formData()
      const image=data.get('ticket')
      if(!(image instanceof File)||!image.type.startsWith('image/')||!image.size||image.size>20971520)throw Error()
      const cache=await caches.open(shareCache)
      await cache.put('/ticket-pendiente',new Response(image,{headers:{'Content-Type':image.type}}))
      return Response.redirect(url.origin+'/?ticket=pendiente',303)
    }catch{return Response.redirect(url.origin+'/?ticket=error',303)}
  })())
})
self.addEventListener('push',event=>{
  event.waitUntil(self.registration.showNotification('Flowt',{body:'Hay actividad nueva en tu cuenta.',icon:'/icons/icon-192.png',tag:'flowt-activity'}))
})
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/#/movimientos'))
})
