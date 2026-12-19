import {useState,createContext,useContext,useRef,useEffect} from 'react'
import {ArrowDown,ArrowUp,ArrowUpDown,ChevronLeft,ChevronRight,Download,Inbox,Search,X} from 'lucide-react'
import {prefixes} from './navigation'
import {csv} from './metrics.mjs'

export const Workspace=createContext(null)
export const useERP=()=>useContext(Workspace)
export const num=n=>n.toLocaleString('en-US')
export const money=n=>'NPR '+(n/100).toLocaleString('en-US',{minimumFractionDigits:n%100?2:0,maximumFractionDigits:2})
export const shortMoney=n=>Math.abs(n)<100000000?money(n):'NPR '+Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:2}).format(n/100)
export const date=(d,time=false)=>d?new Date(d).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kathmandu',...(time?{hour:'2-digit',minute:'2-digit'}:{})}):'—'
export const shortDate=d=>new Date(d).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'Asia/Kathmandu'})
export const code=(id,type='order')=>(prefixes[type]||type)+'-'+String(id).padStart(4,'0')
export const initials=name=>name.trim().split(/\s+/).slice(0,2).map(w=>w.charAt(0).toUpperCase()).join('')
export const iconProps={size:17,strokeWidth:1.85,'aria-hidden':true}

export function Logo() {
 return <span className="brand"><svg viewBox="0 0 44 44" width="34" height="34" aria-hidden="true"><rect width="44" height="44" rx="12" fill="#6246df"/><path fill="white" d="M6 10h9l9 13-4.6 6.6zM29 10h9L25 29v6h-7v-5z"/><path fill="#b4ffdb" d="M29 10h9l-7 10h-9z"/></svg>YarshaByte</span>
}
export function Avatar({name}) {
  return <span aria-hidden="true" className={'avatar color'+(Array.from(name).reduce((s,c)=>s+c.codePointAt(0),0)%6)}>{initials(name)}</span>
}
export function LinkDoc({type='order',id,children,context}) {
  const {open}=useERP()
  return <button className="link" type="button" onClick={()=>open(type,id,context)}>{children||code(id,type)}</button>
}
export function Pill({value}) {
  const status={
    green:['Paid','Shipped','Delivered','Received','Completed','Active','Converted','Done','In stock','Reconciled','Posted'],
    purple:['Confirmed','Ordered','In progress','Sent','Service','Owner'],
    amber:['Partial','Unpaid','Low','Pending','Due','Unbilled'],
    red:['Overdue','Cancelled','Disabled','Returned','Declined','Expired','Out','Reversed'],
    blue:['Open','On track','Operations','Accountant'],
  }
  const tone=Object.keys(status).find(k=>status[k].includes(value))||'gray'
  return <span className={'pill '+tone}>{value}</span>
}
export function Empty({title='No matching records',children}) {
  return <div className="empty"><Inbox size={27} strokeWidth={1.5}/><strong>{title}</strong>{children}</div>
}
export function Table({head,rows,empty,footer}) {
  if(!rows.length) return <Empty title={empty}/>
  return <div className="scroll"><table><thead><tr>{head.map((h,j)=><th key={j} scope="col">{h}</th>)}</tr></thead>
    <tbody>{rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody>
    {footer&&<tfoot><tr>{footer.map((v,j)=><td key={j}>{v}</td>)}</tr></tfoot>}
    </table></div>
}

export function exportRows(name,rows){
  const blob=new Blob([csv(rows)],{type:'text/csv;charset=utf-8'})
  const href=URL.createObjectURL(blob)
  const a=document.createElement('a')
  a.href=href
  a.download='YarshaByte-'+name.replaceAll(' ','-')+'.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(href),2000)
}

// Each column has a label, sortable value, optional render function and optional export value.
export function Listing({title,rows,cols,filters,match,tools,search,empty,children}) {
  const {route,filter}=useERP()
  const [query,setQuery]=useState('')
  const [sort,setSort]=useState(null)
  const [page,setPage]=useState(0)
  const q=query.toLowerCase().trim()
  const active=filters?.includes(filter)?filter:''
  const shown=rows.filter(r=>(!active||match(r,active))&&(!q||
    [...cols.map(c=>c[1](r)),search?.(r)].join(' ').toLowerCase().includes(q)))
  if(sort){
    const get=cols[sort.index][1]
    shown.sort((a,b)=>{
      const x=get(a),y=get(b)
      return sort.sign*(typeof x==='number'&&typeof y==='number'?x-y:String(x??'').localeCompare(String(y??''),'en',{numeric:true}))
    })
  }
  const size=12
  const current=Math.min(page,Math.max(0,Math.ceil(shown.length/size)-1))
  const start=current*size
  const headings=cols.map(([label],index)=>{
    const chosen=sort?.index===index
    const Icon=chosen?(sort.sign===1?ArrowUp:ArrowDown):ArrowUpDown
    return <button key={label} className={'sort'+(chosen?' chosen':'')} onClick={()=>{
      setSort({index,sign:chosen?-sort.sign:1});setPage(0)
    }}>{label}<Icon size={12}/></button>
  })
  const download=()=>exportRows(title,[cols.map(c=>c[0]),...shown.map(r=>cols.map(c=>(c[3]||c[1])(r)))])
  return <section className="panel listing">
    <div className="filters">
      <label className="search"><Search {...iconProps}/><input type="search" placeholder={'Search '+title.toLowerCase()+'…'} aria-label={'Search '+title.toLowerCase()} value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/></label>
      {tools}
      {filters&&<select aria-label="Filter records" value={active} onChange={e=>{location.hash=route+(e.target.value?'/'+encodeURIComponent(e.target.value):'');setPage(0)}}>
        <option value="">All {route==='inventory'?'items':'statuses'}</option>{filters.map(f=><option key={f}>{f}</option>)}</select>}
      <button onClick={download} disabled={!shown.length}><Download {...iconProps}/>Export</button>
    </div>
    {children}
    <Table head={headings} rows={shown.slice(start,start+size).map(r=>cols.map(c=>(c[2]||c[1])(r)))} empty={q||active?'No matches. Try a different filter.':empty}/>
    {!!shown.length&&<div className="pagination"><span>{start+1}–{Math.min(start+size,shown.length)} of {num(shown.length)} records</span>
      <button className="icon" aria-label="Previous page" disabled={!current} onClick={()=>setPage(current-1)}><ChevronLeft {...iconProps}/></button>
      <button className="icon" aria-label="Next page" disabled={start+size>=shown.length} onClick={()=>setPage(current+1)}><ChevronRight {...iconProps}/></button>
    </div>}
  </section>
}

export function Modal({title,children,close,busy,error,wide=false,back}) {
  const ref=useRef(null)
  useEffect(()=>{
    const dialog=ref.current
    dialog.showModal()
    const input=dialog.querySelector('[data-focus]')
    if(input) input.focus()
    return ()=>dialog.close()
  },[])
  return <dialog ref={ref} aria-labelledby="dialog-title" className={wide?'wide':''} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
      <div className="modal-title">{back&&<button className="icon" disabled={busy} aria-label="Back" onClick={back}><ChevronLeft size={20}/></button>}
        <h2 id="dialog-title">{title}</h2><button className="icon" aria-label="Close dialog" onClick={close} disabled={busy}><X size={19}/></button></div>
      <fieldset disabled={busy}>{children}</fieldset>
      {error&&<div className="error" role="alert">{error}</div>}
      {busy&&<div className="working" role="status">Saving…</div>}
  </dialog>
}
export function Summary({entries}) {
  return <div className="summary">{entries.map(([label,value])=><div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
}
