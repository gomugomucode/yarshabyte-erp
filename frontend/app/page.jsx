'use client'

import {useState,useEffect,useMemo,useRef} from 'react'
import {Bell,ChevronDown,ChevronRight,Command,Menu,Plus,RefreshCw,Search,PanelLeftClose,PanelLeftOpen,LogOut,CheckCircle2,Building2,X,CalendarDays} from 'lucide-react'
import {groups,sections,canCreate} from './navigation'
import {Workspace,Logo,Avatar,iconProps,date} from './ui'
import {indexData,alerts,sum} from './metrics.mjs'
import Dashboard from './dashboard'
import Records from './records'
import Reports from './reports'
import Dialog from './dialog'

async function api(path,token,body,key) {
  const options=body?{method:'POST',headers:{
    'Content-Type':'application/json','X-CSRFToken':token,...(key?{'Idempotency-Key':key}:{})
  },body:JSON.stringify(body)}:{}
  const res=await fetch('/api/'+path,{cache:'no-store',...options})
  let result
  try {result=await res.json()} catch {throw new Error('The workspace did not respond. Check the Django server.')}
  if(!res.ok) throw Object.assign(new Error(result.error||'Could not complete the request.'),{status:res.status})
  return result
}

function SignIn({session,error,busy,authenticate}) {
  const setup=session.setup
  return <main className="auth-page"><section className="panel auth-card">
    <Logo/>
    <h1>{setup?'Set up your workspace':'Sign in'}</h1>
    <p>{setup?'Create the first owner for this Neon workspace.':'Access the YarshaByte workspace.'}</p>
    {setup&&!session.canSetup?<div className="hint">Start the local launcher to get a setup code, or create an owner with the Django createsuperuser command.</div>:
    <form onSubmit={e=>{e.preventDefault();authenticate(setup?'setup':'login',Object.fromEntries(new FormData(e.currentTarget)))}}>
      <fieldset disabled={busy}>
      {setup&&<><label>Launcher setup code<input name="code" required autoComplete="one-time-code" placeholder="From the terminal window"/></label>
        <label>Display name<input name="name" required maxLength={100} autoComplete="name"/></label></>}
      <label>Username<input name="username" required maxLength={100} autoComplete="username"/></label>
      <label>Password<input type="password" name="password" required maxLength={256} autoComplete={setup?'new-password':'current-password'} minLength={setup?12:1}/>{setup&&<small>Use at least 12 characters.</small>}</label>
      {error&&<div role="alert" className="error">{error}</div>}
      <button className="primary">{busy?'Opening…':setup?'Create owner':'Sign in'}<ChevronRight size={16}/></button>
      </fieldset>
    </form>}
  </section></main>
}

export default function App(){
  const [session,setSession]=useState(null)
  const [data,setData]=useState(null)
  const [hash,setHash]=useState('overview')
  const [stack,setStack]=useState([])
  const [busy,setBusy]=useState(false)
  const [loading,setLoading]=useState(true)
  const [failure,setFailure]=useState('')
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [mobile,setMobile]=useState(false)
  const [collapsed,setCollapsed]=useState(false)
  const [days,setDays]=useState(30)
  const retry=useRef(null), serial=useRef(0), submitting=useRef(false)
  const index=useMemo(()=>data?indexData(data):null,[data])
  const [route,filter='']=hash.split('/')
  const [title,,label,action]=sections[route]
  const [group,tabs]=groups.find(([,routes])=>routes.includes(route))
  const modal=stack.at(-1)
  const can=right=>data?.user.rights.includes(right)

  function close() {if(!submitting.current){setError('');setStack([]);retry.current=null}}
  function open(type,id,ctx={}) {
    if(submitting.current) return
    setError('');retry.current=null;setMobile(false)
    setStack(prev=>[...prev.slice(-6),{type,id,ctx}])
  }
  function back(){if(!submitting.current){setError('');setStack(prev=>prev.slice(0,-1));retry.current=null}}
  async function load(checkSession=false) {
    const current=++serial.current
    setLoading(true)
    setFailure('')
    try {
      if(checkSession) {
        const state=await api('session')
        if(current!==serial.current)return
        setSession(state)
        if(!state.user){setData(null);return}
      }
      const result=await api('workspace')
      if(current!==serial.current)return
      setData(result)
      return true
    } catch(err){
      if(current!==serial.current)return
      if(err.status===401&&!checkSession){
        setStack([]);setData(null)
        return load(true)
      }
      setFailure(err.message||'Check the local servers and try again.')
      return false
    } finally {if(current===serial.current)setLoading(false)}
  }
  async function authenticate(verb,body={}){
    if(submitting.current)return
    submitting.current=true;setBusy(true);setError('')
    try{
      const next=await api('session/'+verb,data?.csrf||session.csrf,body)
      setSession(next);setStack([]);setFailure('');setNotice('')
      if(verb==='logout'||verb==='demo') {
        setData(null)
        location.hash='overview'
      }
      if(next.user)await load()
      if(verb==='password')setNotice('Password updated')
    }catch(err){setError(err.message)}
    finally{submitting.current=false;setBusy(false)}
  }
  async function save(path,body,{follow=true}={}){
    if(submitting.current)return
    submitting.current=true;setBusy(true);setError('')
    const payload=JSON.stringify([path,body])
    const key=retry.current?.payload===payload?retry.current.key:crypto.randomUUID()
    retry.current={payload,key}
    try{
      const result=await api(path,data.csrf,body,key)
      retry.current=null
      const fresh=await load()
      setStack([])
      if(!fresh){
        setFailure('Saved. Refresh the workspace to see the updated records.')
        return
      }
      if(follow&&['order','purchase','quote','project'].includes(result.subject)){
        setStack([{type:result.subject,id:result.id,ctx:{}}])
      }
      setNotice(result.action)
    }catch(err){
      if(err.status===401){setStack([]);setData(null);await load(true)}
      else setError(err.status?err.message:'Result unknown. Retry unchanged to reuse this submission ID, or check Activity.')
    }finally{submitting.current=false;setBusy(false)}
  }

  useEffect(()=>{
    function navigate(){
      let path
      try{path=decodeURIComponent(location.hash.slice(1))}catch{path='overview'}
      setHash(Object.hasOwn(sections,path.split('/')[0])?path:'overview')
      setMobile(false);close()
      window.scrollTo(0,0)
    }
    navigate()
    setCollapsed(localStorage.getItem('yb-compact')==='1')
    window.addEventListener('hashchange',navigate)
    load(true)
    return ()=>window.removeEventListener('hashchange',navigate)
  },[])
  useEffect(()=>{
    function keys(e){
      if(e.key==='Escape')setMobile(false)
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&data&&!modal){
        e.preventDefault();open('search')
      }
    }
    window.addEventListener('keydown',keys)
    return ()=>window.removeEventListener('keydown',keys)
  },[data,modal])
  useEffect(()=>{document.title=title+' · YarshaByte ERP'},[title])
  useEffect(()=>{
    if(!notice)return
    const timer=setTimeout(()=>setNotice(''),3200)
    return ()=>clearTimeout(timer)
  },[notice])

  if(!data){
    if(session&&!session.user&&!failure)return <SignIn {...{session,authenticate,busy,error}}/>
    return <main className="auth-page"><div className="connecting"><Logo/>
      {failure?<><p role="alert">{failure}</p><button onClick={()=>load(true)}>Retry</button></>:<><span className="spinner"/><p>Opening workspace…</p></>}
    </div></main>
  }
  const issues=alerts(data)
  const count=sum(issues,'count')
  const current=data.user
  const toggle=()=>{localStorage.setItem('yb-compact',collapsed?'0':'1');setCollapsed(!collapsed)}
  const context={data,index,route,filter,open,close,back,save,can,busy,error,authenticate,days,setDays}
  return <Workspace.Provider value={context}>
    <div className={'app'+(collapsed?' compact':'')+(mobile?' mobile-open':'')}>
      {mobile&&<button className="scrim" aria-label="Dismiss menu" onClick={()=>setMobile(false)}/>}
      <aside>
        <div className="brandrow"><a href="#overview" aria-label="YarshaByte home" onClick={()=>setMobile(false)}><Logo/></a>
          <button className="icon mobile" aria-label="Close navigation" onClick={()=>setMobile(false)}><X {...iconProps}/></button>
        </div>
        <a className="company" href="#settings" title={data.company.name} onClick={()=>setMobile(false)}>
          <span className="company-icon"><Building2 size={18}/></span><div><strong>{data.company.name}</strong><small>{data.demo?'Demo workspace':'Neon workspace'}</small></div><ChevronDown size={14}/></a>
        <nav aria-label="Main">
          {groups.map(([name,routes,category])=>{
            const Icon=sections[routes[0]][1]
            return <div key={name}>{category&&<small className="nav-label">{category}</small>}
              <a href={'#'+routes[0]} title={name} aria-label={name} aria-current={name===group?'page':undefined} onClick={()=>setMobile(false)}>
              <Icon size={18} strokeWidth={1.8}/><span>{name}</span></a></div>
          })}
        </nav>
        <div className="account"><button className="person" title="My account" aria-label="My account" onClick={()=>open('account')}>
          <Avatar name={current.name}/><div><strong>{current.name}</strong><small>{current.role}</small></div><ChevronRight size={15}/></button></div>
      </aside>
      <main>
        <header>
          <button className="icon mobile" aria-label="Open navigation" onClick={()=>setMobile(true)}><Menu size={20}/></button>
          <button className="icon desktop" aria-label="Toggle sidebar" title="Toggle sidebar" onClick={toggle}>{collapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}</button>
          <div className="crumb"><span>Workspace</span><ChevronRight size={14}/><strong>{group}</strong></div>
          <button className="global-search" aria-label="Search workspace" onClick={()=>open('search')}><Search size={16}/><span>Search workspace</span><kbd><Command size={11}/> K</kbd></button>
          <button title="Refresh workspace" aria-label="Refresh workspace" className="icon" disabled={busy||loading} onClick={()=>load()}><RefreshCw size={17} className={loading?'spin':''}/></button>
          <button title="Notifications" aria-label="Notifications" className="icon bell" onClick={()=>open('alerts')}><Bell size={19}/>{count>0&&<i/>}</button>
          <button className="icon mobile" aria-label="My account" onClick={()=>open('account')}><Avatar name={current.name}/></button>
          {!data.demo&&<button className="icon desktop" title="Sign out" aria-label="Sign out" onClick={()=>authenticate('logout')}><LogOut size={17}/></button>}
        </header>
        <div className="page">
          {failure&&<div className="error" role="alert">{failure} <button onClick={()=>load()}>Refresh</button></div>}
          {error&&!modal&&<div role="alert" className="error">{error}</div>}
          <div className="heading"><div><h1>{route==='overview'?'Business overview':title}</h1>
          {route==='overview'&&<p>{new Date(data.today).toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Kathmandu'})}</p>}</div>
          <div className="actions">
            {route==='overview'&&<>
              <label className="period"><CalendarDays size={16}/><select aria-label="Dashboard period" value={days} onChange={e=>setDays(Number(e.target.value))}>{[7,14,30].map(n=><option key={n} value={n}>Last {n} days</option>)}</select></label>
              {current.rights.length>0&&<button className="primary" onClick={()=>open('quick')}><Plus size={17}/>Create<ChevronDown size={14}/></button>}
            </>}
            {route==='inventory'&&can('operations')&&<button onClick={()=>open('transfer')}>Transfer stock</button>}
            {action&&canCreate(can,action)&&<button className="primary" onClick={()=>open(action)}><Plus size={17}/>{label}</button>}
            {route==='team'&&!data.demo&&can('admin')&&<button className="primary" onClick={()=>open('member')}><Plus size={17}/>Add member</button>}
          </div></div>
          {tabs.length>1&&<div className="tabs">{tabs.map(tab=><a key={tab} href={'#'+tab} aria-current={tab===route?'page':undefined}>{sections[tab][0]}</a>)}</div>}
          {route==='overview'?<Dashboard/>:route==='reports'?<Reports/>:<Records key={route}/>}
        </div>
      </main>
      <div role="status" className="toast">{notice&&!modal&&<><CheckCircle2 size={17}/>{notice}</>}</div>
    </div>
    {modal&&<Dialog key={modal.type+'-'+modal.id+'-'+stack.length} {...modal} nested={stack.length>1}/>}
  </Workspace.Provider>
}
