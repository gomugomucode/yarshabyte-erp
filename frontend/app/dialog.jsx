import {useState} from 'react'
import {ChevronRight,Search,ArrowUpRight,LogOut} from 'lucide-react'
import {commands,sections,canCreate} from './navigation'
import {useERP,Avatar,LinkDoc,Modal,Table,Summary,Empty,code,money,date,iconProps} from './ui'

import {Attention} from './dashboard'
import {Editor} from './forms'
import {Document,Party,Project} from './documents'
import {MovementSource,PostingLink} from './records'

function Find({quick=false}){
  const {data,open,close,can}=useERP()
  const [term,setTerm]=useState('')
  const q=term.toLowerCase().trim()
  const create=commands.filter(([key])=>canCreate(can,key))
  if(quick)return <div className="quick">{create.map(([key,name,Icon])=>
    <button key={key} onClick={()=>open(key)}><Icon {...iconProps}/>{name}<ChevronRight size={15}/></button>)}</div>
  const results=[]
  const add=(type,id,title,detail,search='')=>{
    if([title,detail,search].join(' ').toLowerCase().includes(q))results.push({type,id,title,detail})
  }
  for(const [key,[name]] of Object.entries(sections))add('page',key,name,'Workspace')
  for(const [key,name] of create)add('action',key,name,'Create')
  if(q){
    for(const r of data.customers)add('customer',r.id,r.name,'Customer',r.contact)
    for(const r of data.suppliers)add('supplier',r.id,r.name,'Supplier',r.contact)
    for(const r of data.items)add('item',r.id,r.name,r.sku)
    for(const r of data.projects)add('project',r.id,r.name,r.buyer,r.tasks.map(t=>t.title).join(' '))
    for(const r of data.quotes)add('quote',r.id,code(r.id,'quote'),r.buyer)
    for(const r of data.orders)add('order',r.id,code(r.id),r.buyer)
    for(const r of data.purchases)add('purchase',r.id,code(r.id,'purchase'),r.vendor)
    for(const r of data.invoices)add('order',r.sale,code(r.sale,'invoice'),'Invoice')
    for(const r of data.bills)add('purchase',r.purchase,code(r.purchase,'bill'),r.reference)
    for(const r of data.payments)add(r.sale?'order':'purchase',r.sale||r.purchase,r.reference,'Payment')
  }
  function go(row){
    if(!row)return
    if(row.type==='page'){close();location.hash=row.id}
    else if(row.type==='action')open(row.id)
    else open(row.type,row.id)
  }
  return <>
    <label className="search"><Search {...iconProps}/><input data-focus aria-label="Search all records" type="search" value={term} placeholder="Customers, items, orders, pages…" onChange={e=>setTerm(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();go(results[0])}}}/></label>
    <div className="results">
      {!results.length&&<Empty title="No records found"/>}
      {results.slice(0,40).map((r,i)=><button key={i} onClick={()=>go(r)}>{r.title}<small>{r.detail}</small><ArrowUpRight size={14}/></button>)}
      {results.length>40&&<p>Showing the first 40 results. Refine your search.</p>}
    </div>
  </>
}

function Account(){
  const {data,authenticate,open}=useERP()
  const user=data.user
  return <>
    <div className="who"><Avatar name={user.name}/><div><strong>{user.name}</strong><small>{user.username} · {user.role}</small></div></div>
    {data.demo?<><p className="hint">Preview how roles change available actions. All roles can read this sample workspace.</p>
      <div className="role-grid">{['Owner','Operations','Accountant','Viewer'].map(role=><button className={role===user.role?'primary':''} key={role} onClick={()=>authenticate('demo',{role})}>{role}</button>)}</div></>:
      <footer><button onClick={()=>open('password')}>Change password</button><button onClick={()=>authenticate('logout')}><LogOut {...iconProps}/>Sign out</button></footer>}
  </>
}

function StockDetail({type,id,ctx}){
  const {data,index,open,can}=useERP()
  if(type==='warehouse'){
    const site=index.warehouses.get(id)
    const lines=data.items.filter(i=>!i.service).map(i=>({item:i,...i.locations.find(l=>l.warehouse===id)}))
    return <>
      <h3>{site.name}</h3>
      <Table head={['Item','On hand','Reserved','Available','Value']} rows={lines.map(l=>[
        <LinkDoc type="item" id={l.item.id} context={{warehouse:id}}>{l.item.name}</LinkDoc>,l.onHand,l.reserved,l.available,money(l.value)
      ])}/>
      {can('operations')&&<footer><button onClick={()=>open('receive',null,{warehouse:id})}>Receive stock</button>
        <button className="primary" onClick={()=>open('transfer',null,{warehouse:id})}>Transfer stock</button></footer>}
    </>
  }
  const item=index.items.get(id)
  const moves=data.movements.filter(m=>m.item===id)
  return <>
    <h3>{item.name}</h3><p>{item.sku} · {money(item.price)} {item.service?' · Service':' · Reorder at '+item.minimum}</p>
    {!item.service&&<>
      <Summary entries={[['On hand',item.onHand],['Available',item.available],['Value',money(item.value)]]}/>
      <Table head={['Warehouse','On hand','Reserved','Available','Value']} rows={item.locations.map(l=>[
        index.warehouses.get(l.warehouse).name,l.onHand,l.reserved,l.available,money(l.value)
      ])}/>
      <h3 className="doc-heading">Recent movements</h3>
      <Table head={['Date','Type','Source','Units','Value']} rows={moves.slice(0,5).map(m=>[
        date(m.occurred),m.kind,<MovementSource move={m}/>,m.delta,money(m.value)
      ])}/>
    </>}
    {can('operations')&&<footer>
      {!item.service&&<>
        <button className="danger" onClick={()=>open('adjust',id,ctx)}>Write off</button>
        <button onClick={()=>open('transfer',null,{...ctx,item:id})}>Transfer</button>
        <button onClick={()=>open('receive',id,ctx)}>Receive</button>
        <button onClick={()=>open('purchase',null,{...ctx,item:id})}>Purchase</button>
      </>}
      <button className="primary" onClick={()=>open('order',null,{...ctx,item:id})}>New order</button>
    </footer>}
  </>
}

function LedgerDetail({type,id}){
  const {data,index,can,open}=useERP()
  if(type==='receiptDetail'){
    const receipt=index.receipts.get(id)
    return <><h3>{receipt.reference}</h3><p>{date(receipt.occurred,true)}</p>
      <Table head={['Item','Units received']} rows={receipt.lines.map(l=>[index.items.get(l.item).name,l.qty])}/>
      <div className="total">Received value<strong>{money(receipt.total)}</strong></div></>
  }
  if(type==='posting'){
    const j=index.journal.get(id)
    const reversal=data.journal.find(r=>r.reverses===id)
    return <>
      <h3>{j.source} #{j.voucher}</h3><p>{date(j.occurred,true)}</p>
      <Table head={['Account','Debit','Credit']} rows={[[j.debit,money(j.amount),'—'],[j.credit,'—',money(j.amount)]]}/>
      {j.reason&&<p>Reversal reason · {j.reason}</p>}
      {reversal&&<p>Reversed · {reversal.reason}</p>}
      <div className="total">Source document <PostingLink entry={j}/></div>
    </>
  }
  if(type==='cash'){
    const c=index.cash.get(id)
    return <>
      <h3>{c.note}</h3><p>{c.category} · {c.reference} · {date(c.occurred,true)}</p>
      {c.project&&<LinkDoc type="project" id={c.project}>{index.projects.get(c.project).name}</LinkDoc>}
      <div className="total">Amount<strong>{money(c.amount)}</strong></div>
      {c.voided?<p>Reversed {date(c.voided,true)}</p>:can('finance')&&<footer>
        <button className="danger" onClick={()=>open('confirm',null,{label:'Reverse entry',path:'cash/'+id+'/void',danger:true,reason:true,copy:'Reverse this '+money(c.amount)+' entry with a compensating posting?'})}>Reverse entry</button>
      </footer>}
    </>
  }
  const moves=type==='movement'?[index.movements.get(id)]:data.movements.filter(m=>m.transfer===id)
  return <><h3>{index.items.get(moves[0].item).name}</h3><p>{date(moves[0].occurred,true)} · {moves[0].kind}</p>
    <Table head={['Warehouse','Units','Value']} rows={moves.map(m=>[index.warehouses.get(m.warehouse).name,m.delta,money(m.value)])}/>
    {moves[0].note&&<p className="hint">{moves[0].note}</p>}</>
}

const titles={
  search:'Search workspace',quick:'Create new',account:'My account',alerts:'Needs attention',
  order:'New sales order',quote:'New quotation',purchase:'New purchase order',customer:'New customer',
  supplier:'New supplier',warehouse:'New warehouse',item:'New item',receive:'Receive stock',adjust:'Write off stock',
  transfer:'Transfer stock',receipt:'Receive items',charge:'Issue invoice',pay:'Record payment',
  project:'New project',task:'New task',cash:'New cash entry',member:'Add team member',password:'Change password',company:'Company profile'
}
export default function Dialog({type,id,ctx,nested}) {
  const {close,back,busy,error}=useERP()
  const props={type,id,ctx}
  let title=titles[type]
  let content
  const isDoc=['order','purchase','quote'].includes(type)
  const detail=!!id&&!['adjust','receive','receipt','charge','pay','task','member'].includes(type)
  const wide=isDoc||['inventory','warehouse','project','item','customer','supplier'].includes(type)&&detail
  if(detail)title=type==='receiptDetail'?code(id,'receipt'):type==='posting'?'Journal entry':code(id,type)
  if(type==='charge'&&ctx.buy)title='Record supplier bill'
  if(type==='pay'&&ctx.buy) title='Pay supplier'
  if(type==='member'&&id)title='Manage member'
  if(type==='confirm')title=ctx.label
  if(type==='search'||type==='quick')content=<Find quick={type==='quick'}/>
  else if(type==='account')content=<Account/>
  else if(type==='alerts')content=<Attention full/>
  else if(isDoc&&detail)content=<Document {...props}/>
  else if(type==='project'&&detail)content=<Project id={id}/>
  else if(detail&&['customer','supplier'].includes(type))content=<Party {...props}/>
  else if(detail&&['item','warehouse'].includes(type))content=<StockDetail {...props}/>
  else if(detail)content=<LedgerDetail {...props}/>
  else content=<Editor {...props}/>
  return <Modal {...{title,close,busy,error,wide}} back={nested?back:null}>{content}</Modal>
}
