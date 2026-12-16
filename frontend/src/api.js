import axios from 'axios'
import {useEffect,useState} from 'react'

const baseURL = import.meta.env.VITE_API_URL?.trim() || '/api'
export const api=axios.create({baseURL,timeout:20000,withCredentials:true})
// Remove only the pre-Phase-4 login cache. Pending inventory retries stay intact.
sessionStorage.removeItem('stocksmart')
let csrfToken = null
export function setSessionProof(value) { csrfToken = value }

api.interceptors.request.use(async config=>{
  config.sessionProof = csrfToken
  if(!['get','head','options'].includes(config.method)){
    const guest = ['/auth/login','/auth/register'].includes(config.url)
    const proof = guest ? (await api.get('/auth/csrf')).csrfToken : csrfToken
    if(proof) config.headers['X-CSRF-Token'] = proof
  }
  return config
})
api.interceptors.response.use(r=>r.data,e=>{
  const data=e.response?.data
  const path=e.config?.url
  const publicRequest=['/auth/session','/auth/login','/auth/register','/auth/csrf'].includes(path)
  if(!publicRequest && csrfToken && e.config?.sessionProof===csrfToken &&
      (e.response?.status===401 || data?.code==='CSRF')){
    window.dispatchEvent(new Event('session-ended'))
  }
  const error = new Error(data?.details?.join(' ') || data?.error || 'Cannot reach StockSmart. Check your connection and try again.')
  error.status = e.response?.status
  return Promise.reject(error)
})
export function useData(path){
  const [state,set]=useState({})
  const [version,reload]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    const get=url=>api.get(url,{signal:controller.signal})
    const dashboard=path==='/dashboard', history=path==='/history'
    set({})
    Promise.all([get(path==='/alerts'?'/products/low-stock':'/products'),
      dashboard?get('/dashboard/summary'):history?get('/products/stock-transactions'):null])
      .then(([products,extra])=>{
        if(!controller.signal.aborted)set({products,extra})
      }).catch(e=>{if(!controller.signal.aborted)set({error:e.message})})
    return ()=>controller.abort()
  },[path,version])
  return {...state,refresh:()=>reload(n=>n+1)}
}
