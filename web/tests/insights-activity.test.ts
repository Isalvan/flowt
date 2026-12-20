import {describe,expect,it} from 'vitest'
import {blankBook} from '../src/data/catalog'
import {createSample} from '../src/data/seed'
import {addCategory,associate,classify,filterActivity,emptyActivity,mailDecision,movementBanks,propose,rename,undoRevision} from '../src/domain/activity'
import {addMonths,sum,totalBalance} from '../src/domain/common'
import {balances,categoriesOf,contextFor,hourly,recaps,salaryCycle,series,smallPayments} from '../src/domain/insights'
import {moneyFlow,publicBranches,roundedShares} from '../src/domain/flow'
import type {Movement} from '../src/domain/model'

const date='2024-12-19'
const expense=(id:string,amount:number,other:Partial<Movement>={}):Movement=>({
  id,amount,concept:'Café',kind:'expense',date,createdAt:date+'T12:00:00Z',method:'bank',walletId:'daily',
  source:'manual',categoryId:'dining',...other
})

describe('Avisos y correcciones',()=>{
  it('un aviso genera un único cargo y conserva la relación con el mensaje',()=>{
    const b=createSample(date)
    const mail=b.mail.find(m=>m.status==='pending'&&m.proposal.kind==='expense')!
    const before=totalBalance(b)
    const movement=expense('repair',mail.proposal.amount,mail.proposal)
    mailDecision(b,mail.id,movement)
    expect(totalBalance(b)).toBe(before-movement.amount)
    expect(mail.movementIds).toEqual(['repair'])
    expect(b.movements.find(m=>m.id==='repair')?.gmailId).toBe(mail.id)
    expect(()=>mailDecision(b,mail.id,{...movement,id:'copy'})).toThrow()
    expect(()=>mailDecision(b,mail.id)).toThrow()
    expect(totalBalance(b)).toBe(before-movement.amount)
  })
  it('asociar una categoría no mueve cargos previos y solo admite categorías compatibles',()=>{
    const b=createSample(date)
    const m=b.movements.find(m=>m.concept==='Amazon')!
    const original=m.originalConcept
    expect(()=>rename(b,m.id,'   ')).toThrow()
    rename(b,m.id,'Compra de libros')
    rename(b,m.id,'Libros y mapas')
    expect(m.originalConcept).toBe(original)
    const own={id:'books',kind:'expense' as const,name:'Librería',color:'#3764ee',icon:'Book'}
    addCategory(b,own)
    expect(()=>addCategory(b,{...own,id:'copy',kind:'both',name:' libreria '})).toThrow()
    expect(()=>classify(b,m.id,'salary')).toThrow()
    classify(b,m.id,'books')
    expect(m.confirmed).toBe(true)
    associate(b,'books','trip')
    expect(m.walletId).toBe('daily')
    expect(propose(b,'expense',m.concept,m.merchant)?.categoryId).toBe('books')
    associate(b,'books')
    expect(b.categories.at(-1)?.walletId).toBeUndefined()
  })
  it('los filtros de banco combinan las entidades detectadas y las configuradas',()=>{
    const b=blankBook()
    b.banks=[{id:'bank',name:'BBVA'}]
    b.movements=[expense('a',210,{bank:'bbva'}),expense('b',210,{bank:'ING'}),expense('c',225,{bank:'BBVA'})]
    expect(movementBanks(b)).toEqual(['BBVA','ING'])
    const query={...emptyActivity(),query:'cafe',bank:'bBvA',min:'2,10',max:'2,10',from:date,to:date}
    expect(filterActivity(b,query).map(m=>m.id)).toEqual(['a'])
  })
  it('una revisión obsoleta no sobrescribe la corrección del usuario',()=>{
    const b=createSample(date)
    const rev=b.revisions.find(r=>r.reversible)!
    rename(b,rev.movementId!,'Mi corrección')
    expect(()=>undoRevision(b,rev.id)).toThrow()
    expect(b.movements.find(m=>m.id===rev.movementId)?.concept).toBe('Mi corrección')
  })
})

describe('Coherencia del análisis',()=>{
  it('el flujo cuadra hasta el céntimo, incluso cuando se gasta más de lo ingresado',()=>{
    const b=blankBook()
    const rows=[expense('income',3000,{kind:'income',concept:'Nómina',categoryId:'salary'}),expense('a',5010),expense('b',345)]
    const result=moneyFlow(b,rows)
    expect(result.sources.find(s=>s.id==='reserve')?.amount).toBe(2355)
    expect(sum(result.sources,x=>x.amount)).toBe(sum(result.destinations,x=>x.amount))
    expect(roundedShares([1,1,1])).toEqual([.334,.333,.333])
    const [branch]=publicBranches([{...result.destinations[0],name:'Algo privado 300 €',custom:true}])
    expect(branch).not.toHaveProperty('amount')
    expect(branch).not.toHaveProperty('rows')
    expect(branch.name).not.toContain('privado')
  })
  it('conserva seis categorías, agrupa las restantes y excluye pagos internos',()=>{
    const b=blankBook()
    const rows=b.categories.slice(0,9).map((c,i)=>expense(c.id,10+i,{categoryId:c.id}))
    rows.push(expense('a',500,{internal:'transfer'}))
    const groups=categoriesOf(b,rows)
    expect(groups).toHaveLength(7)
    expect(groups.at(-1)?.name).toBe('Otras')
    expect(sum(groups,g=>g.amount)).toBe(balances(b,rows).expenses)
    expect(groups.at(-1)?.amount).toBe(33)
  })
  it('usa importes netos y límites estrictos al contar compras pequeñas',()=>{
    const b=blankBook()
    const rows=[expense('a',500),expense('b',500),expense('c',100,{subscriptionId:'s'}),expense('d',200,{internal:'transfer'})]
    b.compensations=[{id:'x',expenseId:'a',incomeId:'back',amount:1}]
    const result=smallPayments(b,rows)
    expect([result.count,result.amount]).toEqual([1,499])
    expect(result.share).toBeCloseTo(499/1099)
  })
  it('aplica los umbrales de media hora y del cinco por ciento al gasto neto',()=>{
    const b=blankBook()
    b.settings.hours=36
    b.wallets[0].rule={type:'fixed',value:10000}
    b.movements=[expense('salary',156000,{kind:'income',concept:'Nómina',categoryId:'salary'})]
    expect(hourly(b)).toBe(1000)
    expect(contextFor(b,expense('a',500))).toEqual({hours:.5,proportion:.05})
    expect(contextFor(b,expense('b',499)).hours).toBeUndefined()
    expect(contextFor(b,expense('b',499)).proportion).toBeUndefined()
    delete b.settings.hours
    expect(contextFor(b,expense('a',500)).hours).toBeUndefined()
  })
  it('la curva acaba en el saldo visible para el conjunto y cada cartera activa',()=>{
    const b=createSample(date)
    const range={from:addMonths(date,-6),to:date}
    expect(series(b,range,'balance').at(-1)?.value).toBe(totalBalance(b))
    for(const w of b.wallets.filter(w=>w.active))expect(series(b,range,'balance',w.id).at(-1)?.value).toBe(w.balance)
    const cycle=salaryCycle(b,date)!
    expect(cycle.free+cycle.subs+cycle.savings+cycle.unassigned).toBe(cycle.last.amount)
    expect(cycle.remaining).toBe(cycle.free-cycle.spend)
  })
  it('genera once cierres con cinco compras y distingue el anual parcial del definitivo',()=>{
    const b=blankBook()
    for(let i=0;i<12;i++){
      for(let j=0;j<5;j++)b.movements.push(expense(i+'-'+j,100,{date:addMonths(date,-i)}))
    }
    const december=recaps(b,date)
    expect(december.filter(r=>!r.annual)).toHaveLength(11)
    expect(december[0].range.to).toBe(date)
    expect(december[0].id).toBe('year-2024-partial')
    const january=recaps(b,'2025-01-03')
    expect(january[0].range.to).toBe('2024-12-31')
    expect(january[0].id).toBe('year-2024')
    b.movements.pop()
    expect(recaps(b,date).filter(r=>!r.annual)).toHaveLength(10)
  })
})
