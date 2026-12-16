import {createContext, useContext} from 'react'
import {Layers} from 'lucide-react'

export const Context = createContext(null)
export const useAccount = () => useContext(Context)

export function Brand() {
  return <div className="brand"><Layers aria-hidden="true" strokeWidth={2.6}/><span>StockSmart</span></div>
}
