import {useState} from 'react'
import {Plus,Trash2} from 'lucide-react'
import {useERP,money,code,iconProps} from './ui'
import {shift,sum} from './metrics.mjs'

const paisa=value=>Math.round(Number(value)*100)
export function Field({label,...props}) {
  return <label>{label}<input required maxLength={100} {...props}/></label>
}
export function Price({label,name,max=1000000,min=.01,...props}){
  return <Field label={label+' (NPR)'} type="number" {...{name,min,max}} step="0.01" {...props}/>
}
export function Select({label,rows,empty,...props}){
  return <label>{label}<select aria-label={label} required {...props}>
    {empty&&<option value="">{empty}</option>}
    {rows.map(row=><option value={row.id} key={row.id}>{row.name}</option>)}
  </select></label>
}
function Site({label='Warehouse',name='warehouse',...props}) {
  const {data}=useERP()
  return <Select {...{name,label}} rows={data.warehouses} {...props}/>
}
export function Form({children,submit,onSubmit,danger=false,disabled=false}){
  const {back}=useERP()
  return <form onSubmit={e=>{e.preventDefault();onSubmit(Object.fromEntries(new FormData(e.currentTarget)))}}>
    {children}
    <footer><button type="button" onClick={back}>Cancel</button><button disabled={disabled} className={danger?'danger':'primary'}>{submit}</button></footer>
  </form>
}
function Need({label,type}){
  const {open}=useERP()
  return <div className="need"><p>{label}</p><button className="primary" onClick={()=>open(type)}><Plus {...iconProps}/>Add {type}</button></div>
}
function ItemForm(){
  const {save}=useERP()
  const [service,setService]=useState(false)
  return <Form submit="Save item" onSubmit={d=>save('items',{sku:d.sku,name:d.name,price:paisa(d.price),service,
    ...(!service&&{warehouse:+d.warehouse,opening:+d.opening,cost:paisa(d.cost),minimum:+d.minimum})})}>
    <label>Type<select value={service?'service':'goods'} onChange={e=>setService(e.target.value==='service')}>
      <option value="goods">Stock item</option><option value="service">Service</option></select></label>
    <Field label={service?'Service name':'Item name'} name="name" data-focus/>
    <div className="pair"><Field label="SKU" name="sku" maxLength={24} placeholder="e.g. KB-84"/>
      <Price name="price" label="Selling price"/></div>
    {service?<p>Services are delivered without reserving or moving stock.</p>:<>
      <div className="pair"><Site defaultValue={1}/><Field type="number" name="minimum" min="0" max="1000000" defaultValue={5} label="Reorder level"/></div>
      <div className="pair"><Field type="number" name="opening" min="0" max="1000000" label="Opening units" defaultValue={0}/>
        <Price name="cost" label="Opening unit cost" min={0} defaultValue={0}/></div>
      <p>Opening cost sets stock value. Zero means these units have no recorded cost.</p>
    </>}
  </Form>
}

function StockForm({type,id,ctx}){
  const {save,data,index}=useERP()
  const items=data.items.filter(i=>!i.service)
  const [sku,setSku]=useState(id||ctx.item||items[0]?.id)
  const [warehouse,setWarehouse]=useState(ctx.warehouse||1)
  const [qty,setQty]=useState(1)
  if(!items.length)return <Need label="Add a stock item before moving inventory." type="item"/>
  if(type==='transfer'&&data.warehouses.length<2)return <Need label="Set up a second warehouse first." type="warehouse"/>
  const position=index.items.get(sku).locations.find(l=>l.warehouse===warehouse)
  const inwards=type==='receive'
  const transfer=type==='transfer'
  const path=inwards?'receipts':transfer?'transfers':'adjustments'
  return <Form submit={inwards?'Receive stock':transfer?'Transfer stock':'Write off stock'} disabled={!inwards&&+qty>position.available}
      danger={type==='adjust'} onSubmit={d=>save(path,{item:sku,warehouse,qty:+qty,...(inwards?{cost:paisa(d.cost),note:d.note}:transfer?{destination:+d.destination}:{reason:d.reason})})}>
    <Select label="Item" rows={items.map(i=>({id:i.id,name:i.name+' · '+i.sku}))} value={sku} onChange={e=>setSku(+e.target.value)}/>
    <Site label={transfer?'From warehouse':'Warehouse'} value={warehouse} onChange={e=>setWarehouse(+e.target.value)}/>
    {transfer&&<Select label="To warehouse" name="destination" rows={data.warehouses.filter(w=>w.id!==warehouse)}/>}
    <Field label="Quantity" type="number" min={1} max={1000000} value={qty} onChange={e=>setQty(e.target.value)}/>
    <p className="hint">{position.available} available · {position.reserved} reserved at this location</p>
    {inwards?<><Price name="cost" label="Unit cost" min={0} defaultValue={0}/><Field label="Receipt note (optional)" name="note" required={false}/>
      <p>For stock from an existing purchase order, use Receive items on that order instead.</p></>:
      !transfer&&<Field label="Reason for write-off" name="reason"/>}
  </Form>
}

function DocumentForm({type,ctx}){
  const {save,data,index}=useERP()
  const purchase=type==='purchase'
  const quote=type==='quote'
  const contacts=purchase?data.suppliers:data.customers
  const items=data.items.filter(i=>!purchase||!i.service)
  const [contact,setContact]=useState(ctx.customer||ctx.supplier||'')
  const [warehouse,setWarehouse]=useState(ctx.warehouse||1)
  const [lines,setLines]=useState([{item:ctx.item||items[0]?.id,qty:1,cost:''}])
  if(!contacts.length)return <Need type={purchase?'supplier':'customer'} label={'First add a '+(purchase?'supplier.':'customer.')}/>
  if(!items.length)return <Need type="item" label={purchase?'Add an item with stock tracking.':'Add an item or service.'}/>
  const projects=data.projects.filter(p=>p.customer===contact&&!p.completed)
  const next=items.find(i=>!lines.some(l=>l.item===i.id))
  const update=(i,patch)=>setLines(lines.map((l,j)=>i===j?{...l,...patch}:l))
  const total=l=>(purchase?paisa(l.cost):index.items.get(l.item).price)*Number(l.qty)
  const submit=d=>save(purchase?'purchases':quote?'quotes':'orders',{
    warehouse,...(purchase?{supplier:contact}:{customer:contact,project:+d.project||null}),
    ...(quote&&{validUntil:d.validUntil}),
    lines:lines.map(l=>({item:l.item,qty:+l.qty,...(purchase&&{cost:paisa(l.cost)})}))
  })
  return <Form submit="Save draft" onSubmit={submit}>
    <div className="pair">
      <Select label={purchase?'Supplier':'Customer'} data-focus rows={contacts} empty={'Choose '+(purchase?'supplier':'customer')} value={contact} onChange={e=>setContact(+e.target.value)}/>
      <Site value={warehouse} onChange={e=>setWarehouse(+e.target.value)}/>
    </div>
    {quote&&<Field label="Valid until" type="date" name="validUntil" min={data.today} defaultValue={shift(data.today,14)}/>}
    {!purchase&&projects.length>0&&<Select key={contact} label="Project (optional)" name="project" required={false} empty="No project" defaultValue={ctx.project||''} rows={projects}/>}
    <div className="line-head"><span>Item</span><span>Quantity</span><span>{purchase?'Unit cost (NPR)':'Rate (NPR)'}</span><span/></div>
    {lines.map((l,i)=>{
      const current=index.items.get(l.item)
      const available=current.locations.find(p=>p.warehouse===warehouse)?.available
      return <div className="line" key={i}>
        <select aria-label={'Item '+(i+1)} required value={l.item} onChange={e=>update(i,{item:+e.target.value,cost:''})}>
          {items.map(item=><option key={item.id} value={item.id} disabled={lines.some((line,j)=>line.item===item.id&&j!==i)}>{item.name} · {item.sku}</option>)}
        </select>
        <input type="number" aria-label={'Quantity '+(i+1)} min={1} max={10000} step={1} required value={l.qty} onChange={e=>update(i,{qty:e.target.value})}/>
        {purchase?<input aria-label={'Unit cost '+(i+1)} placeholder="0.00" type="number" min=".01" max={1000000} step=".01" required value={l.cost} onChange={e=>update(i,{cost:e.target.value})}/>:<strong>{numRate(current.price)}</strong>}
        <button className="icon" type="button" aria-label={'Remove line '+(i+1)} disabled={lines.length===1} onClick={()=>setLines(lines.filter((_,j)=>j!==i))}><Trash2 size={16}/></button>
        <small className={!purchase&&available<l.qty?'negative':''}>{current.service?'Service':available+' available'} · {money(total(l))}</small>
      </div>
    })}
    {next&&lines.length<50&&<button className="link" type="button" onClick={()=>setLines([...lines,{item:next.id,qty:1,cost:''}])}><Plus size={15}/>Add line</button>}
    <div className="total"><span>Draft total</span><strong>{money(sum(lines,total))}</strong></div>
    <p>{purchase?'Place the order after review. Stock changes when items arrive.':quote?'Mark as sent after sharing the quotation. No message is sent automatically.':'Stock is reserved when you confirm this order.'}</p>
  </Form>
}
const numRate=n=>(n/100).toLocaleString('en-US',{minimumFractionDigits:2})

function Receiving({id}){
  const {index,save}=useERP()
  const order=index.purchases.get(id)
  const lines=order.lines.filter(l=>l.qty>l.received)
  const [qty,setQty]=useState(lines.map(l=>l.qty-l.received))
  const amount=sum(lines.map((l,i)=>l.cost*Number(qty[i])),v=>v)
  return <Form submit="Post receipt" disabled={!amount} onSubmit={d=>save('purchases/'+id+'/receive',{
       reference:d.reference,lines:lines.map((l,i)=>({item:l.item,qty:+qty[i]})).filter(l=>l.qty>0)
    })}>
    <p className="hint">{order.vendor} · {code(id,'purchase')} · {index.warehouses.get(order.warehouse).name}</p>
    <Field data-focus name="reference" label="Delivery reference"/>
    <p>Enter the units that arrived. Leave other quantities at zero.</p>
    {lines.map((l,i)=><label key={l.item} className="receive-line"><span>{index.items.get(l.item).name}<small>{l.qty-l.received} remaining · {money(l.cost)} each</small></span>
      <input aria-label={'Received quantity '+(i+1)} required type="number" value={qty[i]} min="0" max={l.qty-l.received} onChange={e=>setQty(qty.map((v,j)=>j===i?e.target.value:v))}/></label>)}
    <div className="total">Received value<strong>{money(amount)}</strong></div>
  </Form>
}

function FinanceForm({type,id,ctx}){
  const {data,index,save}=useERP()
  const [category,setCategory]=useState(data.expenses[0])
  if(type==='cash')return <Form submit="Post cash entry" onSubmit={d=>save('cash',{...d,project:+d.project||null,amount:paisa(d.amount)})}>
    <label>Category<select name="category" value={category} onChange={e=>setCategory(e.target.value)}>
      <optgroup label="Expenses">{data.expenses.map(c=><option key={c}>{c}</option>)}</optgroup>
      <optgroup label="Owner equity"><option>Capital</option><option>Drawings</option></optgroup></select></label>
    <Field label="Description" name="note" data-focus/>
    <Field label="Unique reference" name="reference"/>
    <Price name="amount" max={10000000000} label={category==='Capital'?'Cash received':'Cash paid'}/>
    {data.expenses.includes(category)&&<Select label="Project (optional)" empty="No project" name="project" required={false} rows={data.projects.filter(p=>!p.completed)} defaultValue={ctx.project||''}/>}
    <p>Use the invoice or bill for customer and supplier payments.</p>
  </Form>
  const purchase=ctx.buy
  const order=(purchase?index.purchases:index.orders).get(id)
  const info=purchase?{purchase:id}:{sale:id}
  const inv=(purchase?index.bills:index.invoices).get(id)
  const name=purchase?order.vendor:order.buyer
  if(type==='charge')return <Form submit={purchase?'Record bill':'Issue invoice'} onSubmit={d=>save(purchase?'bills':'invoices',{...info,...d})}>
    <p className="hint">{name} · {code(id,purchase?'purchase':'order')}</p>
    {purchase&&<Field label="Supplier invoice reference" data-focus name="reference"/>}
    <Field label="Due date" type="date" min={data.today} defaultValue={shift(data.today,30)} name="dueDate"/>
    <div className="total">Amount<strong>{money(purchase?order.received:order.total)}</strong></div>
    <p>{purchase?'Verify the received value against the supplier invoice.':'This issues an internal invoice. You can print a copy after posting.'}</p>
  </Form>
  const remaining=(inv.due/100).toFixed(2)
  return <Form submit="Post payment" onSubmit={d=>save('payments',{...info,reference:d.reference,amount:paisa(d.amount)})}>
    <p className="hint">{name} · {code(id,purchase?'bill':'invoice')} · {money(inv.due)} outstanding</p>
    <Field name="reference" label="Unique payment reference" data-focus/>
    <Price name="amount" label={purchase?'Amount paid':'Amount received'} defaultValue={remaining} max={remaining}/>
    <p>Record an actual payment, in full or in part. This does not move funds through a bank.</p>
  </Form>
}

function ProjectForm({type,id,ctx}){
  const {data,index,save}=useERP()
  if(!data.customers.length)return <Need label="Add the customer for this project." type="customer"/>
  if(type==='project')return <Form submit="Create project" onSubmit={d=>save('projects',{...d,customer:+d.customer,budget:paisa(d.budget)})}>
    <Field label="Project name" name="name" data-focus/>
    <Select name="customer" label="Customer" rows={data.customers} empty="Choose customer" defaultValue={ctx.customer||''}/>
    <Price label="Cost budget" name="budget" max={10000000000} min={0} defaultValue={0}/>
    <Field label="Due date" type="date" name="due" defaultValue={shift(data.today,30)}/>
  </Form>
  return <Form submit="Add task" onSubmit={d=>save('tasks',{...d,assignee:+d.assignee||null,project:id})}>
    <Field label="Task title" name="title" data-focus/>
    <Select name="assignee" label="Assign to" rows={data.members.filter(m=>m.active)} empty="Unassigned" required={false}/>
    <Field label="Due date" type="date" name="due" defaultValue={index.projects.get(id).due}/>
  </Form>
}

export function Editor({type,id,ctx}) {
  const {data,index,save,authenticate}=useERP()
  if(['customer','supplier','warehouse','company'].includes(type)){
    const company=type==='company'
    return <Form submit={company?'Save profile':'Save '+type} onSubmit={d=>save(company?'company':type+'s',d)}>
      <Field label={type[0].toUpperCase()+type.slice(1)+' name'} name="name" data-focus defaultValue={company?data.company.name:''}/>
      {company&&<Field label="Business address" name="address" required={false} defaultValue={data.company.address}/>}
      {type!=='warehouse'&&<Field label="Email or phone (optional)" name="contact" required={false} defaultValue={company?data.company.contact:''}/>}
    </Form>
  }
  if(type==='confirm')return <Form submit={ctx.label} danger={ctx.danger} onSubmit={d=>save(ctx.path,d)}>
    <p className="hint">{ctx.copy}</p>
    {ctx.reason&&<Field data-focus label="Reason" name="reason"/>}
  </Form>
  if(type==='member'){
    const member=index.members.get(id)
    return <Form submit={id?'Save access':'Create member'} onSubmit={d=>save(id?'team/'+id+'/edit':'team',d)}>
      {!id?<><Field label="Display name" name="name" data-focus/><Field label="Username" name="username" maxLength={50} autoComplete="off"/></>:<p className="hint">{member.name} · {member.username}</p>}
      <label>Role<select name="role" defaultValue={member?.role||'Viewer'}><option>Viewer</option><option>Operations</option><option>Accountant</option></select></label>
      <Field label={member?.active?'Reset password (optional)':'Initial password'} name="password" type="password" autoComplete="new-password" minLength={12} maxLength={256} required={!member?.active}/>
      <p>Use at least 12 characters. All roles can view all records. Operations manages orders, projects and stock. Accountants post financial entries and returns.</p>
    </Form>
  }
  if(type==='password')return <Form submit="Change password" onSubmit={d=>authenticate('password',d)}>
    <Field name="current" label="Current password" type="password" autoComplete="current-password" maxLength={256}/>
    <Field name="password" label="New password" type="password" autoComplete="new-password" minLength={12} maxLength={256}/>
  </Form>
  if(type==='item')return <ItemForm/>
  if(['adjust','transfer','receive'].includes(type))return <StockForm {...{type,id,ctx}}/>
  if(['order','quote','purchase'].includes(type))return <DocumentForm {...{type,ctx}}/>
  if(type==='receipt')return <Receiving id={id}/>
  if(['cash','charge','pay'].includes(type))return <FinanceForm {...{type,id,ctx}}/>
  if(['project','task'].includes(type))return <ProjectForm {...{type,id,ctx}}/>
  return <p>Form unavailable.</p>
}
