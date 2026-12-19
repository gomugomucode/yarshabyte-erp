import {Printer,ArrowRight,Plus} from 'lucide-react'
import {useERP,Pill,Table,LinkDoc,Summary,money,date,code,iconProps} from './ui'
import {balanceState,orderState,sum} from './metrics.mjs'

function Settlement({id,buy,inv,returned}){
  const {data,can,open}=useERP()
  const payments=data.payments.filter(p=>(buy?p.purchase:p.sale)===id)
  return <>
    <div className="between doc-heading"><div><h3>{buy?'Supplier bill':'Invoice'} {code(id,buy?'bill':'invoice')}</h3>
      <small>{inv.reference&&inv.reference+' · '}Issued {date(inv.issued)} · Due {date(inv.dueDate)}</small></div>
      <Pill value={balanceState(inv,data.today)}/>
    </div>
    {!!payments.length&&<Table head={['Payment','Date','Amount','Status']} rows={payments.map(p=>[
      p.reference,date(p.received),money(p.amount),p.voided?<Pill value="Reversed"/>:can('finance')&&!returned?
        <button className="link negative" onClick={()=>open('confirm',null,{label:'Reverse payment',reason:true,danger:true,path:'payments/'+p.id+'/void',copy:'Reverse '+money(p.amount)+' ('+p.reference+') and reopen that amount on this document?'})}>Reverse</button>:'Posted'
    ])}/>}
    <div className="total">Balance due<strong>{money(inv.due)}</strong></div>
  </>
}

export function Document({type,id}) {
  const {data,index,save,open,can}=useERP()
  const buy=type==='purchase',quote=type==='quote'
  const order=(buy?index.purchases:quote?index.quotes:index.orders).get(id)
  const invoice=quote?null:(buy?index.bills:index.invoices).get(id)
  const {lines,status,warehouse,project,returned}=order
  const expired=quote&&['Draft','Sent'].includes(status)&&order.validUntil<data.today
  const display=buy||quote?(expired?'Expired':status):orderState(order,index.items)
  const party=buy?index.suppliers.get(order.supplier):index.customers.get(order.customer)
  const label=quote?'Quotation':buy?'Purchase order':'Sales order'
  const path=(quote?'quotes':buy?'purchases':'orders')+'/'+id+'/'
  const confirm=(action,label,copy,danger=false,reason=false)=>open('confirm',null,{path:path+action,label,copy,danger,reason})
  const serviceOnly=!buy&&lines.every(l=>index.items.get(l.item).service)
  const posted=buy?['Closed','Received'].includes(status):status==='Shipped'
  const due=invoice?.due
  const lineTable=<Table head={['Item','Qty',...buy?['Received']:[],'Rate','Amount']} rows={lines.map(l=>{
    const item=index.items.get(l.item)
    const rate=buy?l.cost:l.price
    return [<div>{item.name}<small>{item.sku}</small></div>,l.qty,...buy?[l.received]:[],money(rate),money(rate*l.qty)]
  })}/>
  return <>
    <div className="between doc-heading"><div><h3>{party.name}</h3><small>{label} · {date(order.created)}</small></div><Pill value={display}/></div>
    <div className="doc-info">
      {!serviceOnly&&<span>{index.warehouses.get(warehouse).name}</span>}
      {project&&<LinkDoc type="project" id={project}>{index.projects.get(project).name}</LinkDoc>}
      {quote&&<span>Valid until {date(order.validUntil)}</span>}
      {order.quote&&<LinkDoc type="quote" id={order.quote}/>}
      {quote&&order.order&&<LinkDoc id={order.order}/>}
    </div>
    {lineTable}
    <div className="total">{buy?'Ordered value':'Total'}<strong>{money(order.total)}</strong></div>
    {buy&&order.receipts.length>0&&<>
      <h3>Goods receipts</h3>
      <Table head={['Reference','Received','Units','Amount']} rows={order.receipts.map(r=>[
        <LinkDoc type="receiptDetail" id={r.id}>{r.reference}</LinkDoc>,date(r.occurred),sum(r.lines,'qty'),money(r.total)
      ])}/><div className="total">Received value<strong>{money(order.received)}</strong></div>
    </>}
    {invoice&&<Settlement {...{inv:invoice,buy,id,returned}}/>}
    {returned&&<p className="hint">Returned on {date(returned.occurred)} · {returned.reason} · Refunded {money(returned.refund)}</p>}
    {expired&&<p className="hint">This quotation has expired. Create a new quotation to offer current prices.</p>}
    {!quote&&!buy&&status==='Draft'&&<p>{serviceOnly?'Confirm this service before delivery.':'Confirmation reserves stock in the selected warehouse.'}</p>}
    {status==='Sent'&&<p>Convert the accepted quotation to a draft order at its quoted rates.</p>}
    {posted&&!invoice&&!quote&&<p>{buy?'Ready for a supplier bill.':'Ready for invoicing.'}</p>}
    <footer>
      <button className="print" onClick={()=>window.print()}><Printer {...iconProps}/>{invoice&&!buy?'Print invoice':'Print'}</button>
      {can('operations')&&<>
        {quote&&<>
          {['Draft','Sent'].includes(status)&&<button className="danger" onClick={()=>confirm('decline','Decline quotation','Mark this quotation as declined?',true)}>Decline</button>}
          {!expired&&status==='Draft'&&<button className="primary" onClick={()=>save(path+'send',{})}>Mark as sent</button>}
          {!expired&&status==='Sent'&&<button className="primary" onClick={()=>save(path+'convert',{})}>Convert to order<ArrowRight {...iconProps}/></button>}
        </>}
        {!quote&&['Draft','Confirmed','Ordered'].includes(status)&&<button className="danger" onClick={()=>confirm('cancel','Cancel order','Cancel '+code(id,type)+' and release any commitments?',true)}>Cancel order</button>}
        {!quote&&status==='Draft'&&<button className="primary" onClick={()=>save(path+(buy?'order':'confirm'),{})}>{buy?'Place order':'Confirm order'}</button>}
        {status==='Confirmed'&&<button className="primary" onClick={()=>confirm('ship',serviceOnly?'Mark delivered':'Ship order',serviceOnly?'Mark all services as delivered?':'Post the shipment and deduct these units from stock?')}>{serviceOnly?'Mark delivered':'Ship order'}</button>}
        {buy&&status==='Partial'&&<button onClick={()=>confirm('close','Close short','Close the remainder and bill only received quantities? No more deliveries will be accepted.')}>Close short</button>}
        {buy&&['Ordered','Partial'].includes(status)&&<button className="primary" onClick={()=>open('receipt',id)}>Receive items</button>}
      </>}
      {can('finance')&&!quote&&<>
        {!buy&&status==='Shipped'&&<button className="danger" onClick={()=>confirm('return','Return order',
          'Return all lines at their original stock value.'+(invoice?' Credit the invoice and record a cash refund of '+money(invoice.amount-invoice.due)+'. Process any actual refund separately.':''),true,true)}>Return order</button>}
        {posted&&!invoice&&<button className="primary" onClick={()=>open('charge',id,{buy})}>{buy?'Record bill':'Issue invoice'}</button>}
        {due>0&&<button className="primary" onClick={()=>open('pay',id,{buy})}>{buy?'Pay supplier':'Record payment'}</button>}
      </>}
    </footer>
    <article className="printout">
      <h1>{data.company.name}</h1><p>{data.company.address} {data.company.contact}</p>
      <div className="between"><h2>{invoice&&!buy?'Sales invoice '+code(id,'invoice'):label+' '+code(id,type)}</h2>
        <span>{invoice&&!buy?date(invoice.issued):date(order.created)}</span></div>
      <h3>{party.name}</h3><p>{party.contact}</p><p>{code(id,type)} · {display}{quote?' · Valid until '+date(order.validUntil):''}</p>
      {lineTable}
      <div className="total">Total<strong>{money(order.total)}</strong></div>
      {invoice&&!buy&&<>
        <p>Due {date(invoice.dueDate)} · {balanceState(invoice,data.today)}</p>
        {data.payments.filter(p=>p.sale===id&&!p.voided).map(p=><p key={p.id}>{date(p.received)} · {p.reference} · {money(p.amount)}</p>)}
        {returned&&<p>Credited {money(invoice.amount)} · Refunded {money(returned.refund)}</p>}
        <div className="total">Balance due<strong>{money(invoice.due)}</strong></div>
      </>}
      <small>{data.demo?'DEMO · ':''}Internal record · All amounts in Nepalese rupees</small>
    </article>
  </>
}

export function Party({type,id}){
  const {data,index,open,can}=useERP()
  const buy=type==='supplier'
  const p=(buy?index.suppliers:index.customers).get(id)
  const docs=(buy?data.purchases:data.orders).filter(o=>(buy?o.supplier:o.customer)===id)
  const charges=docs.map(o=>(buy?index.bills:index.invoices).get(o.id)).filter(i=>i&&!i.credited)
  return <>
    <h3>{p.name}</h3><p>{p.contact||'No contact on file'}</p>
    <Summary entries={[['Orders',docs.length],['Billed',money(sum(charges,'amount'))],['Balance',money(sum(charges,'due'))]]}/>
    <Table head={['Order','Date','Status','Total']} rows={docs.map(o=>[
      <LinkDoc type={buy?'purchase':'order'} id={o.id}/>,date(o.created),<Pill value={buy?o.status:orderState(o,index.items)}/>,money(o.total)
    ])} empty="No orders yet"/>
    {can('operations')&&<footer>
      {!buy&&<button onClick={()=>open('project',null,{customer:id})}>New project</button>}
      <button className="primary" onClick={()=>open(buy?'purchase':'order',null,{[type]:id})}><Plus {...iconProps}/>New order</button>
    </footer>}
  </>
}

export function Project({id}){
  const {data,index,can,open,save}=useERP()
  const p=index.projects.get(id)
  const expenses=data.cash.filter(c=>c.project===id&&!c.voided)
  const orders=data.orders.filter(o=>o.project===id)
  const invoices=orders.map(o=>index.invoices.get(o.id)).filter(i=>i&&!i.credited)
  const cogs=data.journal.filter(j=>j.source==='Shipment'&&index.orders.get(j.voucher).project===id&&index.orders.get(j.voucher).status==='Shipped')
  const cost=sum(expenses,'amount')+sum(cogs,'amount')
  const done=p.tasks.filter(t=>t.status==='Done').length
  return <>
    <div className="between doc-heading"><div><h3>{p.name}</h3><small>{p.buyer} · Due {date(p.due)}</small></div>
      <Pill value={p.completed?'Completed':'Open'}/></div>
    <Summary entries={[['Billed',money(sum(invoices,'amount'))],['Direct costs',money(cost)],['Budget left',money(p.budget-cost)]]}/>
    <p>Cost budget {money(p.budget)} · Stock issued plus linked expenses</p>
    <div className="between doc-heading"><h3>Tasks · {done} of {p.tasks.length} done</h3>
      {can('operations')&&!p.completed&&<button onClick={()=>open('task',id)}><Plus size={15}/>Add task</button>}
    </div>
    {p.tasks.map(t=><div className="task-row" key={t.id}><div><strong>{t.title}</strong><small className={t.due<data.today&&t.status!=='Done'?'negative':''}>{index.members.get(t.assignee)?.name||'Unassigned'} · {date(t.due)}</small></div>
      {can('operations')&&!p.completed?<select aria-label={'Status of '+t.title} value={t.status} onChange={e=>save('tasks/'+t.id+'/status',{status:e.target.value})}>
        {['To do','In progress','Done'].map(s=><option key={s}>{s}</option>)}</select>:<Pill value={t.status}/>}
    </div>)}
    {!!orders.length&&<><h3 className="doc-heading">Linked orders</h3>
      <Table head={['Order','Status','Total']} rows={orders.map(o=>[<LinkDoc id={o.id}/>,<Pill value={orderState(o,index.items)}/>,money(o.total)])}/></>}
    {expenses.map(c=><div key={c.id} className="between"><LinkDoc type="cash" id={c.id}>{c.note}</LinkDoc><span>{money(c.amount)}</span></div>)}
    <footer>
      {can('operations')&&<button disabled={!p.completed&&done!==p.tasks.length} onClick={()=>save('projects/'+id+'/'+(p.completed?'reopen':'complete'),{})}>{p.completed?'Reopen project':'Complete project'}</button>}
      {!p.completed&&can('finance')&&<button onClick={()=>open('cash',null,{project:id})}>New expense</button>}
      {!p.completed&&can('operations')&&<button className="primary" onClick={()=>open('order',null,{customer:p.customer,project:id})}>New order</button>}
    </footer>
  </>
}
