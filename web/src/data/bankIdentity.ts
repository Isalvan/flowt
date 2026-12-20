import {norm} from '../domain/common'

/** Color de tinta sobre la superficie de cada entidad. Fichas y selector comparten identidad. */
type Identity={key:string;name:string;label:string;from:string;to:string;ink:string;aliases:string[]}
function brand(key:string,name:string,label:string,from:string,to:string,aliases:string[]=[],ink='#ffffff'):Identity{
  return {key,name,label,from,to,ink,aliases}
}
export const institutions=[
  brand('bbva','BBVA','BBVA','#003065','#0079bd',['Banco Bilbao Vizcaya Argentaria']),
  brand('caixa','CaixaBank','CaixaBank','#092437','#00557a',['La Caixa','Caixa','Caixa Bank']),
  brand('santander','Banco Santander','Santander','#b60312','#ed2622',['Santander','Santander España']),
  brand('ing','ING','ING','#ba4100','#f58620',['ING Direct']),
  brand('revolut','Revolut','Revolut','#141522','#524b6d'),
  brand('n26','N26','N26','#173d3c','#307a70',['Number26']),
  brand('sabadell','Banco Sabadell','Sabadell','#043569','#1075be',['Sabadell','Banc Sabadell','Banc de Sabadell','Banco de Sabadell']),
  brand('bankinter','Bankinter','bankinter','#cb4f06','#f48106'),
  brand('openbank','Openbank','Openbank','#7e062f','#d91e50',['Open Bank']),
  brand('ibercaja','Ibercaja','ibercaja','#072d73','#1662b0',['Ibercaja Banco']),
  brand('unicaja','Unicaja','Unicaja','#03442c','#008451',['Unicaja Banco']),
  brand('abanca','Abanca','ABANCA','#003884','#026dc8',['A Banca']),
  brand('kutxa','Kutxabank','Kutxabank','#202328','#565861',['Kutxa','Kutxa Bank']),
  brand('evo','EVO Banco','EVO','#191a20','#53545e',['EVO']),
  brand('myinvestor','MyInvestor','MyInvestor','#07235e','#1c54a3',['My Investor','Andbank']),
  brand('trade','Trade Republic','Trade Republic','#121617','#3b4341',['TradeRepublic']),
  brand('imagin','imagin','imagin','#044540','#047575',['imaginBank']),
  brand('rural','Caja Rural','Caja Rural','#064730','#21834e',['Grupo Caja Rural','Ruralvía']),
  brand('cajamar','Cajamar','Cajamar','#054265','#0078ac',['Cajamar Caja Rural']),
  brand('laboral','Laboral Kutxa','LABORAL Kutxa','#6e1947','#bc2264',['Caja Laboral']),
  brand('cajasur','Cajasur','Cajasur','#8a1633','#d73548'),
  brand('deutsche','Deutsche Bank','Deutsche Bank','#032263','#164b9c',['DB']),
  brand('b100','B100','B100','#35285c','#714cb2',['B100 Bank']),
  brand('wizink','WiZink','WiZink','#1a205e','#4036ad',['WiZink Bank']),
  brand('wise','Wise','Wise','#123f23','#226139',[],'#b1fd87'),
  brand('bunq','bunq','bunq','#14374a','#246278'),
  brand('cetelem','Cetelem','Cetelem','#08503a','#2e8554',['Banco Cetelem']),
  brand('pibank','Pibank','Pibank','#17154f','#45359b',['Banco Pichincha']),
  brand('citi','Citibank','citi','#073668','#116ca5',['citi']),
  brand('hsbc','HSBC','HSBC','#1c1c24','#414550'),
  brand('barclays','Barclays','BARCLAYS','#063561','#047ca7'),
  brand('bnp','BNP Paribas','BNP PARIBAS','#00433d','#037b61',['BNP']),
  brand('amex','American Express','AMERICAN EXPRESS','#06458b','#0879ce',['Amex']),
  brand('jpmorgan','J.P. Morgan','J.P.Morgan','#4c281d','#925a3e',['Chase','JP Morgan Chase','JPMorgan Chase']),
  brand('santanderconsumer','Santander Consumer','Santander Consumer','#9d0011','#d52838'),
  brand('orangebank','Orange Bank','Orange Bank','#271f1a','#865029')
]
export const bankCatalog=institutions.map(b=>b.name)
function bankKey(name:string){
  return norm(name).replace(/[^a-z0-9]/g,'').replace(/espana$/,'')
}
const matches=new Map(institutions.flatMap(item=>[item.name,...item.aliases].map(name=>[bankKey(name),item] as const)))
export function bankIdentity(name:string):Identity{
  const match=matches.get(bankKey(name))
  if(match)return match
  const hash=[...norm(name)].reduce((acc,c)=>(acc*31+c.codePointAt(0)!)>>>0,7)
  const hue=hash%360
  return brand('custom',name,name,'hsl('+hue+' 47% 20%)','hsl('+((hue+28)%360)+' 51% 36%)')
}
