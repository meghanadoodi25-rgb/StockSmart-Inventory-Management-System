import {useState} from 'react'
import {Link} from 'react-router-dom'
import {Inbox,Search,ArrowDownLeft,ArrowUpRight} from 'lucide-react'

export const number=n=>n.toLocaleString('en-IN')
export const money=n=>n.toLocaleString('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2})
export function Empty({children}){
  return <div className="center"><Inbox/>{children}</div>
}
export function Filter({value,change,placeholder}){
  return <div className="input"><Search/><input type="search" aria-label={placeholder} placeholder={placeholder} value={value} onChange={e=>change(e.target.value)}/></div>
}
export function Transactions({rows,products,recent=false}){
  const [query,set]=useState(''),[type,choose]=useState('')
  const names=new Map(products.map(p=>[p._id,p.name]))
  const list=rows.filter(t=>(!type||t.type===type)&&[names.get(t.productId),t.productId,t.reason].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <section className="card">
    <div className="toolbar">{recent?<><h2>Recent transactions</h2><Link to="/history">View all →</Link></>:<>
      <Filter value={query} change={set} placeholder="Search product, ID or reason"/>
      <select aria-label="Movement type" value={type} onChange={e=>choose(e.target.value)}><option value="">All movements</option><option value="IN">Stock in</option><option value="OUT">Stock out</option></select></>}</div>
    {!list.length?<Empty>{rows.length?'No matching transactions':'No stock movements recorded yet'}</Empty>:<div className="overflow-auto">
      <table><thead><tr><th>Product</th><th>Type</th><th>Units</th>{!recent&&<><th>Before</th><th>After</th><th>Reason</th><th>Performed by</th></>}<th>Date & time</th></tr></thead>
      <tbody>{list.map(t=><tr key={t._id}><td>{names.get(t.productId)||t.productId}</td>
        <td><span className={'badge '+(t.type==='IN'?'green':'orange')}>{t.type==='IN'?<ArrowDownLeft/>:<ArrowUpRight/>}{t.type}</span></td>
        <td>{number(t.quantity)}</td>{!recent&&<><td>{t.previousStock}</td><td>{t.updatedStock}</td><td className="reason">{t.reason}</td><td>{t.performedByName || 'Not recorded'}</td></>}
        <td>{new Date(t.timestamp).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}</td></tr>)}</tbody></table>
    </div>}
  </section>
}
