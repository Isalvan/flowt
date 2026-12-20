import {describe,it,expect} from 'vitest'
import {blankBook,newWallet} from '../src/data/catalog'
import {createSample,exampleTicket} from '../src/data/seed'
import {distribute,postMovement,removeMovement} from '../src/domain/ledger'
import {scheduleCancel,projection,detectServices,priceAlerts} from '../src/domain/planning'
import {suggestions,duplicates} from '../src/domain/reviews'
import {ticketMatch} from '../src/domain/tickets'
import {sum,totalBalance,addDays,validDay} from '../src/domain/common'
import {recaps,series} from '../src/domain/insights'
import {estimate,reconciliation} from '../src/domain/banking'
const date='2026-12-19'
describe('Datos y reglas compartidos entre vistas',()=>{
  it('reserva los excesos para el remanente aunque quede otra aportación fija',()=>{
    const b=blankBook()
    b.wallets.push(newWallet('a','A','Wallet','black',1,{rule:{type:'fixed',value:100},goal:10,cap:true}),newWallet('b','B','Wallet','blue',2,{rule:{type:'fixed',value:50}}))
    const result=distribute(b,100,date,false)
    expect(result.allocations.map(a=>[a.walletId,a.amount])).toEqual([['a',10],['daily',90]])
  })
  it('programa la baja del siguiente mes si hoy ya se cobró',()=>{
    const b=createSample(date)
    expect(scheduleCancel(b,'spotify','2026-12-18')).toEqual('2027-01-18')
  })
  it('excluye el período de inicio incompleto del cálculo del intervalo',()=>{
    const b=createSample(date)
    b.movements=b.movements.filter(m=>m.date>='2026-09-10')
    expect(projection(b,3,[],date).hasRange).toBe(false)
  })
  it('ofrece casos de revisión reales y un ticket que encaja con el último gasto',()=>{
    const b=createSample(date)
    expect(suggestions(b).map(s=>s.expense.concept)).toEqual(['Cena en La Maruca'])
    expect(duplicates(b,date).some(pair=>pair.minutes===2)).toBe(true)
    expect(ticketMatch(b,exampleTicket(date))?.concept).toBe('Mercadona')
    expect(priceAlerts(b)[0].monthlyDelta).toBe(100)
    expect(detectServices(b,date).some(s=>s.name==='Piscina municipal')).toBe(true)
    expect(recaps(b,date)).toHaveLength(12)
    expect(b.movements.every(m=>validDay(m.date))).toBe(true)
    expect(b.banks.every(bank=>estimate(b,bank,date).balance!>0)).toBe(true)
    const unassigned=b.movements.filter(m=>m.method==='bank'&&!m.bank&&!m.internal)
    expect(unassigned.length).toBeGreaterThan(0)
    expect(reconciliation(b,date).difference).toBe(sum(unassigned,m=>m.kind==='expense'?m.amount:-m.amount))
  })
  it('conserva los céntimos de cada nómina y revierte sus efectos incluso con cantidades irregulares',()=>{
    const b=createSample(date)
    const total=totalBalance(b)
    for(let i=1;i<200;i++){
      const amount=i*i*11
      const m=postMovement(b,{id:'nuevo',amount,date:addDays(date,i),createdAt:new Date().toISOString(),kind:'income',concept:'Nómina',bank:'BBVA',method:'bank',source:'manual'})
      expect(sum(m.distribution!.allocations,a=>a.amount)+m.distribution!.unassigned).toBe(amount)
      expect(totalBalance(b)).toBe(total+amount)
      removeMovement(b,m.id)
      expect(totalBalance(b)).toBe(total)
    }
  })
})
