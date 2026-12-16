import {useState,useRef,useEffect} from 'react'
import {Plus,Trash2,Pencil,X,LoaderCircle} from 'lucide-react'
import {api} from './api'
import {useAccount} from './account'
import {Empty,Filter,money,number} from './shared'
import {productError,movementError} from '../../shared/inventory.mjs'

// Retain the exact request across a timeout, dialog close or reload in this tab.
function pendingKey(adminId,productId){
  return 'stocksmart:movement:'+adminId+':'+productId
}

function pendingFor(adminId,productId){
  return JSON.parse(sessionStorage.getItem(pendingKey(adminId,productId)))
}

const fields=[
 ['name','Product name'],['sku','SKU'],['category','Category'],['supplierName','Supplier name'],
 ['price','Unit price (₹)','number'],['minimumStockLevel','Minimum stock','number'],['stockQuantity','Opening quantity','number']
]
function Editor({action,product:p={},close,refresh}){
  const {notify,user}=useAccount()
  const dialog=useRef(null)
  const submitting=useRef(false)
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const moving=action==='Stock in'||action==='Stock out',remove=action==='Delete product'
  const key=pendingKey(user._id,p._id)
  const [pending,setPending]=useState(()=>moving?pendingFor(user._id,p._id):null)
  useEffect(()=>{dialog.current.showModal()},[])
  async function submit(e){
    e.preventDefault()
    if(submitting.current)return
    setError('')
    const body=Object.fromEntries(new FormData(e.currentTarget))
    for(const key of Object.keys(body)){
      if(['price','stockQuantity','minimumStockLevel','quantity'].includes(key)){
        body[key]=body[key].trim()===''?NaN:Number(body[key])
      }
    }
    const url='/products/'+p._id
    if(!remove && !moving){
      const problem=productError(body,Boolean(p._id))
      if(problem)return setError(problem)
    }
    submitting.current=true
    setBusy(true)
    try{
      if(remove)await api.delete(url)
      else if(moving){
        const request=pending || {action, body:{...body,operationId:crypto.randomUUID()}}
        const problem=movementError(request.body)
        if(problem)throw new Error(problem)
        sessionStorage.setItem(key,JSON.stringify(request))
        setPending(request)
        const recorded=await api.post(url+(request.action==='Stock in'?'/stock-in':'/stock-out'),request.body)
        if(recorded?.operationId!==request.body.operationId)throw new Error('Stock update could not be confirmed.')
        sessionStorage.removeItem(key)
      }
      else if(p._id)await api.put(url,body)
      else await api.post('/products',body)
      notify(remove?'Product deleted.':moving?'Stock movement recorded.':'Product saved.')
      close();refresh()
    }catch(err){
      if(moving && [400,404,409,413,415].includes(err.status)){
        sessionStorage.removeItem(key)
        setPending(null)
      }
      setError(err.message)
    }finally{
      submitting.current=false
      setBusy(false)
    }
  }
  return <dialog ref={dialog} onCancel={e=>busy?e.preventDefault():close()} aria-labelledby="edit-title">
    <form onSubmit={submit} noValidate>
      <div className="flex justify-between items-center mb-4"><h2 id="edit-title">{action}</h2><button aria-label="Close" type="button" disabled={busy} onClick={close}><X/></button></div>
      {remove?<p>Delete <b>{p.name}</b> ({p.sku}) from the catalog? This cannot be undone.</p>
      :moving?<><p>{p.name} · {number(p.stockQuantity)} units available</p>
        {pending&&!busy&&<p className="mt-3 text-amber-800" role="status">Confirmation pending. Retry this same request to check or complete it without counting it twice.</p>}
        <label>Quantity<input type="number" min="1" name="quantity" defaultValue={pending?.body.quantity} readOnly={!!pending||busy} required/></label>
        <label>Reason<input name="reason" defaultValue={pending?.body.reason} readOnly={!!pending||busy} required/></label></>
      :<div className="grid sm:grid-cols-2 gap-x-4">{fields.filter(([key])=>!p._id||key!=='stockQuantity').map(([key,label,type])=>
        <label key={key}>{label}<input name={key} type={type||'text'} defaultValue={p[key]} required min="0" step={key==='price'?'any':1}/></label>)}</div>}
      {error&&<p role="alert" className="mt-4 text-red-700">{error}</p>}
      <div className="flex justify-end gap-3 mt-7"><button type="button" className="outlineBtn" disabled={busy} onClick={close}>Cancel</button>
        <button className={'primary '+(remove?'danger':'')} disabled={busy}>{busy&&<LoaderCircle className="animate-spin"/>}{remove?'Delete':moving?(pending&&!busy?'Retry safely':'Confirm movement'):'Save product'}</button></div>
    </form>
  </dialog>
}
export default function Catalog({path,products,refresh}){
  const {user}=useAccount()
  const admin=user.role==='Admin',catalog=path==='/products',alerts=path==='/alerts'
  const [query,set]=useState(''),[editor,edit]=useState(null),[category,filter]=useState('')
  const rows=products.filter(p=>(!category||category===p.category)&&[p.name,p.sku,p.supplierName].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <section className="card">
    <div className="toolbar">
      <Filter value={query} change={set} placeholder="Search product, SKU or supplier"/>
      <select aria-label="Category" value={category} onChange={e=>filter(e.target.value)}><option value="">All categories</option>{[...new Set(products.map(p=>p.category))].sort().map(c=><option key={c}>{c}</option>)}</select>
      {admin&&catalog&&<button className="primary sm:ml-auto" onClick={()=>edit({action:'Add product'})}><Plus/>Add product</button>}
    </div>
    {!rows.length?<Empty>{query||category?'No matching products':alerts?'No products at or below minimum stock':'No products in the catalog yet'}</Empty>:<div className="overflow-auto">
      <table><thead><tr><th>Product / SKU</th><th>Category</th>{catalog&&<><th>Supplier</th><th>Unit price</th></>}<th>In stock</th><th>Minimum</th><th>Status</th>{admin&&<th>Actions</th>}</tr></thead>
      <tbody>{rows.map(p=>{
        const low=p.stockQuantity<=p.minimumStockLevel,out=p.stockQuantity===0
        const pending=admin&&!catalog&&pendingFor(user._id,p._id)
        return <tr key={p._id}><td><b>{p.name}</b><small>{p.sku}</small></td><td>{p.category}</td>{catalog&&<><td>{p.supplierName}</td><td>{money(p.price)}</td></>}
          <td>{number(p.stockQuantity)}</td><td>{number(p.minimumStockLevel)}</td>
          <td><span className={'badge '+(out?'red':low?'orange':'green')}>{out?'Out of stock':low?'Low stock':'In stock'}</span></td>
          {admin&&<td><div className="flex gap-4">{pending?
            <button className="text-teal-700" onClick={()=>edit({action:pending.action,product:p})}>Resume {pending.action.toLowerCase()}</button>
            :(catalog?['Edit product','Delete product']:alerts?['Stock in']:['Stock in','Stock out']).map(action=>
            <button key={action} title={action} aria-label={action+' '+p.name} className={action==='Delete product'?'text-red-600':'text-teal-700'} disabled={out&&action==='Stock out'} onClick={()=>edit({action,product:p})}>
              {action==='Edit product'?<Pencil/>:action==='Delete product'?<Trash2/>:action}</button>)}</div></td>}</tr>
      })}</tbody></table></div>}
    {editor&&<Editor {...editor} close={()=>edit(null)} refresh={refresh}/>}
  </section>
}
