import type {Book, Day, Mail, Movement, Subscription, Ticket} from '../domain/model'
import {addMonths, addDays, asDate, monthStart, monthEnd, pad, recentFirst, signed, sum, today} from '../domain/common'
import {estimate} from '../domain/banking'
import {postMovement} from '../domain/ledger'
import {sharedRecovery, syncSubscriptions} from '../domain/planning'
import {splitTicket} from '../domain/tickets'
import {blankBook,categories,colors,newWallet} from './catalog'

const INITIAL_WALLETS={daily:120000,rain:160000,trip:40000,home:30000,subscriptions:22000,cash:8000}
const INITIAL_REVOLUT=280000
const INITIAL_BBVA=INITIAL_WALLETS.daily+INITIAL_WALLETS.rain+INITIAL_WALLETS.trip+INITIAL_WALLETS.home+INITIAL_WALLETS.subscriptions-INITIAL_REVOLUT

function localDayStartIso(d:Day):string {
  const offset=-new Date(d+'T00:00:00').getTimezoneOffset()
  return d+'T00:00:00'+(offset<0?'-':'+')+pad(Math.floor(Math.abs(offset)/60))+':'+pad(Math.abs(offset)%60)
}

/** Calendario relativo al día de la primera visita. Una vez guardado, el ejemplo deja de generarse. */
export function createSample(now:Day=today()):Book {
  const b=blankBook()
  const origin=monthStart(now)
  const on=(offset:number,n:number)=>addMonths(origin,offset,n)
  const ago=(n:number)=>addDays(now,-n)
  const at=(d:Day,time='12:00')=>new Date(d+'T'+time+':00').toISOString()
  b.categories=structuredClone(categories)
  b.settings.recentNames=['Nora','Dani','Lucas']
  b.wallets=[
    newWallet('daily','Día a día','Wallet',colors[0],5,{balance:INITIAL_WALLETS.daily,main:true,remainder:true,minimum:{amount:45000,lenderId:'rain'}}),
    newWallet('rain','Fondo de emergencia','ShieldCheck',colors[1],3,{balance:INITIAL_WALLETS.rain,rule:{type:'percent',value:1250},goal:1000000,cap:true}),
    newWallet('trip','Viaje a Japón','Plane',colors[2],4,{balance:INITIAL_WALLETS.trip,rule:{type:'percent',value:800},goal:360000,cap:true,extra:{amount:15000,months:[6,12]}}),
    newWallet('home','Casa','House',colors[3],1,{balance:INITIAL_WALLETS.home,rule:{type:'fixed',value:90000}}),
    newWallet('subscriptions','Suscripciones','Repeat',colors[6],2,{kind:'subscriptions',balance:INITIAL_WALLETS.subscriptions,rule:{type:'fixed',value:0}}),
    newWallet('cash','Efectivo','Banknote',colors[7],6,{kind:'cash',balance:INITIAL_WALLETS.cash}),
    newWallet('past','Mudanza','House',colors[9],7,{active:false,goal:80000})
  ]
  const subscription=(id:string,name:string,amount:number,day:number,categoryId:string,params:Partial<Subscription>={}):Subscription=>({
    id,name,amount,start:on(-13,day),interval:1,active:true,categoryId,...params
  })
  b.subscriptions=[
    subscription('spotify','Spotify Premium',1199,18,'leisure'),
    subscription('netflix','Netflix',1799,21,'leisure',{own:900}),
    subscription('apple','iCloud+',299,23,'digital'),
    subscription('prime','Amazon Prime',4990,26,'digital',{interval:12,start:on(-12,26)}),
    subscription('pilates','Studio Pilates',4500,4,'sport',{walletId:'daily'}),
    subscription('filmin','Filmin',999,28,'leisure'),
    subscription('adobe','Adobe Lightroom',3597,24,'digital',{interval:3,start:on(-12,24)}),
    subscription('disney','Disney+',1099,7,'leisure',{active:false})
  ]
  syncSubscriptions(b,now)

  let counter=0, randomState=158
  const rand=()=>{randomState=(randomState*16807)%2147483647;return randomState/2147483647}
  const planned:Movement[]=[]
  const pendingComps:{id:string;expenseId:string;incomeId:string;amount:number;person?:string}[]=[]
  let compCounter=1

  const add=(date:Day,concept:string,amount:number,categoryId:string|undefined,walletId='daily',data:Partial<Movement>={})=>{
    if(date>now) return
    const time=pad(8+Math.floor(rand()*13))+':'+pad(Math.floor(rand()*60))
    const id='op-'+(++counter)
    const isCash=(data.method??(walletId==='cash'?'cash':'bank'))==='cash'
    const m:Movement={id,amount,concept,kind:'expense',date,time,createdAt:at(date,time),categoryId,confirmed:true,walletId,
      bank:isCash?undefined:(rand()>.77?'Revolut':'BBVA'),method:isCash?'cash':'bank',
      source:isCash?'manual':'gmail',...data}
    m.createdAt=at(date,m.time)
    if(m.source==='gmail'&&!m.gmailId)m.gmailId='19a19ea7ab'+counter.toString(16).padStart(6,'0')
    planned.push(m)
    return m
  }

  const shopping=['Mercadona','Carrefour Market','Frutería El Olivo','Lidl','Alcampo','Supermercados DIA']
  const cafés=['Café de Oriente','Panadería Panela','Hola Coffee','Santa Eulalia']
  const extras=['Decathlon','Zara','Librería Alberti','IKEA','Amazon','Casa del Libro','Muji']
  const spotifyHikeOffset=on(0,18)<=now?0:-1
  const netflix=b.subscriptions.find(s=>s.id==='netflix')!
  const netflixRecovery=sharedRecovery(netflix)

  for(let i=-16;i<=0;i++){
    const salary=i===0?289450:i===-1?281200:260000+Math.round(rand()*29700)
    add(on(i,1),'Nómina · Estudio Norte',salary,'salary','daily',{kind:'income',bank:'BBVA',walletId:undefined,time:'07:15'})
    add(on(i,3),'Alquiler · Calle del Mar',i<-6?70000:72500,'home','home',{bank:'BBVA'})
    add(on(i,6),'Iberdrola',4200+Math.round(rand()*3900),'bills','home',{bank:'BBVA'})
    add(on(i,9),'Abono transporte',4000,'transport')
    add(on(i,11),'Digi Fibra',2500,'bills','home',{bank:'BBVA'})
    add(on(i,14),'Piscina municipal',i%2?1840:1800,'sport','daily',{bank:'BBVA'})
    add(on(i,23),'Farmacia Central',1280+Math.round(rand()*3300),'health')
    if(i%3===0)add(on(i,10),'Diseño · Casa Alba',32500+Math.round(rand()*11800),'extra','daily',{kind:'income',bank:'Revolut'})
    for(const s of b.subscriptions){
      const offset=Number(s.start.slice(0,4))*12+Number(s.start.slice(5,7))
      const here=asDate(on(i,1))
      const months=here.getFullYear()*12+here.getMonth()+1-offset
      if(months>=0&&months%s.interval===0&&(s.active||i<-3)){
        const chargeDate=on(i,Number(s.start.slice(-2)))
        const charge=add(chargeDate,s.name,s.id==='spotify'&&i===spotifyHikeOffset?1299:s.amount,s.categoryId,s.walletId??'subscriptions',{subscriptionId:s.id,bank:'BBVA',time:'07:30'})
        if(charge&&s.id==='netflix'&&netflixRecovery>0){
          const shareIncome=add(addDays(chargeDate,1),'Bizum de Dani · Netflix',netflixRecovery,'refund','subscriptions',{kind:'income',bank:'Revolut',time:'10:15'})
          if(shareIncome)pendingComps.push({id:'c'+(++compCounter),expenseId:charge.id,incomeId:shareIncome.id,amount:netflixRecovery,person:'Dani'})
        }
      }
    }
    for(let n=0;n<6;n++){
      const d=on(i,n*5+2)
      if(d<ago(2))add(d,shopping[Math.floor(rand()*shopping.length)],2950+Math.round(rand()*5800),'food')
      if(d<ago(3))add(addDays(d,1),cafés[Math.floor(rand()*cafés.length)],160+Math.round(rand()*285),'dining',n===1?'cash':'daily')
    }
    for(let n=0;n<14;n++){
      const date=on(i,2*n+2)
      if(date>=ago(3))continue
      const type=n%4
      if(type===0)add(date,['La Tagliatella','Honest Greens','Casa Dani','El Invernadero'][Math.floor(rand()*4)],1330+Math.round(rand()*4700),'dining')
      if(type===1)add(date,extras[Math.floor(rand()*extras.length)],1200+Math.round(rand()*7100),'shopping')
      if(type===2)add(date,['Renfe','Cabify','BiciMAD'][Math.floor(rand()*3)],690+Math.round(rand()*3360),'transport')
      if(type===3)add(date,['Cines Renoir','Teatro Lara','Museo del Prado'][Math.floor(rand()*3)],950+Math.round(rand()*3350),'leisure')
    }
    if(i<0){
      if(i%2===0)add(on(i,20),'Escapada · Apartamento',14900+Math.round(rand()*13600),'travel','trip')
      add(monthEnd(on(i,1)),'Mercado de San Antón',2340+Math.round(rand()*2500),'food')
    }
  }

  // Retirada de efectivo vinculada (movimientos internos emparejados)
  const withdrawalDate=ago(12)
  const wdOutId='op-'+(++counter)
  const wdInId='op-'+(++counter)
  planned.push(
    {id:wdOutId,kind:'expense',amount:5000,date:withdrawalDate,time:'11:15',createdAt:at(withdrawalDate,'11:15'),concept:'Retirada de efectivo',bank:'BBVA',walletId:'daily',method:'bank',source:'transfer',internal:'withdrawal',pairId:wdInId,confirmed:true},
    {id:wdInId,kind:'income',amount:5000,date:withdrawalDate,time:'11:15',createdAt:at(withdrawalDate,'11:15'),concept:'Retirada de efectivo',walletId:'cash',method:'cash',source:'transfer',internal:'withdrawal',pairId:wdOutId,confirmed:true}
  )

  const dinnerDate=ago(4)
  const dinnerLines=[{description:'Menú de temporada · 3',amount:7500,people:[]},{description:'Bebidas',amount:900,people:[]}]
  const dinnerTicket:Ticket={merchant:'La Maruca',currency:'EUR',date:dinnerDate,total:sum(dinnerLines,l=>l.amount),categoryId:'dining',lines:dinnerLines,people:['Yo','Nora','Dani']}
  const dinnerShares=splitTicket(dinnerTicket)
  const daniShare=dinnerShares.find(s=>s.name==='Dani')!.amount
  const noraShare=dinnerShares.find(s=>s.name==='Nora')!.amount
  const dinner=add(dinnerDate,'Cena en La Maruca',dinnerTicket.total,'dining','daily',{time:'21:34',bank:'Revolut',ticket:dinnerTicket})!
  const refund=add(ago(3),'Bizum de Dani · La Maruca',daniShare,'refund','daily',{kind:'income',bank:'Revolut'})!
  pendingComps.unshift({id:'c1',expenseId:dinner.id,incomeId:refund.id,amount:daniShare,person:'Dani'})

  add(ago(3),'Cabify',1245,'transport','daily',{time:'19:06',bank:'BBVA'})
  add(ago(3),'CABIFY',1245,'transport','daily',{time:'19:08',bank:'BBVA'})
  add(ago(2),'La Buena Vida',2320,'shopping','daily',{time:'18:10',confirmed:false,suggestion:{reason:'El comercio coincide con una librería habitual.',confidence:.84}})
  add(ago(2),'Café con tostada',420,'dining','daily',{time:'09:04',source:'manual',bank:undefined})
  add(ago(1),'Renfe',4250,'transport','daily',{time:'16:20'})
  add(ago(1),'Amazon',3495,'shopping','daily',{time:'19:07',bank:'BBVA',originalConcept:'AMZN Mktp ES*42H8272'})
  add(now,'Bizum de Nora · Cena La Maruca',noraShare,'refund','daily',{time:'09:42',bank:'Revolut',kind:'income'})
  const sampleTicket=exampleTicket(now)
  add(now,sampleTicket.merchant,sampleTicket.total,sampleTicket.categoryId,'daily',{time:'11:26',bank:'BBVA'})

  planned.sort((a,c)=>(a.date+(a.time??'')+a.createdAt).localeCompare(c.date+(c.time??'')+c.createdAt))
  for(const m of planned) postMovement(b,m)
  b.compensations.push(...pendingComps)
  b.movements.sort(recentFirst)

  const bankSpecs=[
    {id:'bbva',name:'BBVA',initial:INITIAL_BBVA,days:9},
    {id:'rev',name:'Revolut',initial:INITIAL_REVOLUT,days:38}
  ]
  b.banks=bankSpecs.map(spec=>{
    const ref=localDayStartIso(ago(spec.days))
    const bank={id:spec.id,name:spec.name,reference:{balance:0,at:ref}}
    const totalSigned=sum(b.movements.filter(m=>m.method!=='cash'&&(!m.internal||m.internal==='withdrawal')&&m.bank===spec.name),m=>signed(m))
    const afterRef=estimate(b,bank,now).balance??0
    bank.reference={balance:spec.initial+totalSigned-afterRef,at:ref}
    return bank
  })

  const note=(id:string,bank:string,p:Mail['proposal'],reason:string,extra:Partial<Mail>={}):Mail=>{
    const subject=p.kind==='expense'?'Pago con tarjeta':'Transferencia recibida'
    const body='Hola, Clara.\n\n'+(p.kind==='expense'?'Has realizado una compra en ':'Has recibido un ingreso de ')+p.concept+' por '+(p.amount/100).toFixed(2).replace('.',',')+' € el '+p.date.split('-').reverse().join('/')+'.\n\nPuedes consultar los detalles en la aplicación de '+bank+'.'
    return {id,sender:bank+' <avisos@'+bank.toLowerCase()+'.example>',subject,at:at(p.date,'12:37'),body,html:'<article><strong>'+bank+'</strong><h2>'+subject+'</h2><p>'+body.replace(/\n/g,'<br>')+'</p></article>',reason,status:'pending',proposal:{bank,...p},movementIds:[],...extra}
  }
  b.mail=[
    note('19f9ccf800a138e1','BBVA',{kind:'expense',concept:'Taller La Estación',amount:6835,date:now,walletId:'daily',categoryId:'transport'},'No se ha podido confirmar el comercio.'),
    note('19f9ccf800a138e2','Revolut',{kind:'income',concept:'Bizum de Lucas · Entradas',amount:2450,date:ago(1),walletId:'daily',categoryId:'refund'},'Revisa el remitente y el destino del ingreso.'),
    ...b.movements.filter(m=>m.gmailId).slice(0,50).map((m,i)=>note(m.gmailId!,m.bank!,{kind:m.kind,amount:m.amount,concept:m.concept,date:m.date,categoryId:m.categoryId,walletId:m.walletId},'Datos verificados.',{at:m.createdAt,processedAt:m.createdAt,status:i%7===2?'approved':'automatic',movementIds:[m.id]}))
  ]
  b.connections=[{id:'client1',app:'Cuaderno de gastos',destination:'https://cuaderno.example/flowt',write:false,since:at(ago(23)),lastActive:at(ago(2))}]
  b.revisions=[{id:'question',at:at(ago(1)),reason:'Comercio no identificado',issue:'¿La Buena Vida es una librería o un restaurante? Así podremos clasificar próximas compras.'},
    ...b.movements.filter(m=>m.confirmed&&m.source==='gmail'&&!m.internal&&m.kind==='expense').slice(0,18).map((m,i)=>({
      id:'rev-'+i,at:m.createdAt,movementId:m.id,reason:i%3===0?'Se ha normalizado el nombre del comercio.':'Categoría según el comercio y los pagos anteriores.',
      before:{concept:m.originalConcept??(i%3===0?'COMPRA '+m.concept.toUpperCase():m.concept),categoryId:i%3?undefined:m.categoryId,confirmed:false,walletId:m.walletId,subscriptionId:m.subscriptionId},
      after:{concept:m.concept,categoryId:m.categoryId,confirmed:true,walletId:m.walletId,subscriptionId:m.subscriptionId},reversible:i!==3
    }))]
  return b
}
export function exampleTicket(now=today()):Ticket {
  const lines=[
    {description:'Fruta y verdura',amount:1236,people:[]},
    {description:'Aceite de oliva virgen extra',amount:875,people:[]},
    {description:'Pasta fresca y salsa',amount:679,people:[]},
    {description:'Queso curado',amount:1020,people:[]},
    {description:'Salmón fresco',amount:1380,people:[]},
    {description:'Pan de cereales',amount:278,people:[]}
  ]
  return {merchant:'Mercadona',date:now,total:sum(lines,l=>l.amount),currency:'EUR',categoryId:'food',people:[],lines}
}
