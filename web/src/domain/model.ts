/** Importes en céntimos enteros. Las fechas civiles son locales, en formato AAAA-MM-DD. */
export type Day = string
export type Money = number
export type Kind = 'expense' | 'income'
export type Source = 'manual' | 'gmail' | 'ticket' | 'subscription' | 'simulation' | 'transfer' | 'adjustment'
export type ID = string
export type RentaType = 'intereses'|'dividendos'|'venta_inversion'|'compra_inversion'|'plan_pensiones'|'donativo'|'cuota_sindical'|'seguro_salud'|'alquiler'|'hipoteca'|'maternidad'|'obra_vivienda'|(string&{})
export type WalletKind = 'bank' | 'cash' | 'subscriptions' | 'internal'
export type AllocationRule = {type:'fixed'|'percent'|'none'; value:number} // euros en céntimos o porcentaje en puntos básicos (2500 = 25%)
export type Debt = { lenderId:ID; amount:Money; installment?:Money } // sin cuota se paga con aportaciones
export interface Wallet {
  id:ID
  name:string
  kind:WalletKind
  active:boolean
  balance:Money
  color:string
  icon:string
  main?:boolean
  remainder?:boolean
  rule:AllocationRule
  priority:number
  goal?:Money
  cap?:boolean
  extra?:{amount:Money;months:number[]} // 1 a 12
  minimum?:{amount:Money;lenderId?:ID}
  debt?:Debt
}
export interface Category {id:ID;name:string;kind:Kind|'both';color:string;icon:string;custom?:boolean;walletId?:ID}
export interface Allocation {
  walletId:ID
  amount:Money // siempre positivo
  reason:'fixed'|'percent'|'remainder'|'extra'|'repayment'|'explicit'
  debtorId?:ID // en un pago a la prestamista
}
export interface Distribution {
  allocations:Allocation[]
  // cambios de deuda y marcas de extra independientes de los importes abonados
  repayments:{borrowerId:ID;lenderId:ID;amount:Money;installment?:Money}[]
  extras:ID[] // carteras cuya aportación extra se ha aplicado en esta nómina
  unassigned:Money
}
export type ExplicitRule = {walletId:ID;type:'fixed'|'percent'|'remainder';value:number}
export interface TicketLine {description:string;amount:Money;people:string[]}
export interface Ticket {
  merchant:string
  date:Day
  total:Money
  currency:string
  categoryId?:ID
  lines:TicketLine[]
  people:string[] // vacío si no se reparte. Si hay reparto el índice 0 es «Yo».
}
export interface Movement {
  id:ID
  kind:Kind
  amount:Money
  date:Day
  time?:string // HH:mm si se conoce
  createdAt:string // ISO con zona
  concept:string
  originalConcept?:string
  merchant?:string
  categoryId?:ID
  confirmed?:boolean
  suggestion?:{reason:string;confidence:number} // 0 a 1
  bank?:string
  walletId?:ID // ausente si se repartió
  distribution?:Distribution // repartos bancarios, también explícitos
  method:'bank'|'cash'
  source:Source
  internal?:'withdrawal'|'transfer'|'adjustment'|'loan'|'reversal'
  pairId?:ID
  gmailId?:string
  subscriptionId?:ID
  ticket?:Ticket
  renta?:RentaType|'no' // la marca de la persona
  rentaSuggested?:RentaType // la que propone Gemini
  rentaReviewed?:boolean
  categoryCode?:string
  note?:string
}
export interface Compensation {id:ID;incomeId:ID;expenseId:ID;amount:Money;person?:string}
export interface Bank {id:ID; name:string; reference?:{balance:Money;at:string;difference?:Money}}
export interface Subscription {
  id:ID
  name:string
  amount:Money
  own?:Money // solo en las compartidas
  start:Day
  interval:1|3|6|12
  categoryId:string
  walletId?:ID
  active:boolean
  cancelOn?:Day
}
export interface Mail {
  id:ID
  subject:string
  sender:string
  at:string
  reason:string
  body:string
  html?:string
  proposal:{kind:Kind;amount:Money;date:Day;concept:string;bank?:string;walletId?:ID;categoryId?:ID}
  status:'pending'|'automatic'|'approved'|'dismissed'
  movementIds:ID[]
  processedAt?:string
}
export interface Connection {
  id:ID; app:string; destination:string; write:boolean; since:string; lastActive?:string
}
export type ChangeSet = Pick<Movement,'concept'|'categoryId'|'walletId'|'subscriptionId'|'confirmed'>
export interface Revision {
  id:ID; at:string; movementId?:ID; before?:ChangeSet; after?:ChangeSet; reason:string
  reversible?:boolean; undone?:boolean; issue?:string; answer?:string
  failed?:boolean // la revisión falló: no hay nada que contestar
}
export interface ReportFilters {from:string;to:string;kind:Kind|'';walletId:string;search:string}
export interface Settings {
  theme:'light'|'dark'|'system'
  period:number|'salary'
  reference?:ID
  small:Money
  hours?:number
  horizon:number
  readReports:string[]
  savedFilters:{id:ID;name:string;filters:ReportFilters}[]
  recentNames:string[]
  notifications?:boolean
}
export interface Book {
  wallets:Wallet[]
  categories:Category[]
  movements:Movement[]
  compensations:Compensation[]
  banks:Bank[]
  subscriptions:Subscription[]
  mail:Mail[]
  connections:Connection[]
  revisions:Revision[]
  dismissedPairs:string[]
  dismissedDuplicates:string[]
  dismissedServices:string[]
  ignoredPrices:ID[]
  settings:Settings
}
export interface Account {id:string;name:string;email:string;mode:'demo'|'google'|'password';google?:boolean}
