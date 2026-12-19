import {useState,useRef,useEffect} from 'react'
import {Icon,Orders,Pill,Table,money,code,date,status} from './ui'

function Details({data,id,open,save}) {
  const o=data.orders.find(o=>o.id===id)
  const i=data.invoices.find(i=>i.sale===id)
  const payments=data.payments.filter(p=>p.sale===id)
  const draft=o.status==='Draft'
  const change=action=>save('orders/'+id+'/'+action,{})
  return <>
    <div className="between"><strong>{o.buyer}</strong><Pill value={o.status}/></div>
    <Table head={['Item','Qty','Rate','Amount']} rows={o.lines.map(l=>[data.items.find(i=>i.id===l.item).name,l.qty,money(l.price),money(l.qty*l.price)])}/>
    <div className="between total">Total<strong>{money(o.total)}</strong></div>
    {(draft||o.status==='Confirmed')&&<>
      <p>{draft?'Confirmation reserves all items.':'Shipping deducts all units from stock and cannot be undone.'}</p>
      <footer><button className="danger" onClick={()=>confirm('Cancel '+code(id)+' and release reserved stock?')&&change('cancel')}>Cancel order</button>
      <button className="primary" onClick={()=>change(draft?'confirm':'ship')}>{draft?'Confirm order':'Ship order'}</button></footer>
    </>}
    {o.status==='Shipped'&&!i&&<footer><button className="primary" onClick={()=>confirm('Issue a final invoice for '+code(id)+'?')&&save('invoices',{sale:id})}>Issue invoice</button></footer>}
    {i&&<>
      <div className="between"><strong>{code(id,'INV')} · {date(i.issued)}</strong><Pill value={status(i)}/></div>
      {!!payments.length&&<Table head={['Payment','Reference','Received','Amount']} rows={payments.map(p=>[p.id,p.reference,date(p.received),money(p.amount)])}/>}
      <div className="between total">Balance due<strong>{money(i.due)}</strong></div>
      <footer><button onClick={()=>window.print()}>Print invoice</button>
        {!!i.due&&<button className="primary" onClick={()=>open('pay',id)}>Record payment</button>}</footer>
    </>}
  </>
}

function Editor({type,id,data,open,close,save}) {
  const {items,customers}=data
  const [lines,setLines]=useState(items.length?[{item:items[0].id,qty:1}]:[])
  if(type==='order'&&!customers.length) return <button onClick={()=>open('customer')}>Add a customer first</button>
  if(['order','receipt'].includes(type)&&!items.length) return <button onClick={()=>open('item')}>Add an item first</button>
  const options=items.map(i=><option key={i.id} value={i.id}>{i.name} · {i.sku} · {i.available} available</option>)
  const due=(data.invoices.find(i=>i.sale===id)?.due/100).toFixed(2)
  const labels={customer:'Save customer',item:'Save item',receipt:'Receive stock',order:'Save draft',pay:'Post payment'}
  const update=(index,patch)=>setLines(lines.map((l,i)=>i===index?{...l,...patch}:l))
  const next=items.find(i=>!lines.some(l=>l.item===i.id))
  function submit(event) {
    event.preventDefault()
    const d=Object.fromEntries(new FormData(event.currentTarget))
    switch(type) {
      case 'customer': return save('customers',d)
      case 'item': return save('items',{...d,opening:+d.opening,minimum:+d.minimum,price:Math.round(+d.price*100)})
      case 'receipt': return save('receipts',{item:+d.item,qty:+d.qty})
      case 'order': return save('orders',{customer:+d.customer,lines:lines.map(l=>({...l,qty:+l.qty}))})
      case 'pay': return save('payments',{sale:id,reference:d.reference,amount:Math.round(+d.amount*100)})
    }
  }
  return <form onSubmit={submit}>
    {type==='customer'&&<>
      <label>Customer name<input name="name" maxLength="100" required/></label>
      <label>Email or phone (optional)<input name="contact" maxLength="100"/></label>
    </>}
    {type==='item'&&<>
      <label>Item name<input name="name" maxLength="100" required/></label>
      <label>SKU<input name="sku" maxLength="24" required/></label>
      <label>Unit price (NPR)<input name="price" type="number" min=".01" max="1000000" step=".01" required/></label>
      <div className="pair"><label>Opening stock<input name="opening" type="number" min="0" max="1000000" defaultValue="0" required/></label>
      <label>Reorder level<input name="minimum" type="number" min="0" max="1000000" defaultValue="5" required/></label></div>
    </>}
    {type==='receipt'&&<>
      <label>Item<select name="item" defaultValue={id}>{options}</select></label>
      <label>Units received<input name="qty" type="number" min="1" max="1000000" defaultValue="1" required/></label>
    </>}
    {type==='pay'&&<>
      <label>Unique receipt reference<input name="reference" maxLength="100" required/></label>
      <label>Amount received (NPR)<input name="amount" type="number" min=".01" step=".01" max={due} defaultValue={due} required/></label>
      <p>Posted payments are final. Check the reference and amount.</p>
    </>}
    {type==='order'&&<>
      <label>Customer<select name="customer" required defaultValue=""><option value="">Select customer</option>
        {customers.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></label>
      <strong>Items and quantities</strong>
      {lines.map((l,i)=><div className="line" key={i}>
        <select aria-label="Item" value={l.item} onChange={e=>update(i,{item:+e.target.value})}>{options}</select>
        <input type="number" aria-label="Quantity" min="1" max="10000" required value={l.qty} onChange={e=>update(i,{qty:e.target.value})}/>
        <button type="button" aria-label="Remove row" disabled={lines.length===1} onClick={()=>setLines(lines.filter((_,j)=>j!==i))}><Icon name="x"/></button>
      </div>)}
      {next&&lines.length<50&&<button className="link" type="button" onClick={()=>setLines([...lines,{item:next.id,qty:1}])}><Icon name="plus"/>Add item</button>}
      <div className="between total">Draft total<strong>{money(lines.reduce((s,l)=>s+l.qty*items.find(i=>i.id===l.item).price,0))}</strong></div>
      <p>Stock is reserved when you confirm the order.</p>
    </>}
    <footer><button type="button" onClick={close}>Cancel</button><button className="primary">{labels[type]}</button></footer>
  </form>
}

export default function Dialog(props) {
  const {type,id,data,open,close,busy,error}=props
  const ref=useRef(null)
  useEffect(()=>{ref.current.showModal()},[])
  const title={view:code(id),order:'New sales order',history:data.customers.find(c=>c.id===id)?.name,
    item:'New item',receipt:'Receive stock',pay:'Payment · '+code(id,'INV'),customer:'New customer'}[type]
  return <>
    <dialog ref={ref} aria-labelledby="title" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
      <fieldset disabled={busy}>
        <div className="between"><h2 id="title">{title}</h2><button className="close" aria-label="Close" onClick={close}><Icon name="x"/></button></div>
        {type==='history'?<Orders orders={data.orders.filter(o=>o.customer===id)} open={open}/>:
          type==='view'?<Details {...props}/>:<Editor {...props}/>}
      </fieldset>
      <div role="alert">{error}</div>
    </dialog>
    {type==='view'&&data.invoices.some(i=>i.sale===id)&&<article id="printout"><h1>YarshaByte · Sales invoice</h1><h2>{title}</h2><Details {...props}/></article>}
  </>
}
