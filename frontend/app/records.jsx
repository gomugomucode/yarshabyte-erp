import {useState} from 'react'
import {ArrowRight,Building2,CheckCircle2,Users} from 'lucide-react'
import {sections} from './navigation'
import {useERP,Avatar,Pill,Listing,LinkDoc,Summary,num,money,date,code,iconProps} from './ui'
import {sum,low,orderState,balanceState,shift,isoDay,signed} from './metrics.mjs'

const amount=(name,get)=>[name,get,r=>get(r)==null?'—':money(get(r)),r=>get(r)==null?'':(get(r)/100).toFixed(2)]
const when=(name,get,time=false)=>[name,get,r=>date(get(r),time)]
const doc=(name,type,get)=>[name,r=>code(get(r),type),r=><LinkDoc id={get(r)} type={type}/>]
const stateCol=get=>['Status',get,r=><Pill value={get(r)}/>]
const statusMatch=get=>(row,status)=>get(row)===status

function CustomerName({name}) {
  return <span className="who"><Avatar name={name}/>{name}</span>
}

function PurchaseOrSale({order,purchase}) {
  return purchase?<LinkDoc type="purchase" id={purchase}/>:<LinkDoc id={order}/>
}

export function MovementSource({move}) {
  return move.sale||move.purchase?<PurchaseOrSale order={move.sale} purchase={move.purchase}/>:
    move.transfer?<LinkDoc type="transfer" id={move.transfer}/>:<LinkDoc type="movement" id={move.id}/>
}

export function PostingLink({entry}) {
  const {index}=useERP()
  const j=entry.reverses?index.journal.get(entry.reverses):entry
  const id=j.voucher
  if(j.source==='Payment') {
    const p=index.payments.get(id)
    return <PurchaseOrSale order={p.sale} purchase={p.purchase}/>
  }
  if(j.source==='Cash entry')return <LinkDoc id={id} type="cash"/>
  if(j.source==='Goods receipt')return <LinkDoc id={index.receipts.get(id).purchase} type="purchase"/>
  if(j.source==='Bill')return <LinkDoc id={id} type="purchase"/>
  if(['Opening','Receipt','Adjustment'].includes(j.source))return <LinkDoc type="movement" id={id}/>
  return <LinkDoc id={id}/>
}

function Inventories() {
  const {data,filter}=useERP()
  const [site,setSite]=useState('')
  const items=site?data.items.filter(i=>!i.service).map(i=>({...i,...i.locations.find(l=>l.warehouse===+site)})):data.items
  const state=i=>i.service?'Service':i.available<=0?'Out':i.available<=i.minimum?'Low':'In stock'
  const count=field=>r=>r.service?'—':r[field]
  return <>
    <Summary entries={[['On hand',num(sum(items,'onHand'))],['Reserved',num(sum(items,'reserved'))],['Incoming',num(sum(items,'incoming'))],['Stock value',money(sum(items,'value'))]]}/>
    <Listing key={site} title="Inventory" rows={items} filters={['Low','Out','In stock','Service']}
      match={(r,s)=>s==='Low'?!r.service&&r.available<=r.minimum:state(r)===s}
      tools={<select aria-label="Warehouse filter" value={site} onChange={e=>setSite(e.target.value)}><option value="">All warehouses</option>
        {data.warehouses.map(w=><option value={w.id} key={w.id}>{w.name}</option>)}</select>}
      empty="Add your first item or service" cols={[
        ['SKU',i=>i.sku,i=><LinkDoc type="item" id={i.id} context={{warehouse:+site||1}}>{i.sku}</LinkDoc>],
        ['Item',i=>i.name],amount('Price',i=>i.price),['On hand',count('onHand')],['Reserved',count('reserved')],['Incoming',count('incoming')],
        ['Available',count('available'),r=><strong>{count('available')(r)}</strong>],stateCol(state),amount('Value',r=>r.service?null:r.value)
      ]}>
      {filter==='Low'&&<div className="note">{low(items).length} items at or below the reorder level. Open a SKU to replenish.</div>}
    </Listing>
  </>
}

function Billing({buy}){
  const {data,index}=useERP()
  const title=buy?'Supplier bills':'Sales invoices'
  const rows=buy?data.purchases.filter(p=>['Closed','Received'].includes(p.status)):data.orders.filter(o=>o.status==='Shipped'||index.invoices.has(o.id))
  const docs=buy?data.bills:data.invoices
  const inv=r=>(buy?index.bills:index.invoices).get(r.id)
  const name=r=>buy?r.vendor:r.buyer
  const state=r=>balanceState(inv(r),data.today)
  const due=sum(docs,'due')
  const overdue=docs.filter(d=>d.due&&d.dueDate<data.today)
  return <>
    <Summary entries={[[buy?'Total payable':'Total receivable',money(due)],['Overdue',money(sum(overdue,'due'))],['Unbilled',rows.filter(r=>!inv(r)).length],['Open balances',docs.filter(i=>i.due).length]]}/>
    <Listing title={title} rows={rows}
      filters={['Outstanding','Unbilled','Overdue','Unpaid','Partial','Paid',...buy?[]:['Credited']]}
      match={(r,f)=>f==='Outstanding'?inv(r)?.due>0:state(r)===f}
      empty={buy?'Receive a purchase order before recording its bill':'Fulfill a sales order before invoicing'}
      search={r=>inv(r)?.reference} cols={[
        doc('Order',buy?'purchase':'order',r=>r.id),
        [buy?'Supplier':'Customer',name,r=><CustomerName name={name(r)}/>],
        [buy?'Bill':'Invoice',r=>inv(r)?buy?inv(r).reference:code(r.id,'invoice'):'—'],
        when('Due date',r=>inv(r)?.dueDate),stateCol(state),
        amount('Amount',r=>buy?r.received:r.total),amount('Balance',r=>inv(r)?.due)
      ]}/>
  </>
}

function Parties({buy}){
  const {data}=useERP()
  const title=buy?'Suppliers':'Customers'
  const docs=buy?data.purchases:data.orders
  const bills=buy?data.bills:data.invoices
  const rows=(buy?data.suppliers:data.customers).map(c=>{
    const ids=new Set(docs.filter(o=>(buy?o.supplier:o.customer)===c.id).map(o=>o.id))
    const charges=bills.filter(b=>!b.credited&&ids.has(buy?b.purchase:b.sale))
    return {...c,count:ids.size,total:sum(charges,'amount'),due:sum(charges,'due')}
  })
  return <Listing title={title} rows={rows} empty={buy?'Add your first supplier':'Add your first customer'} cols={[
    ['Name',c=>c.name,c=><LinkDoc id={c.id} type={buy?'supplier':'customer'}><CustomerName name={c.name}/></LinkDoc>],
    ['Contact',c=>c.contact||'—'],['Orders',c=>c.count],amount('Billed',c=>c.total),amount('Outstanding',c=>c.due)
  ]}/>
}

function Projects(){
  const {data}=useERP()
  const overdue=p=>!p.completed&&(p.due<data.today||p.tasks.some(t=>t.status!=='Done'&&t.due<data.today))
  const state=p=>p.completed?'Completed':overdue(p)?'Overdue':'Open'
  const progress=p=>p.tasks.filter(t=>t.status==='Done').length
  return <Listing title="Projects" rows={data.projects} filters={['Open','Completed','Overdue']}
    match={(p,f)=>f==='Open'?!p.completed:state(p)===f}
    search={p=>p.tasks.map(t=>t.title).join(' ')} empty="Start a customer project to organize tasks and costs"
    cols={[
      ['Project',p=>p.name,p=><LinkDoc type="project" id={p.id}>{p.name}</LinkDoc>],
      ['Customer',p=>p.buyer],
      ['Tasks',p=>progress(p)+' / '+p.tasks.length,p=><div className="task-progress"><progress value={progress(p)} max={p.tasks.length||1}/>{progress(p)} / {p.tasks.length}</div>],
      when('Due date',p=>p.due),stateCol(state),amount('Budget',p=>p.budget)
    ]}/>
}

function Settings(){
  const {data,open,can}=useERP()
  return <div className="settings-grid">
    <section className="panel settings-card"><Building2 size={22}/><h2>Company profile</h2><strong>{data.company.name}</strong>
      <p>{data.company.address||'No address on file'}</p><p>{data.company.contact||'No contact on file'}</p>
      {can('admin')&&<button onClick={()=>open('company')}>Edit profile</button>}</section>
    <section className="panel settings-card"><Users size={22}/><h2>My account</h2><strong>{data.user.name}</strong>
      <p>{data.user.username} · {data.user.role}</p><p>{data.demo?'Local sample database':'Neon PostgreSQL'} · NPR · Kathmandu</p>
      <button onClick={()=>open('account')}>{data.demo?'Preview a role':'Account settings'}</button></section>
    <section className="panel settings-card"><CheckCircle2 size={22}/><h2>Reconciliation</h2>
      {Object.entries(data.differences).map(([name,v])=><div className="between" key={name}><span>{name}</span><strong className={v?'negative':'positive'}>{v?money(v):'Matched'}</strong></div>)}
      <a href="#reports">Open reports <ArrowRight {...iconProps}/></a></section>
  </div>
}

export default function Records() {
  const {data,index,route,can,days,open,filter}=useERP()
  const title=sections[route][0]
  const orderStatus=o=>orderState(o,index.items)
  const quoteStatus=q=>['Sent','Draft'].includes(q.status)&&q.validUntil<data.today?'Expired':q.status
  const customer=['Customer',o=>o.buyer,o=><CustomerName name={o.buyer}/>]
  const created=when('Created',r=>r.created)
  const price=amount('Amount',o=>o.total)
  switch(route){
    case 'orders':return <Listing title={title} rows={data.orders} filters={['Draft','Confirmed','Shipped','Delivered','Cancelled','Returned','Period']}
      match={(o,s)=>s==='Period'?isoDay(o.created)>=shift(data.today,1-days)&&o.status!=='Cancelled':orderStatus(o)===s}
      empty="Create your first sales order" search={o=>o.lines.map(l=>index.items.get(l.item).sku).join(' ')}
      cols={[doc('Order','order',o=>o.id),customer,created,['Warehouse',o=>index.warehouses.get(o.warehouse).name],stateCol(orderStatus),price]}>
      {filter==='Period'&&<div className="note">Non-cancelled orders created in the last {days} days.</div>}
    </Listing>
    case 'quotes':return <Listing title={title} rows={data.quotes} filters={['Draft','Sent','Expired','Converted','Declined']} match={statusMatch(quoteStatus)}
      empty="Create a quotation to offer a price before reserving stock" cols={[
        doc('Quotation','quote',q=>q.id),customer,created,when('Valid until',q=>q.validUntil),stateCol(quoteStatus),price
      ]}/>
    case 'purchases':return <Listing title={title} rows={data.purchases} filters={['Open','Draft','Ordered','Partial','Received','Closed','Cancelled']}
      match={(o,s)=>s==='Open'?['Ordered','Partial'].includes(o.status):o.status===s} empty="Add a supplier and place your first purchase order"
      cols={[doc('Order','purchase',o=>o.id),['Supplier',p=>p.vendor],created,stateCol(p=>p.status),amount('Received',p=>p.received),price]}/>
    case 'customers':case 'suppliers':return <Parties buy={route==='suppliers'}/>
    case 'projects':return <Projects/>
    case 'inventory':return <Inventories/>
    case 'warehouses':return <Listing title={title} rows={data.warehouses.map(w=>{
      const positions=data.items.flatMap(i=>i.locations.filter(p=>p.warehouse===w.id))
      return {...w,units:sum(positions,'onHand'),available:sum(positions,'available'),reserved:sum(positions,'reserved'),value:sum(positions,'value')}
    })} cols={[
      ['Warehouse',w=>w.name,w=><LinkDoc type="warehouse" id={w.id}>{w.name}</LinkDoc>],
      ['Units on hand',w=>w.units],['Reserved',w=>w.reserved],['Available',w=>w.available],amount('Stock value',w=>w.value)
    ]}/>
    case 'stock':return <Listing title={title} rows={data.movements} empty="Receive stock to start a movement history" cols={[
      when('Date',m=>m.occurred,true),['SKU',m=>index.items.get(m.item).sku,m=><LinkDoc id={m.item} type="item">{index.items.get(m.item).sku}</LinkDoc>],
      ['Warehouse',m=>index.warehouses.get(m.warehouse).name],['Type',m=>m.kind],
      ['Source',m=>m.sale?code(m.sale):m.purchase?code(m.purchase,'purchase'):m.transfer?code(m.transfer,'transfer'):code(m.id,'movement'),m=><MovementSource move={m}/>],
      ['Units',m=>m.delta,m=><b className={m.delta>0?'positive':'negative'}>{m.delta>0?'+':''}{m.delta}</b>],
      amount('Value',m=>m.value)
    ]} search={m=>index.items.get(m.item).name+' '+m.note}/>
    case 'billing':case 'bills':return <Billing buy={route==='bills'}/>
    case 'payments':return <Listing title={title} rows={data.payments} filters={['Received','Paid','Reversed']}
      match={(p,f)=>f==='Reversed'?p.voided:!p.voided&&(f==='Received'?p.sale:p.purchase)}
      cols={[
        when('Date',p=>p.received,true),['Reference',p=>p.reference],['Type',p=>p.sale?'Received':'Paid'],
        ['Order',p=>p.sale?code(p.sale):code(p.purchase,'purchase'),p=><PurchaseOrSale order={p.sale} purchase={p.purchase}/>],
        stateCol(p=>p.voided?'Reversed':'Posted'),amount('Amount',p=>p.amount)
      ]}/>
    case 'cash':return <>
      <Summary entries={[['Cash balance',money(sum(data.journal,j=>signed(j,'Cash')))],['Cash in',money(sum(data.journal.filter(j=>j.debit==='Cash'),'amount'))],['Cash out',money(sum(data.journal.filter(j=>j.credit==='Cash'),'amount'))]]}/>
      <Listing title="Cash book" rows={data.journal.filter(j=>j.debit==='Cash'||j.credit==='Cash')}
        cols={[when('Date',j=>j.occurred,true),['Type',j=>j.source],['Account',j=>j.debit==='Cash'?j.credit:j.debit],
          ['Reference',j=>cashReference(index,j),j=><button className="link" onClick={()=>open('posting',j.id)}>{cashReference(index,j)}</button>],
          amount('In',j=>j.debit==='Cash'?j.amount:null),amount('Out',j=>j.credit==='Cash'?j.amount:null)]}/>
    </>
    case 'journal':return <Listing title={title} rows={data.journal} empty="Financial postings will appear here" cols={[
      when('Posted',j=>j.occurred,true),['Voucher',j=>j.source+' #'+j.voucher,j=><LinkDoc type="posting" id={j.id}>{j.source} #{j.voucher}</LinkDoc>],
      ['Debit',j=>j.debit],['Credit',j=>j.credit],amount('Amount',j=>j.amount)
    ]} search={j=>j.reason+' '+cashReference(index,j)}/>
    case 'activity':return <Listing title={title} rows={data.events} cols={[
      when('Time',e=>e.occurred,true),['Operator',e=>e.actor],['Action',e=>e.action],
      ['Record',e=>code(e.ref,e.subject),e=>e.subject==='member'?<a href="#team">{index.members.get(e.ref)?.name}</a>:e.subject==='company'?<a href="#settings">Company</a>:<LinkDoc type={e.subject} id={e.ref}/>]
    ]}/>
    case 'settings':return <Settings/>
    case 'team':return <Listing title={title} rows={data.members} cols={[
      ['Name',u=>u.name,u=><CustomerName name={u.name}/>],['Username',u=>u.username],['Role',u=>u.role],
      stateCol(u=>u.active?'Active':'Disabled'),['Access',u=>u.role,u=>can('admin')&&!data.demo&&u.role!=='Owner'?<button className="link" onClick={()=>open('member',u.id)}>Manage</button>:u.role]
    ]}><div className="note">{data.demo?'Preview each role from My account. Member editing is disabled in the demo.':'All active members can read all records. Roles control who can post changes.'}</div></Listing>
  }
}

function cashReference(index,j){
  const src=j.reverses?index.journal.get(j.reverses):j
  if(src.source==='Cash entry')return index.cash.get(src.voucher)?.reference
  if(src.source==='Payment')return index.payments.get(src.voucher)?.reference
  return src.source+' #'+src.voucher
}

