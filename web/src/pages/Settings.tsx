import {UserRound,SlidersHorizontal,Tags,Unplug,Mail} from 'lucide-react'
import {useMemo} from 'react'
import {hasReviews} from '../data/service'
import {bankWallets} from '../domain/common'
import {useApp,useBook} from '../store'
import {Sections,type Section} from '../ui/sections'
import {AccountSecurityTab} from './settings/AccountSecurity'
import {CategoriesTab} from './settings/CategoriesTab'
import {ConnectionsTab} from './settings/ConnectionsTab'
import {PreferencesTab} from './settings/PreferencesTab'
import {MailTab} from './settings/MailTab'
import './settings.css'

type SettingsTab='cuenta'|'correos'|'preferencias'|'categorias'|'conexiones'

const tabAliases:Record<string,SettingsTab>={
  cuenta:'cuenta',
  seguridad:'cuenta',
  correos:'correos',
  notificaciones:'cuenta',
  atajos:'cuenta',
  preferencias:'preferencias',
  analisis:'preferencias',
  categorias:'categorias',
  conexiones:'conexiones',
  revisiones:'conexiones'
}

export default function Settings(){
  const book=useBook()
  const {query}=useApp()

  const categoryIssues=useMemo(()=>{
    const activeBanks=new Set(bankWallets(book).map(w=>w.id))
    const catIds=new Set(book.categories.map(c=>c.id))
    const brokenCats=book.categories.filter(c=>!!c.walletId&&(c.kind==='income'||!activeBanks.has(c.walletId))).length
    const orphanMovs=book.movements.filter(m=>!m.internal&&!!m.categoryId&&!catIds.has(m.categoryId)).length
    const orphanSubs=book.subscriptions.filter(s=>!!s.categoryId&&!catIds.has(s.categoryId)).length
    return brokenCats+orphanMovs+orphanSubs
  },[book])

  const pendingQuestions=useMemo(
    ()=>hasReviews?book.revisions.filter(r=>r.issue&&!r.answer).length:0,
    [book.revisions]
  )

  const tabs:Section[]=[
    {key:'cuenta',label:'Cuenta y seguridad',compact:'Cuenta',icon:UserRound},
    {key:'preferencias',label:'Preferencias',icon:SlidersHorizontal},
    {key:'categorias',label:'Categorías',icon:Tags,count:categoryIssues},
    {key:'correos',label:'Correos del banco',compact:'Correos',icon:Mail},
    {key:'conexiones',label:'Conexiones',icon:Unplug,count:pendingQuestions}
  ]

  const requested=(query.get('tab')??'').trim().toLowerCase()
  const tab:SettingsTab=tabAliases[requested]??'cuenta'

  return <div className="stack settings-page">
    <Sections items={tabs} selected={tab} label="Secciones de ajustes"/>
    {tab==='correos'
      ?<MailTab/>
      :tab==='preferencias'
      ?<PreferencesTab/>
      :tab==='categorias'
        ?<CategoriesTab/>
        :tab==='conexiones'
          ?<ConnectionsTab/>
          :<AccountSecurityTab/>}
  </div>
}
