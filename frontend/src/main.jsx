import React,{useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter,Routes,Route,Navigate,NavLink,useLocation,Link} from 'react-router-dom'
import {Users,LayoutDashboard,Package,Warehouse,History,TriangleAlert,LogOut,Menu,PanelLeft,RefreshCw,LoaderCircle,CheckCircle2,CircleAlert,X,Bell} from 'lucide-react'
import '@fontsource-variable/inter'
import './styles.css'
import {api,setSessionProof,useData} from './api'
import Auth from './Auth'
import Catalog from './Catalog'
import StaffAccounts from './StaffAccounts'
import {Context,Brand,useAccount} from './account'
import {Transactions} from './shared'

const Dashboard=React.lazy(()=>import('./Dashboard'))

const commonPages=[
 ['/dashboard','Dashboard',LayoutDashboard,'Inventory overview'],
 ['/products','Products',Package,'Product management'],
 ['/inventory','Inventory',Warehouse,'Inventory management'],
 ['/history','Transactions',History,'Stock transaction history'],
 ['/alerts','Low stock alerts',TriangleAlert,'Low stock alerts']
]
function Workspace(){
  const {user,logout,signingOut}=useAccount()
  const pages=user.role==='Admin'
    ? [...commonPages, ['/users','User management',Users,'User management']]
    : commonPages
  const {pathname}=useLocation()
  const [mini,collapse]=useState(false),[open,show]=useState(false)
  const menu = React.useRef(null)
  const closeMenu = React.useRef(null)
  useEffect(()=>{
    if(!open)return
    const wide=window.matchMedia('(min-width: 1024px)')
    const close=()=>show(false)
    const escape=e=>{if(e.key==='Escape')close()}
    closeMenu.current?.focus()
    wide.addEventListener('change',close)
    window.addEventListener('keydown',escape)
    return ()=>{
      wide.removeEventListener('change',close)
      window.removeEventListener('keydown',escape)
      menu.current?.focus()
    }
  },[open])
  const page=pages.find(p=>p[0]===pathname)
  if(!page)return <Navigate to="/dashboard" replace/>
  return <div className={'shell '+(mini?'mini ':'')+(open?'open':'')}>
    {open&&<button className="shade" tabIndex={-1} aria-label="Close menu" onClick={()=>show(false)}/>}
    <aside id="sidebar" aria-label="Workspace navigation">
      <button ref={closeMenu} className="mobile absolute top-7 right-4" aria-label="Close navigation" onClick={()=>show(false)}><X/></button>
      <Brand/>
      <nav aria-label="Main">{pages.map(([url,label,Icon])=><NavLink key={url} aria-label={label} title={label} to={url} onClick={()=>show(false)}><Icon/><span>{label}</span></NavLink>)}</nav>
      <button className="signout" disabled={signingOut} onClick={logout} title="Sign out on all devices"><LogOut/><span>{signingOut?'Signing out…':'Sign out'}</span></button>
    </aside>
    <main inert={open}>
      <header>
        <button className="desktop" aria-label="Toggle sidebar" aria-controls="sidebar" aria-expanded={!mini} onClick={()=>collapse(!mini)}><PanelLeft/></button>
        <button ref={menu} className="mobile" aria-label="Open menu" aria-controls="sidebar" aria-expanded={open} onClick={()=>show(true)}><Menu/></button>
        <strong>{page[1]}</strong>
        <Link className="ml-auto" to="/alerts" aria-label="Low stock alerts"><Bell/></Link>
        <div className="avatar">{user.name.slice(0,1).toUpperCase()}</div>
        <div className="truncate"><b>{user.name}</b><small>{user.role}{user.role==='Staff'?' · Read only':''}</small></div>
      </header>
      {pathname==='/users'?<StaffAccounts/>:<Content key={pathname} path={pathname} title={page[3]}/>}
    </main>
  </div>
}
function Content({path,title}){
  const {products,extra,error,refresh}=useData(path)
  return <div className="content">
    <div className="flex items-center justify-between gap-3 mb-6"><h1>{title}</h1>
      <button className="outlineBtn" onClick={refresh} disabled={!products&&!error}><RefreshCw/>Refresh</button></div>
    {error?<div role="alert" className="card p-6 text-red-700">{error} <button onClick={refresh}>Try again</button></div>
    :!products?<div className="center" role="status"><LoaderCircle className="animate-spin"/>Loading inventory…</div>
    :path==='/dashboard'?<React.Suspense fallback={<div role="status" className="center">Loading charts…</div>}><Dashboard data={extra} products={products}/></React.Suspense>
    :path==='/history'?<Transactions rows={extra} products={products}/>
    :<Catalog {...{path,products,refresh}}/>}
  </div>
}
function App(){
  const [account,set]=useState(null),[toast,message]=useState(null)
  const [loading,setLoading]=useState(true),[unavailable,setUnavailable]=useState(false)
  const [signingOut,setSigningOut]=useState(false)
  const channel=React.useRef(null)
  function notify(text,error=false){message({text,error})}
  function applySession(data){
    setSessionProof(data?.csrfToken ?? null)
    set(data ? {user:data.user, expiresAt:data.expiresAt} : null)
  }
  async function logout(){
    if(signingOut)return
    setSigningOut(true)
    try {
      await api.post('/auth/logout')
      applySession(null)
      channel.current?.postMessage('changed')
      notify('Signed out on all devices.')
    } catch(err) {
      if(err.status!==401)notify('Sign-out could not be confirmed. Refresh and retry.',true)
    } finally { setSigningOut(false) }
  }
  function login(data){
    applySession(data)
    channel.current?.postMessage('changed')
  }
  useEffect(()=>{
    if(!toast)return
    const t=setTimeout(()=>message(null),4500)
    return ()=>clearTimeout(t)
  },[toast])
  useEffect(()=>{
    const controller=new AbortController()
    api.get('/auth/session',{signal:controller.signal})
      .then(data=>{if(!controller.signal.aborted)applySession(data)})
      .catch(err=>{if(!controller.signal.aborted && err.status!==401)setUnavailable(true)})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false)})
    function invalid(){
      applySession(null)
      notify('Session ended. Sign in again or contact your administrator.',true)
    }
    function restored(event){if(event.persisted)window.location.reload()}
    if('BroadcastChannel' in window){
      channel.current=new BroadcastChannel('stocksmart-session')
      channel.current.onmessage=()=>window.location.reload()
    }
    window.addEventListener('pageshow',restored)
    window.addEventListener('session-ended',invalid)
    return ()=>{
      controller.abort()
      channel.current?.close()
      window.removeEventListener('pageshow',restored)
      window.removeEventListener('session-ended',invalid)
    }
  },[])
  useEffect(()=>{
    if(!account)return
    const timer=setTimeout(()=>window.dispatchEvent(new Event('session-ended')),
      Math.max(0,account.expiresAt-Date.now()))
    return ()=>clearTimeout(timer)
  },[account])
  if(loading)return <div className="center" role="status"><LoaderCircle className="animate-spin"/>Checking session…</div>
  if(unavailable)return <div className="center" role="alert">Unable to check your session. <button onClick={()=>window.location.reload()}>Retry</button></div>
  return <Context.Provider value={{user:account?.user,login,logout,signingOut,notify}}>
    <Routes>
      {['login','register'].map(p=><Route key={p} path={'/'+p} element={account?<Navigate replace to="/dashboard"/>:<Auth key={p} register={p==='register'}/>}/>)}
      <Route path="*" element={account?<Workspace/>:<Navigate replace to="/login"/>}/>
    </Routes>
    {toast&&<div role="status" className={'toast '+(toast.error?'bad':'')}>{toast.error?<CircleAlert/>:<CheckCircle2/>}{toast.text}<button aria-label="Dismiss" onClick={()=>message(null)}><X/></button></div>}
  </Context.Provider>
}
createRoot(document.getElementById('root')).render(<BrowserRouter><App/></BrowserRouter>)
