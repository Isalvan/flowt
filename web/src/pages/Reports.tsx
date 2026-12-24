import {useMemo} from 'react'
import {recaps} from '../domain/insights'
import {useApp,useBook,useHistory} from '../store'
import {HistoryGate} from '../ui/kit'
import {Sections} from '../ui/sections'
import {RecapsSection} from './reports/RecapsSection'
import {ExportSection} from './reports/ExportSection'
import {RentaSection} from './reports/RentaSection'
import {WrappedBanner} from '../features/wrapped/Wrapped'
import './reports.css'

export default function Reports(){
  const b=useBook()
  const {query,day}=useApp()
  const history=useHistory()
  const asked=query.get('tab')
  const tab=asked==='exportar'||asked==='renta'?asked:'resumenes'

  const readIds=useMemo(()=>new Set(b.settings.readReports??[]),[b.settings.readReports])
  const summaryList=useMemo(()=>history==='ready'?recaps(b,day):[],[b,day,history])
  const unreadCount=useMemo(()=>summaryList.filter(s=>!readIds.has(s.id)).length,[summaryList,readIds])

  return <div className="stack reports-page">
    <Sections
      label="Secciones de informes"
      selected={tab}
      items={[
        {key:'resumenes',label:'Resúmenes',count:unreadCount},
        {key:'exportar',label:'Exportar informe'},
        {key:'renta',label:'Renta'},
      ]}
    />
    {tab==='exportar'
      ? <ExportSection/>
      : tab==='renta'
      ? <HistoryGate><RentaSection/></HistoryGate>
      : <HistoryGate><WrappedBanner always/><RecapsSection list={summaryList} readIds={readIds}/></HistoryGate>}
  </div>
}
