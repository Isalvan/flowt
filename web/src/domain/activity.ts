import type {Book,Category,Day,Kind,Movement,ID} from './model'
import {bankWallets,compatible,defaultWallet,ensure,matchesWallet,net,norm,recentFirst,toMoney,uid,validDay} from './common'
import {postMovement,reassignExpense} from './ledger'

const rules:[string,RegExp][]=[
  ['salary',/nomina|sueldo|salario|payroll/],['refund',/devolucion|reembolso|bizum|reintegro/],['extra',/factura|clases|freelance/],
  ['food',/mercadona|carrefour|dia market|aldi|lidl|alcampo|supermercado|fruteria|verduras|panaderia|alimentacion/],
  ['home',/alquiler|hipoteca|comunidad|vivienda/],['bills',/iberdrola|endesa|agua|gas natural|naturgy|movistar|vodafone|digi |telefono/],
  ['transport',/cabify|taxi|uber|gasolina|renfe|repsol|metro|autobus|abono|transporte/],
  ['dining',/cena|comida|cafe|restaurante|pizza|bar |burger|glovo|vips|cerveza|desayuno|takeaway/],
  ['shopping',/amazon|zara|primark|mango|decathlon|fnac|ikea|ropa|libreria|compras|zapatos/],
  ['leisure',/netflix|spotify|cine|teatro|filmin|concierto|entrada|museo|disney/],['travel',/vuelo|hotel|airbnb|viaje|booking|iberia/],
  ['digital',/apple|icloud|hosting|adobe|software|google one/],['health',/farmacia|medico|hospital|clinica|dentista/],
  ['sport',/gimnasio|yoga|pilates|piscina|gym|padel/],['gift',/regalo|cumpleanos/]
]
export function propose(b:Book,kind:Kind,concept:string,merchant?:string,received?:ID){
  const cats=compatible(b,kind)
  if(received&&cats.some(c=>c.id===received))return {categoryId:received,reason:'Clasificación recibida con la operación.',confidence:.91}
  const text=norm(merchant||concept)
  if(!text)return
  const known=b.movements.filter(m=>m.confirmed&&m.categoryId&&m.kind===kind&&!m.internal&&norm(m.merchant||m.concept)===text).sort(recentFirst)[0]
  if(known&&cats.some(c=>c.id===known.categoryId))return {categoryId:known.categoryId!,reason:'Has clasificado antes este comercio.',confidence:.96}
  const key=rules.find(([id,rule])=>cats.some(c=>c.id===id)&&rule.test(text+' '+norm(concept)))?.[0]
  if(key)return {categoryId:key,reason:merchant?'El comercio encaja con esta categoría.':'Por el concepto de la operación.',confidence:.81}
}
export function addCategory(b:Book,input:Category) {
  const name=input.name.trim()
  ensure(name.length>0&&name.length<=50,'Escribe un nombre de 1 a 50 caracteres.')
  ensure(!b.categories.some(c=>norm(c.name)===norm(name)&&(c.kind===input.kind||input.kind==='both'||c.kind==='both')),'Ya existe esta categoría para el tipo de operación seleccionado.')
  b.categories.push({...input,name,custom:true})
}
export function associate(b:Book,categoryId:string,walletId?:string){
  const c=b.categories.find(c=>c.id===categoryId)
  ensure(c,'La categoría ya no está disponible.')
  if(walletId){
    ensure(c.kind!=='income','Solo se asocian categorías de gasto.')
    ensure(bankWallets(b).some(w=>w.id===walletId),'Selecciona una cartera bancaria activa.')
    c.walletId=walletId
  }else delete c.walletId
}
export function classify(b:Book,id:ID,categoryId:string){
  const m=b.movements.find(m=>m.id===id)
  ensure(m&&!m.internal,'La operación ya no está disponible.')
  ensure(compatible(b,m.kind).some(c=>c.id===categoryId),'La categoría no es compatible.')
  m.categoryId=categoryId;m.confirmed=true;delete m.suggestion
}
export function rename(b:Book,id:ID,concept:string){
  const m=b.movements.find(m=>m.id===id)
  ensure(m,'No se encontró el movimiento.')
  ensure(concept.trim(),'El concepto no puede quedar vacío.')
  if(m.concept!==concept.trim()){
    m.originalConcept??=m.concept
    m.concept=concept.trim()
    if(!m.confirmed){
      const proposal=propose(b,m.kind,m.concept,m.merchant)
      m.categoryId=proposal?.categoryId;m.suggestion=proposal
    }
  }
}
export function mailDecision(b:Book,id:ID,input?:Movement){
  const mail=b.mail.find(m=>m.id===id)
  ensure(mail?.status==='pending','El correo ya se ha resuelto en otra sesión.')
  if(input){
    ensure(input.method==='bank','Un aviso bancario necesita una operación bancaria.')
    if(input.kind==='expense')ensure(bankWallets(b).some(w=>w.id===input.walletId),'Elige una cartera bancaria distinta de Suscripciones.')
    ensure(!b.movements.some(m=>m.gmailId===id),'Este correo ya tiene un movimiento asociado.')
    const m=postMovement(b,{...input,source:'gmail',gmailId:id})
    mail.status='approved';mail.movementIds=[m.id]
  }else mail.status='dismissed'
  mail.processedAt=new Date().toISOString()
}
export function movementBanks(b:Book){
  const match=new Map<string,string>()
  for(const name of [...b.banks.map(bank=>bank.name),...b.movements.map(m=>m.bank)]){
    if(name&&norm(name)&&!match.has(norm(name)))match.set(norm(name),name)
  }
  return [...match.values()]
}
export function undoRevision(b:Book,id:ID){
  const r=b.revisions.find(x=>x.id===id)
  ensure(r?.reversible&&!r.undone&&r.before&&r.after,'Esta revisión no se puede deshacer.')
  const m=b.movements.find(x=>x.id===r.movementId)
  ensure(m,'La operación revisada ya no existe.')
  for(const k of ['concept','categoryId','walletId','subscriptionId','confirmed'] as const){
    ensure(m[k]===r.after[k],'El movimiento ha cambiado desde la revisión. Para no perder esos cambios, corrígelo desde el detalle.')
  }
  ensure(!r.before.categoryId||compatible(b,m.kind).some(c=>c.id===r.before?.categoryId),'La categoría anterior ya no está disponible.')
  ensure(!r.before.subscriptionId||b.subscriptions.some(s=>s.id===r.before?.subscriptionId),'La suscripción anterior ya no está disponible.')
  if(r.before.walletId!==m.walletId){
    ensure(r.before.walletId,'No se puede recuperar la cartera previa.')
    reassignExpense(b,m.id,r.before.walletId)
  }
  rename(b,m.id,r.before.concept)
  m.categoryId=r.before.categoryId;m.confirmed=r.before.confirmed;m.subscriptionId=r.before.subscriptionId
  r.undone=true
}
export interface ActivityFilters{
  query:string;cat:string;pending:boolean;bank:string;wallet:string;kind:Kind|''|'internal';min:string;max:string;from:Day;to:Day
}
export const emptyActivity=():ActivityFilters=>({query:'',cat:'',pending:false,bank:'',wallet:'',kind:'',min:'',max:'',from:'',to:''})
export function filterActivity(b:Book,f:ActivityFilters,pendingIds?:Set<string>){
  const min=f.min?toMoney(f.min):0,max=f.max?toMoney(f.max):Infinity
  const term=norm(f.query)
  const amount=term?toMoney(term):NaN
  return b.movements.filter(m=>
    (!term||norm([m.concept,m.originalConcept,m.merchant].join(' ')).includes(term)||amount===m.amount||amount===net(b,m))&&
    (!f.cat||(f.cat==='none'?!m.categoryId:m.categoryId===f.cat))&&
    (!f.pending||pendingIds?.has(m.id)||!m.internal&&(!m.confirmed||!m.categoryId))&&
    (!f.bank||(f.bank==='cash'?m.method==='cash':norm(m.bank)===norm(f.bank)))&&
    matchesWallet(m,f.wallet)&&(!f.kind||(f.kind==='internal'?!!m.internal:!m.internal&&m.kind===f.kind))&&
    m.amount>=min&&m.amount<=max&&(!f.from||m.date>=f.from)&&(!f.to||m.date<=f.to)
  ).sort(recentFirst)
}
