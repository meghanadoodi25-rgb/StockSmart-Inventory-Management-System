import {PieChart,Pie,ResponsiveContainer,Tooltip,BarChart,Bar,CartesianGrid,XAxis,YAxis} from 'recharts'
import {Package,Boxes,Wallet,TriangleAlert,PackageX} from 'lucide-react'
import {Link} from 'react-router-dom'
import {Transactions,Empty,money,number} from './shared'
const colors=['#0d9488','#24558c','#67cfc1','#e7a044','#818cf8','#e77e83']
export default function Dashboard({data:d,products}){
  const metrics=[
    ['Total products',number(d.totalProducts),Package,'blue','/products'],
    ['Inventory value',money(d.totalInventoryValue),Wallet,'green','/products'],
    ['Units in stock',number(d.totalStockQuantity),Boxes,'blue','/inventory'],
    ['Low stock',number(d.lowStockCount),TriangleAlert,'orange','/alerts'],
    ['Out of stock',number(d.outOfStockCount),PackageX,'red','/alerts']
  ]
  const slices=d.categories.map((c,i)=>({...c,fill:colors[i%colors.length]}))
  const bars=['IN','OUT'].map((type,i)=>({name:i?'Stock out':'Stock in',units:d.stockSummary[type].quantity,fill:colors[i]}))
  return <div className="grid gap-5 min-w-0">
    <div className="metrics">{metrics.map(([label,value,Icon,tone,url])=><Link className="card metric" key={label} to={url}>
      <div className={'tile '+tone}><Icon/></div><p>{label}</p><strong>{value}</strong></Link>)}</div>
    <div className="charts">
      <section className="card p-5"><h2>Products by category</h2><p>Share of product catalog</p>
        {!slices.length?<Empty>Add products to see distribution</Empty>:<div className="slices">
          <div className="relative h-52 min-w-0">
            <div className="absolute inset-0 grid place-content-center text-center pointer-events-none"><strong className="text-2xl">{number(d.totalProducts)}</strong><small>Products</small></div>
            <ResponsiveContainer width="100%" height="100%"><PieChart>
              <Pie data={slices} dataKey="totalProducts" nameKey="category" innerRadius="65%" outerRadius="90%" paddingAngle={2} stroke="none"/>
              <Tooltip/>
            </PieChart></ResponsiveContainer></div>
          <div className="max-h-48 overflow-auto">{slices.map(c=><div className="legend" key={c.category}><i style={{background:c.fill}}/><span className="truncate" title={c.category}>{c.category}</span><b>{number(c.totalProducts)}</b></div>)}</div>
        </div>}
      </section>
      <section className="card p-5"><h2>Stock movement</h2><p>Units · All time</p>
        {!bars.some(b=>b.units)?<Empty>No movements recorded</Empty>:<div className="h-52 mt-4"><ResponsiveContainer width="100%" height="100%">
          <BarChart data={bars} margin={{top:12,right:12}}><CartesianGrid vertical={false} strokeDasharray="4 4" stroke="#e2e8f0"/>
            <XAxis dataKey="name" axisLine={false} tickLine={false}/><YAxis allowDecimals={false} width={55} axisLine={false} tickLine={false}/>
            <Tooltip cursor={{fill:'#f5f8fa'}}/><Bar dataKey="units" radius={[7,7,0,0]} maxBarSize={80}/>
          </BarChart></ResponsiveContainer></div>}
      </section>
    </div>
    <div className="lower">
      <Transactions rows={d.recentTransactions} products={products} recent/>
      <section className="card p-5"><h2>Top products</h2><p>By inventory value</p>
        {!d.topProducts.length?<Empty>No products yet</Empty>:d.topProducts.map((p,i)=><div key={p._id} className="rank">
          <span>{i+1}</span><div className="truncate">{p.name}<small>{p.sku}</small></div><b>{money(p.inventoryValue)}</b></div>)}
      </section>
    </div>
  </div>
}
