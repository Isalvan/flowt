import type { Account, Book, Category, Settings, Wallet } from '../domain/model'

export const demo:Account={id:'demo',mode:'demo',name:'Clara Martín',email:'clara@ejemplo.test'}
export const localGoogle:Account={id:'sample-google',mode:'google',name:'Álex Costa',email:'alex@ejemplo.test'}
export const localPass:Account={id:'sample-pass',mode:'password',name:'Mar Vidal',email:'mar@ejemplo.test'}
export const colors=['#416aee','#4a89e3','#e98456','#9179dc','#e9a932','#d26592','#649ce5','#a47bcf','#d95555','#708196']
export const walletIcons=['Wallet','House','Plane','ShieldCheck','Repeat','Banknote','ShoppingBag','Car','Palmtree','GraduationCap','Heart','Baby','Bike','BriefcaseBusiness','PiggyBank','Utensils','Music','Gamepad2','Gift','Coffee','ShoppingBasket','TrainFront','Stethoscope','TreePalm','Camera','Dog','Monitor','Dumbbell','Landmark','ReceiptText','CreditCard','User','Lock','WalletCards']
export {bankCatalog} from './bankIdentity'
export const categories:Category[]=[
  {id:'home',name:'Vivienda',kind:'expense',icon:'House',color:'#3e61e3',walletId:'home'},
  {id:'food',name:'Alimentación',kind:'expense',icon:'ShoppingBasket',color:'#6c94e8',walletId:'daily'},
  {id:'dining',name:'Restauración',kind:'expense',icon:'Utensils',color:'#ef9b61'},
  {id:'transport',name:'Transporte',kind:'expense',icon:'TrainFront',color:'#a48ae0'},
  {id:'leisure',name:'Ocio',kind:'expense',icon:'Gamepad2',color:'#e4bb4d'},
  {id:'shopping',name:'Compras',kind:'expense',icon:'ShoppingBag',color:'#e6788c'},
  {id:'health',name:'Salud',kind:'expense',icon:'Stethoscope',color:'#cf699e'},
  {id:'bills',name:'Suministros',kind:'expense',icon:'ReceiptText',color:'#8898c8'},
  {id:'travel',name:'Viajes',kind:'expense',icon:'Plane',color:'#649ce5',walletId:'trip'},
  {id:'digital',name:'Servicios digitales',kind:'expense',icon:'Monitor',color:'#6179c2'},
  {id:'sport',name:'Deporte',kind:'expense',icon:'Dumbbell',color:'#b16ba9'},
  {id:'salary',name:'Nómina',kind:'income',icon:'BriefcaseBusiness',color:'#416aee'},
  {id:'extra',name:'Ingresos extra',kind:'income',icon:'Banknote',color:'#557ed5'},
  {id:'refund',name:'Devolución',kind:'income',icon:'Repeat',color:'#4085c5'},
  {id:'gift',name:'Regalos',kind:'both',icon:'Gift',color:'#bd6a9c'},
  {id:'other',name:'Otros',kind:'both',icon:'Wallet',color:'#81919e'}
]
export const newSettings=():Settings=>({theme:'light',period:1,small:500,horizon:12,readReports:[],savedFilters:[],recentNames:[]})
export const newWallet=(id:string,name:string,icon:string,color:string,priority:number,extra:Partial<Wallet>={}):Wallet=>({
  id,name,icon,color,priority,kind:'bank',active:true,rule:{type:'none',value:0},balance:0,...extra
})
export function blankBook():Book {
  return {
    settings:newSettings(),wallets:[newWallet('daily','Día a día','Wallet',colors[0],1,{main:true,remainder:true})],
    categories:structuredClone(categories).map(c=>({...c,walletId:c.walletId==='daily'?c.walletId:undefined})),
    banks:[],compensations:[],connections:[],dismissedDuplicates:[],dismissedPairs:[],dismissedServices:[],
    ignoredPrices:[],mail:[],movements:[],revisions:[],subscriptions:[]
  }
}
