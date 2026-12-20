import type {Book, Day, Money, Movement} from '../model'
import {
  addDays,
  addMonths,
  daysBetween,
  ensure,
  isSalary,
  median,
  monthEnd,
  monthStart,
  net,
  pad,
  recentFirst,
  today,
  validDay,
} from '../common'
import type {ScheduledCharge} from './subscriptions'
import {schedule} from './subscriptions'

export interface PaydayInfo {
  last?: Movement
  previous?: Movement
  next?: Day
  day?: number
  days?: number
}

export interface PeriodRange {
  from: Day
  to: Day
}

export interface CalendarDay {
  date: Day
  income: Money
  expense: Money
  movements: Movement[]
  subscriptions: ScheduledCharge[]
  salaryExpected: boolean
}

export interface CalendarMonthSummary {
  month: string
  from: Day
  to: Day
  days: CalendarDay[]
  income: Money
  expense: Money
  net: Money
  elapsedDays: number
  averageDailyExpense: Money
  highestExpenseDay?: {date: Day; amount: Money}
  scheduledSubscriptions: ScheduledCharge[]
  expectedSalaries: Day[]
}

function clampDayInMonth(yearMonth: string, targetDay: number): Day {
  const lastDay = Number(monthEnd(`${yearMonth}-01`).slice(-2))
  return `${yearMonth}-${pad(Math.min(targetDay, lastDay))}`
}

/** Calcula la última nómina, la anterior y la próxima fecha estimada mediante la mediana de hasta 6 nóminas de los últimos 190 días (Req 92-93). */
export function payday(b: Book, now: Day = today()): PaydayInfo {
  ensure(validDay(now), 'La fecha de referencia no es válida.')

  const salaries = b.movements
    .filter(m => isSalary(b, m) && m.date <= now)
    .sort(recentFirst)

  const result: PaydayInfo = {}
  if (salaries.length === 0) return result

  result.last = salaries[0]
  if (salaries.length > 1) result.previous = salaries[1]

  const recent = salaries
    .filter(m => {
      const age = daysBetween(m.date, now)
      return age >= 0 && age <= 190
    })
    .slice(0, 6)

  if (recent.length === 0) return result

  const day = Math.round(median(recent.map(m => Number(m.date.slice(-2)))))
  const refMonth = now.slice(0, 7)
  const receivedThisMonth = salaries.some(m => m.date.slice(0, 7) === refMonth)

  let next: Day
  if (receivedThisMonth) {
    next = addMonths(`${refMonth}-01`, 1, day)
  } else {
    const thisMonthCandidate = clampDayInMonth(refMonth, day)
    next = thisMonthCandidate >= now ? thisMonthCandidate : addMonths(`${refMonth}-01`, 1, day)
  }

  result.day = day
  result.next = next
  result.days = daysBetween(now, next)
  return result
}

/** Devuelve únicamente las fechas de nóminas previstas dentro de [from, to], sin duplicar meses ya cobrados (Req 90, 92). */
export function salaryDates(b: Book, from: Day, to: Day, now: Day = today()): Day[] {
  ensure(validDay(from), 'La fecha inicial no es válida.')
  ensure(validDay(to), 'La fecha final no es válida.')
  ensure(validDay(now), 'La fecha de referencia no es válida.')
  if (from > to) return []

  const info = payday(b, now)
  if (!info.next || info.day === undefined) return []
  if (info.next > to) return []

  const recordedMonths = new Set<string>()
  for (const m of b.movements) {
    if (isSalary(b, m)) recordedMonths.add(m.date.slice(0, 7))
  }

  const dates: Day[] = []
  const startYear = Number(info.next.slice(0, 4))
  const startMonth = Number(info.next.slice(5, 7))
  const fromYear = Number(from.slice(0, 4))
  const fromMonth = Number(from.slice(5, 7))

  let step = info.next >= from ? 0 : Math.max(0, (fromYear - startYear) * 12 + (fromMonth - startMonth))
  let candidate = addMonths(info.next, step, info.day)
  while (candidate < from) {
    step += 1
    candidate = addMonths(info.next, step, info.day)
  }

  while (candidate <= to) {
    if (candidate >= now && !recordedMonths.has(candidate.slice(0, 7))) {
      dates.push(candidate)
    }
    step += 1
    candidate = addMonths(info.next, step, info.day)
  }

  return dates
}

/** Configura el inicio del período financiero (día 1..28 o 'salary') en las preferencias del libro (Req 111). */
export function setPeriodSetting(b: Book, value: number | 'salary'): void {
  ensure(
    value === 'salary' || (Number.isInteger(value) && value >= 1 && value <= 28),
    'El inicio del período financiero debe ser un día entero entre 1 y 28 o la fecha de nómina.',
  )
  b.settings.period = value
}

/** Calcula el rango inclusivo [from, to] del período financiero actual (0) o anteriores (-1..-12) (Req 111-112). */
export function period(b: Book, now: Day = today(), offset = 0): PeriodRange {
  ensure(validDay(now), 'La fecha de referencia no es válida.')
  ensure(
    Number.isInteger(offset) && offset <= 0 && offset >= -12,
    'El desplazamiento del período debe ser un entero entre -12 y 0.',
  )

  const setting = b.settings.period
  if (setting === 'salary') {
    const uniqueDates = Array.from(
      new Set(b.movements.filter(m => isSalary(b, m) && m.date <= now).map(m => m.date)),
    ).sort()

    if (uniqueDates.length === 0) {
      const from = addMonths(monthStart(now), offset, 1)
      return {from, to: monthEnd(from)}
    }

    const index = uniqueDates.length - 1 + offset
    if (index >= 0) {
      const from = uniqueDates[index]
      const nextStart = index + 1 < uniqueDates.length ? uniqueDates[index + 1] : addMonths(from, 1)
      return {from, to: addDays(nextStart, -1)}
    }

    const from = addMonths(monthStart(uniqueDates[0]), index, 1)
    return {from, to: monthEnd(from)}
  }

  ensure(
    Number.isInteger(setting) && setting >= 1 && setting <= 28,
    'La configuración del inicio de período no es válida.',
  )
  const refDay = Number(now.slice(-2))
  const baseMonth = refDay >= setting ? monthStart(now) : addMonths(monthStart(now), -1, 1)
  const from = addMonths(baseMonth, offset, setting)
  const nextStart = addMonths(baseMonth, offset + 1, setting)
  return {from, to: addDays(nextStart, -1)}
}

/** Genera la vista mensual del calendario separando operaciones realizadas, suscripciones y nóminas previstas (Req 90-91). */
export function calendarMonth(b: Book, yearMonth: string, now: Day = today()): CalendarMonthSummary {
  ensure(/^\d{4}-(0[1-9]|1[0-2])$/.test(yearMonth), 'El mes debe tener formato AAAA-MM válido.')
  ensure(validDay(now), 'La fecha de referencia no es válida.')

  const from: Day = `${yearMonth}-01`
  const to: Day = monthEnd(from)
  const totalDays = Number(to.slice(-2))

  const realized = b.movements
    .filter(m => !m.internal && m.date >= from && m.date <= to)
    .sort((a, c) => (a.date + (a.time ?? '') + a.createdAt).localeCompare(c.date + (c.time ?? '') + c.createdAt))

  const scheduledSubscriptions = to >= now ? schedule(b, from > now ? from : now, to) : []
  const expectedSalaries = salaryDates(b, from, to, now)
  const salarySet = new Set<Day>(expectedSalaries)

  const movesByDay = new Map<Day, Movement[]>()
  for (const m of realized) {
    const bucket = movesByDay.get(m.date)
    if (bucket) bucket.push(m)
    else movesByDay.set(m.date, [m])
  }

  const subsByDay = new Map<Day, ScheduledCharge[]>()
  for (const item of scheduledSubscriptions) {
    const bucket = subsByDay.get(item.date)
    if (bucket) bucket.push(item)
    else subsByDay.set(item.date, [item])
  }

  const days: CalendarDay[] = []
  let totalIncome: Money = 0
  let totalExpense: Money = 0
  let highestExpenseDay: {date: Day; amount: Money} | undefined

  for (let d = 1; d <= totalDays; d++) {
    const date: Day = `${yearMonth}-${pad(d)}`
    const dayMoves = movesByDay.get(date) ?? []
    let income: Money = 0
    let expense: Money = 0
    for (const m of dayMoves) {
      const amount = net(b, m)
      if (m.kind === 'income') income += amount
      else expense += amount
    }
    totalIncome += income
    totalExpense += expense
    if (expense > 0 && (!highestExpenseDay || expense > highestExpenseDay.amount)) {
      highestExpenseDay = {date, amount: expense}
    }

    days.push({
      date,
      income,
      expense,
      movements: dayMoves,
      subscriptions: subsByDay.get(date) ?? [],
      salaryExpected: salarySet.has(date),
    })
  }

  const refMonth = now.slice(0, 7)
  const elapsedDays = yearMonth < refMonth ? totalDays : yearMonth === refMonth ? Number(now.slice(-2)) : 0
  const averageDailyExpense = elapsedDays > 0 ? Math.round(totalExpense / elapsedDays) : 0

  const summary: CalendarMonthSummary = {
    month: yearMonth,
    from,
    to,
    days,
    income: totalIncome,
    expense: totalExpense,
    net: totalIncome - totalExpense,
    elapsedDays,
    averageDailyExpense,
    scheduledSubscriptions,
    expectedSalaries,
  }
  if (highestExpenseDay) summary.highestExpenseDay = highestExpenseDay
  return summary
}
