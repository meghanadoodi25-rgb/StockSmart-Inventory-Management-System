import {useState} from 'react'
import {Link,useNavigate} from 'react-router-dom'
import {Mail,LockKeyhole,User,Eye,EyeOff,ArrowRight,LoaderCircle} from 'lucide-react'
import {Brand,useAccount} from './account'
import {api} from './api'

function Illustration(){
  return <svg aria-hidden="true" viewBox="0 0 520 320" className="w-full max-w-lg mx-auto">
    <defs>
      <linearGradient id="face" x2="1" y2="1"><stop stopColor="#43ebd4"/><stop offset="1" stopColor="#069589"/></linearGradient>
      <g id="box" strokeLinejoin="round" stroke="#092942" strokeWidth="2">
        <path d="M0 0 76 39 76 125 0 86Z" fill="url(#face)"/>
        <path d="M76 39 152 0V86L76 125Z" fill="#087b80"/>
        <path d="M0 0 76 -39 152 0 76 39Z" fill="#94fff0"/>
        <path d="M29 -15 47 -24 123 15 105 24Z" fill="#e0fffa" stroke="none"/>
        <path d="M105 24 123 15V44L105 53Z" fill="#78d7cd" stroke="none"/>
        <path d="M13 56 43 71V91L13 76Z" fill="#e0fffa" stroke="none"/>
        <path d="M18 64 37 74M18 69 29 75" stroke="#0f777c"/>
      </g>
    </defs>
    <g fill="none" stroke="#449dba" opacity=".32">
      {Array.from({length:12},(_,i)=><path key={i} d={'M0 '+(i*32-160)+'l520 267 M520 '+(i*32-160)+'l-520 267'}/>)}
    </g>
    <path d="M40 175 258 63 477 175 258 287Z" fill="#0d3852" stroke="#37e1cd" strokeDasharray="5 7"/>
    <use href="#box" x="101" y="123"/><use href="#box" x="266" y="123"/>
    <use href="#box" x="184" y="166"/><use href="#box" x="184" y="76"/>
    <g fill="#64f7da">{[[40,175],[477,175],[77,90],[436,243]].map(([x,y])=><circle key={x} cx={x} cy={y} r="4"/>)}</g>
  </svg>
}
export default function Auth({register}){
  const {login,notify}=useAccount(),navigate=useNavigate()
  const [visible,toggle]=useState(false),[busy,setBusy]=useState(false)
  async function submit(e){
    e.preventDefault()
    const body=Object.fromEntries(new FormData(e.currentTarget))
    if(new TextEncoder().encode(body.password).length>72)return notify('Password exceeds 72 bytes.',true)
    setBusy(true)
    try{
      const data=await api.post(register?'/auth/register':'/auth/login',body)
      if(register){navigate('/login');notify(data.message)}
      else{login(data);notify('Signed in successfully.')}
    }catch(err){notify(err.message,true)}finally{setBusy(false)}
  }
  return <div className="auth">
    <section className="hero"><Brand/><Illustration/>
      <div><h1>Inventory in focus.</h1><p>Track stock, monitor value and spot shortages across your entire catalog.</p></div>
    </section>
    <div className="formSide">
      <form onSubmit={submit}>
        <div className="lg:hidden mb-12"><Brand/></div>
        <h1>{register?'Create an account':'Welcome back'}</h1>
        <p className="mb-8 mt-2">{register?'Request read-only Staff access. An administrator must approve your account before you can sign in.':'Sign in to your StockSmart workspace.'}</p>
        {register&&<label>Full name<div className="input"><User/><input name="name" autoComplete="name" maxLength={100} required placeholder="Your name"/></div></label>}
        <label>Email address<div className="input"><Mail/><input type="email" name="email" required autoComplete="email" placeholder="you@company.com"/></div></label>
        <label>Password<div className="input"><LockKeyhole/><input type={visible?'text':'password'} required name="password" minLength={register?12:1} autoComplete={register?'new-password':'current-password'} placeholder={register?'At least 12 characters':'Enter your password'}/>
          <button type="button" aria-label={visible?'Hide password':'Show password'} onClick={()=>toggle(!visible)}>{visible?<EyeOff/>:<Eye/>}</button></div></label>
        <button disabled={busy} className="primary w-full mt-7">{register?'Create account':'Sign in'}{busy?<LoaderCircle className="animate-spin"/>:<ArrowRight/>}</button>
        <p className="text-center mt-6">{register?'Already registered? ':'New to StockSmart? '}<Link to={register?'/login':'/register'}>{register?'Sign in':'Create account'}</Link></p>
      </form>
    </div>
  </div>
}
