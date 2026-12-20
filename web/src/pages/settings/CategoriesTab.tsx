import {useMemo,useState} from 'react'
import {Plus,Sparkles,Tags,TriangleAlert,Wallet,X} from 'lucide-react'
import {createCategory,editSubscription,viewMovement} from '../../actions'
import {associate} from '../../domain/activity'
import {bankWallets,norm,walletName} from '../../domain/common'
import type {Category} from '../../domain/model'
import {pendingCategories} from '../../domain/reviews'
import {chooseCategory} from '../../features/MovementDetail'
import {change,go,useBook} from '../../store'
import {dateLabel,readable} from '../../ui/format'
import {Mark} from '../../ui/icons'
import {Badge,Button,Empty,IconButton,Note,Panel,Row,SearchBox,Segmented,SmallSelect} from '../../ui/kit'

const kindLabels:Record<Category['kind'],string>={
  expense:'Gastos',
  income:'Ingresos',
  both:'Gastos e ingresos'
}

export function CategoriesTab(){
  const book=useBook()
  const [view,setView]=useState<'category'|'wallet'>('category')
  const [kindFilter,setKindFilter]=useState<'all'|Category['kind']>('all')
  const [search,setSearch]=useState('')

  const activeBanks=useMemo(()=>bankWallets(book),[book])
  const activeBankIds=useMemo(()=>new Set(activeBanks.map(w=>w.id)),[activeBanks])
  const categoryIds=useMemo(()=>new Set(book.categories.map(c=>c.id)),[book.categories])
  const pendingCount=useMemo(()=>pendingCategories(book).length,[book])

  const brokenAssociations=useMemo(()=>
    book.categories.filter(c=>!!c.walletId&&(c.kind==='income'||!activeBankIds.has(c.walletId)))
  ,[book.categories,activeBankIds])

  const orphanMovements=useMemo(()=>
    book.movements.filter(m=>!m.internal&&!!m.categoryId&&!categoryIds.has(m.categoryId))
  ,[book.movements,categoryIds])

  const orphanSubs=useMemo(()=>
    book.subscriptions.filter(s=>!!s.categoryId&&!categoryIds.has(s.categoryId))
  ,[book.subscriptions,categoryIds])

  const filteredCategories=useMemo(()=>{
    const q=norm(search)
    return book.categories.filter(c=>
      (kindFilter==='all'||c.kind===kindFilter)&&
      (!q||norm(c.name).includes(q)||norm(walletName(book,c.walletId)).includes(q))
    )
  },[book,kindFilter,search])

  const expenseCategories=useMemo(()=>book.categories.filter(c=>c.kind!=='income'),[book.categories])

  const assignWallet=(categoryId:string,walletId:string)=>{
    change(
      b=>associate(b,categoryId,walletId||undefined),
      walletId?'Asociación actualizada para futuras revisiones':'Asociación retirada'
    )
  }

  const brokenWalletReason=(c:Category)=>{
    if(c.kind==='income')return 'Las categorías solo de ingreso no pueden asociarse a una cartera.'
    const existing=book.wallets.find(w=>w.id===c.walletId)
    if(!existing)return 'La cartera asociada ya no existe.'
    if(!existing.active)return 'La cartera «'+existing.name+'» está inactiva.'
    return '«'+existing.name+'» no es una cartera bancaria activa.'
  }

  const totalIssues=brokenAssociations.length+orphanMovements.length+orphanSubs.length

  return <div className="stack">
    {totalIssues>0&&(
      <Panel
        title={<span className="inline"><TriangleAlert size={18} className="warning"/>Asociaciones por corregir</span>}
        subtitle="Hay referencias a carteras o categorías que ya no están disponibles."
        action={<Badge tone="warn">{totalIssues}</Badge>}
      >
        <div className="list">
          {brokenAssociations.map(c=><Row
            key={'broken-cat-'+c.id}
            icon={<Mark icon={c.icon} color={c.color} size={36}/>}
            title={c.name}
            description={brokenWalletReason(c)}
            tail={<div className="inline wrap">
              {c.kind!=='income'&&activeBanks.length>0&&(
                <SmallSelect
                  label={'Elegir cartera activa para '+c.name}
                  value=""
                  onChange={e=>{if(e.target.value)assignWallet(c.id,e.target.value)}}
                >
                  <option value="">Reasignar cartera…</option>
                  {activeBanks.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
                </SmallSelect>
              )}
              <Button size="sm" variant="danger-soft" onClick={()=>assignWallet(c.id,'')}>Quitar</Button>
            </div>}
          />)}
          {orphanMovements.slice(0,10).map(m=><Row
            key={'orphan-mov-'+m.id}
            icon={<Mark icon={Tags} color="var(--orange)" size={36}/>}
            title={m.concept}
            description={dateLabel(m.date,'long')+' · Su categoría ya no está disponible'}
            tail={<div className="inline wrap">
              <Button size="sm" variant="soft" onClick={()=>chooseCategory(m)}>Elegir categoría</Button>
              <Button size="sm" variant="ghost" onClick={()=>viewMovement(m)}>Ver</Button>
            </div>}
          />)}
          {orphanSubs.map(s=><Row
            key={'orphan-sub-'+s.id}
            icon={<Mark icon={Tags} color="var(--orange)" size={36}/>}
            title={s.name}
            description="Suscripción con una categoría que ya no está disponible"
            tail={<Button size="sm" variant="soft" onClick={()=>editSubscription(s)}>Corregir</Button>}
          />)}
        </div>
        {orphanMovements.length>10&&(
          <div className="panel-footer">
            <small>Mostrando 10 de {orphanMovements.length} movimientos cuya categoría ya no está disponible.</small>
          </div>
        )}
      </Panel>
    )}

    {pendingCount>0&&(
      <Note
        icon={Sparkles}
        action={<Button size="sm" variant="soft" onClick={()=>go('bandeja',{tab:'revisar'})}>Revisar en Bandeja</Button>}
      >
        Tienes {readable(pendingCount,'movimiento','movimientos')} con categoría pendiente o propuesta por confirmar.
      </Note>
    )}

    <Panel
      title="Categorías y carteras"
      subtitle="Las asociaciones se aplican a futuras revisiones de gastos."
      action={<Button variant="primary" icon={Plus} onClick={()=>createCategory()}>Nueva categoría</Button>}
    >
      <div className="flow">
        <div className="spread wrap">
          <Segmented<'category'|'wallet'>
            label="Modo de consulta de categorías"
            value={view}
            onChange={setView}
            options={[
              {key:'category',name:'Por categoría',icon:Tags},
              {key:'wallet',name:'Por cartera',icon:Wallet}
            ]}
          />
          {view==='category'&&(
            <div className="inline wrap settings-cat-filters">
              <SmallSelect
                label="Filtrar por tipo de operación"
                value={kindFilter}
                onChange={e=>setKindFilter(e.target.value as 'all'|Category['kind'])}
              >
                <option value="all">Todos los tipos</option>
                <option value="expense">Solo gastos</option>
                <option value="income">Solo ingresos</option>
                <option value="both">Gastos e ingresos</option>
              </SmallSelect>
              <SearchBox
                className="settings-cat-search"
                value={search}
                onChange={setSearch}
                placeholder="Buscar categoría o cartera"
              />
            </div>
          )}
        </div>

        {view==='category'?(
          filteredCategories.length?(
            <div className="list">
              {filteredCategories.map(c=>{
                const hasInvalidWallet=!!c.walletId&&(c.kind==='income'||!activeBankIds.has(c.walletId))
                const validWallet=c.walletId&&activeBankIds.has(c.walletId)?c.walletId:''
                return <Row
                  key={c.id}
                  className="settings-cat-row"
                  icon={<Mark icon={c.icon} color={c.color} size={36}/>}
                  title={<span className="inline wrap">
                    <span>{c.name}</span>
                    <Badge>{kindLabels[c.kind]}</Badge>
                    {c.custom&&<Badge tone="info">Propia</Badge>}
                    {hasInvalidWallet&&<Badge tone="warn">Revisar</Badge>}
                  </span>}
                  description={c.kind==='income'
                    ?'Categoría de ingresos.'
                    :hasInvalidWallet
                      ?brokenWalletReason(c)
                      :validWallet
                        ?'Asociada a '+walletName(book,validWallet)+' para futuras revisiones.'
                        :'Sin asociación fija (se propondrá la cartera principal).'}
                  tail={c.kind!=='income'?(
                    <div className="inline wrap">
                      <SmallSelect
                        label={'Cartera asociada a '+c.name}
                        value={validWallet}
                        disabled={!activeBanks.length&&!c.walletId}
                        onChange={e=>assignWallet(c.id,e.target.value)}
                      >
                        <option value="">Sin asociación</option>
                        {activeBanks.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
                      </SmallSelect>
                      {hasInvalidWallet&&(
                        <Button size="sm" variant="ghost" onClick={()=>assignWallet(c.id,'')}>Quitar</Button>
                      )}
                    </div>
                  ):hasInvalidWallet?(
                    <Button size="sm" variant="ghost" onClick={()=>assignWallet(c.id,'')}>Quitar</Button>
                  ):undefined}
                />
              })}
            </div>
          ):<Empty icon={Tags} title="Sin coincidencias" hint="Prueba con otro término o cambia el filtro de tipo."/>
        ):(
          <div className="settings-wallet-groups">
            {activeBanks.map(w=>{
              const assigned=expenseCategories.filter(c=>c.walletId===w.id)
              const assignable=expenseCategories.filter(c=>c.walletId!==w.id)
              return <section key={w.id} className="inset settings-wallet-card">
                <div className="spread wrap">
                  <div className="inline">
                    <Mark icon={w.icon} color={w.color} size={34}/>
                    <div>
                      <div className="inline wrap">
                        <strong>{w.name}</strong>
                        {w.main&&<Badge tone="info">Principal</Badge>}
                      </div>
                      <small>{readable(assigned.length,'categoría asociada','categorías asociadas')}</small>
                    </div>
                  </div>
                  {assignable.length>0&&(
                    <SmallSelect
                      label={'Asociar categoría a '+w.name}
                      value=""
                      onChange={e=>{if(e.target.value)assignWallet(e.target.value,w.id)}}
                    >
                      <option value="">Asociar categoría…</option>
                      {assignable.map(c=><option key={c.id} value={c.id}>{c.name}{c.walletId?' ('+walletName(book,c.walletId)+')':''}</option>)}
                    </SmallSelect>
                  )}
                </div>
                {assigned.length?(
                  <div className="settings-cat-chips">
                    {assigned.map(c=><span key={c.id} className="settings-cat-chip">
                      <Mark icon={c.icon} color={c.color} size={22}/>
                      <span>{c.name}</span>
                      <IconButton
                        icon={X}
                        size={14}
                        className="settings-chip-remove"
                        label={'Quitar asociación de '+c.name+' con '+w.name}
                        onClick={()=>assignWallet(c.id,'')}
                      />
                    </span>)}
                  </div>
                ):<small className="muted">Ninguna categoría de gasto asociada a esta cartera.</small>}
              </section>
            })}

            {!activeBanks.length&&(
              <Note tone="warn">No hay carteras bancarias activas disponibles para asociar categorías.</Note>
            )}

            <section className="inset settings-wallet-card">
              <div className="spread wrap">
                <div>
                  <strong>Sin cartera específica</strong>
                  <small>Usan la cartera principal al revisar gastos.</small>
                </div>
                <Badge>{expenseCategories.filter(c=>!c.walletId).length}</Badge>
              </div>
              {expenseCategories.some(c=>!c.walletId)?(
                <div className="list">
                  {expenseCategories.filter(c=>!c.walletId).map(c=><Row
                    key={c.id}
                    icon={<Mark icon={c.icon} color={c.color} size={30}/>}
                    title={c.name}
                    tail={activeBanks.length>0&&(
                      <SmallSelect
                        label={'Asociar '+c.name+' a una cartera'}
                        value=""
                        onChange={e=>{if(e.target.value)assignWallet(c.id,e.target.value)}}
                      >
                        <option value="">Elegir cartera…</option>
                        {activeBanks.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
                      </SmallSelect>
                    )}
                  />)}
                </div>
              ):<small className="muted">Todas las categorías de gasto tienen una cartera asignada.</small>}
            </section>
          </div>
        )}
      </div>
    </Panel>
  </div>
}
