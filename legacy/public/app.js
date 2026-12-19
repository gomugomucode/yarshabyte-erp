const $ = selector => document.querySelector(selector)
const page = $('#page')
const modal = $('dialog')
const icons = {
  billing:'M5 3h14v18l-4-2-3 2-3-2-4 2z M9 8h6M9 12h6',
  journal:'M3 4h18v16H3z M12 4v16M6 9h3M15 9h3M6 13h3M15 13h3',
  overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  orders:'M6 4h12a2 2 0 0 1 2 2v15H4V6a2 2 0 0 1 2-2z M9 2h6v5H9z M8 11h8M8 15h6',
  inventory:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5M12 12v10M8 5l9 5',
  customers:'M15 21v-2a6 5 0 0 0-12 0v2 M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M17 4q6 3 0 7M17 15q5 1 4 6',
  activity:'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v6l4 2',
  stock:'M3 6h17l-4-4M21 18H4l4 4M3 12h18',
  refresh:'M20 11a8 8 0 0 0-15-3l-2 3M3 5v6h6M4 14a8 8 0 0 0 15 2l2-3M21 19v-6h-6',
  trend:'M3 18l7-7 4 4 7-10M14 5h7v7', plus:'M5 12h14M12 5v14',
  warn:'M12 3l10 17H2zM12 9v5M12 17v.2', x:'M6 6l12 12M6 18L18 6'
}
const icon = name => `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`
const sections = {
  overview:['Overview','Sales and stock at a glance.','New order','order'],
  orders:['Sales orders','Open an order to reserve, ship or cancel it.','New order','order'],
  billing:['Billing','Open a shipped order to issue an invoice or record a payment.'],
  journal:['Journal','Each row debits and credits the same amount.'],
  inventory:['Inventory','Available units exclude stock reserved for confirmed orders.','New item','item'],
  customers:['Customers','Customer directory and order history.','New customer','customer'],
  stock:['Stock ledger','Every receipt and shipment, newest first.','Receive stock','receipt'],
  activity:['Activity','Changes saved in this workspace.']
}
const esc = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const money = value => 'NPR '+(value/100).toLocaleString('en-US',{minimumFractionDigits:value%100 ? 2 : 0, maximumFractionDigits:2})
const date = (d, time=false) => new Date(d).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',...(time?{hour:'2-digit',minute:'2-digit'}:{})})
const code = id => 'SO-'+String(id).padStart(4,'0')
const button = (action,label,style='link') => `<button type="button" class="${style}" data-action="${action}">${label}</button>`
const pill = status => `<span class="pill ${status}">${status}</span>`
const empty = text => `<div class="empty">${text}</div>`
const orderLink = id => button('view:'+id,code(id))
const item = id => state.items.find(i=>i.id===id)
const byOrder = id => state.orders.find(o=>o.id===id)
const invoice = id => state.invoices.find(i=>i.sale===id)
const invoiceCode = id => 'INV-'+String(id).padStart(4,'0')
const billingStatus = i => !i?'Unbilled':!i.due?'Paid':i.due===i.amount?'Unpaid':'Partial'
const low = () => state.items.filter(i=>i.available<=i.minimum).sort((a,b)=>a.available-b.available)
let state, section, timer, days=7, busy=false

$('nav').innerHTML = Object.entries(sections).map(([key,[title]]) =>
  (key==='overview'?'<small>Workspace</small>':key==='stock'?'<small>Records</small>':'')+
  `<a href="#${key}">${icon(key)}${title}</a>`).join('')
$('#refresh').innerHTML = icon('refresh')

function notice(text) {
  clearTimeout(timer)
  $('#notice').textContent=text
  timer=setTimeout(()=>$('#notice').textContent='',4000)
}

async function request(path,data) {
  const response=await fetch('/api/'+path,data ? {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
  } : {})
  const result=await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

async function refresh() {
  try {
    state=await request('workspace')
    draw()
  } catch {
    page.innerHTML=empty('Workspace unavailable. Check the local server and press Refresh.')
  }
}

function table(headings,rows,message='No matching records.') {
  if (!rows.length) return empty(message)
  return `<div class="scroll"><table><thead><tr>${headings.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row=>`<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
}
function orderTable(orders) {
  return table(['Order','Customer','Created','Status','Amount'],orders.map(o=>[
    orderLink(o.id),esc(o.buyer),date(o.created),pill(o.status),`<strong>${money(o.total)}</strong>`
  ]),state.orders.length?'No matching orders.':'Create an order to see it here.')
}

function chart() {
  const series=Array.from({length:days},(_,i)=>{
    const d=new Date()
    d.setDate(d.getDate()-days+1+i)
    return {day:d.toDateString(),label:d.toLocaleDateString('en-GB',{day:'numeric',month:'short'}),value:0}
  })
  for (const event of state.events) {
    if(event.action!=='Shipped') continue
    const point=series.find(p=>p.day===new Date(event.occurred).toDateString())
    if(point) point.value+=byOrder(event.ref).total
  }
  const ceiling=Math.ceil(Math.max(1,...series.map(p=>p.value))/400000)*400000
  const x=i=>62+i*510/(days-1)
  const y=n=>191-165*n/ceiling
  const points=series.map((p,i)=>`${x(i)},${y(p.value)}`).join(' ')
  return `<section><div class="bar between"><div><h2>Shipped sales</h2><small>Daily order value in NPR</small></div>
    <select id="period" aria-label="Chart period"><option value="7">Last 7 days</option><option value="14" ${days===14?'selected':''}>Last 14 days</option></select></div>
    <figure><svg class="chart" role="img" aria-label="${series.map(p=>p.label+' '+money(p.value)).join(', ')}" viewBox="0 0 610 232">
    <defs><linearGradient id="wash" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#27b79b" stop-opacity=".27"/><stop offset="1" stop-color="#27b79b" stop-opacity=".02"/></linearGradient></defs>
    ${[0,1,2,3,4].map(i=>`<path d="M62 ${y(i*ceiling/4)}h510" stroke="#dce4eb" stroke-dasharray="4 4"/>
      <text x="50" y="${y(i*ceiling/4)+5}" text-anchor="end">${i?Intl.NumberFormat('en',{notation:'compact'}).format(i*ceiling/400):0}</text>`).join('')}
    <polygon fill="url(#wash)" points="62,191 ${points} 572,191"/>
    <polyline points="${points}" fill="none" stroke="#0a927e" stroke-width="3" stroke-linejoin="round"/>
    ${series.map((p,i)=>`<circle cx="${x(i)}" cy="${y(p.value)}" r="4.6" stroke="#0a927e" stroke-width="2.5" fill="white"><title>${p.label} · ${money(p.value)}</title></circle>
    ${days===7 || i%2===1?`<text text-anchor="middle" x="${x(i)}" y="219">${p.label}</text>`:''}`).join('')}</svg></figure></section>`
}

function overview() {
  const shipped=state.orders.filter(o=>o.status==='Shipped')
  const alerts=low()
  const metrics=[
    ['trend','Sales shipped',money(shipped.reduce((s,o)=>s+o.total,0)),`${shipped.length} orders · all time`,'orders/Shipped'],
    ['orders','Ready to ship',state.orders.filter(o=>o.status==='Confirmed').length,'Confirmed orders','orders/Confirmed'],
    ['inventory','Units on hand',state.items.reduce((s,i)=>s+i.onHand,0),`Across ${state.items.length} SKUs`,'inventory'],
    ['warn','Low stock',alerts.length,'At or below reorder level','inventory/low']
  ]
  return `<div class="stats">${metrics.map(([ic,label,val,sub,url])=>`<a class="stat" href="#${url}"><div><span class="tile">${icon(ic)}</span>${label}</div><b>${val}</b><small>${sub}</small></a>`).join('')}</div>
    <div class="split">${chart()}<section><div class="bar between"><h2>Reorder list</h2><a href="#inventory/low">View all →</a></div>
    ${alerts.slice(0,4).map(i=>`<div class="stock"><span class="tile">${icon('inventory')}</span><div>${esc(i.name)}<small>${i.sku} · Min ${i.minimum}</small></div>${button('receipt:'+i.id,i.available+' left','warn')}</div>`).join('')||empty(state.items.length?'All items are above their reorder level.':'Add your first item in Inventory.')}</section></div>
    <section><div class="bar between"><h2>Recent orders</h2><a href="#orders">View all →</a></div>${orderTable(state.orders.slice(0,5))}</section>`
}

function results() {
  const q=$('#search').value.toLowerCase().trim()
  const filter=$('#filter')?.value
  const matches=(...values)=>values.join(' ').toLowerCase().includes(q)
  const data={
    billing:()=>table(['Order','Customer','Invoice','Status','Total','Balance'],
      state.orders.filter(o=>o.status==='Shipped').flatMap(o=>{
        const i=invoice(o.id)
        const label=i?invoiceCode(o.id):'—'
        const status=billingStatus(i)
        return (!filter || filter===status)&&matches(code(o.id),o.buyer,label,status)?
          [[orderLink(o.id),esc(o.buyer),label,pill(status),money(o.total),i?money(i.due):'—']]:[]
      }),'No matching shipments.'),
    journal:()=>table(['Time','Order','Voucher','Debit','Credit','Amount'],state.journal.flatMap(j=>{
      const label=j.source==='Invoice'?invoiceCode(j.sale):'Payment '+j.voucher
      return matches(code(j.sale),label,j.debit,j.credit)?
        [[date(j.occurred,true),orderLink(j.sale),label,j.debit,j.credit,money(j.amount)]]:[]
    })),
    orders:()=>orderTable(state.orders.filter(o=>(!filter || o.status===filter)&&matches(code(o.id),o.buyer))),
    inventory:()=>table(['SKU','Item','Price','On hand','Reserved','Available','Action'],
      (filter?low():state.items).filter(i=>matches(i.sku,i.name)).map(i=>[i.sku,esc(i.name),money(i.price),i.onHand,i.reserved,
        i.available<=i.minimum?`<span class="warn">${i.available} · Low</span>`:i.available,button('receipt:'+i.id,'Receive')])),
    customers:()=>table(['Name','Contact','Orders','Shipped value'],state.customers.filter(c=>matches(c.name,c.contact)).map(c=>{
      const orders=state.orders.filter(o=>o.customer===c.id)
      return [button('history:'+c.id,esc(c.name)),esc(c.contact)||'—',orders.length,money(orders.reduce((n,o)=>o.status==='Shipped'?n+o.total:n,0))]
    })),
    stock:()=>table(['Time','SKU','Item','Source','Units'],state.movements.flatMap(m=>{
      const i=item(m.item)
      return matches(i.sku,i.name,m.sale?code(m.sale):'Receipt')?[[date(m.occurred,true),i.sku,esc(i.name),m.sale?orderLink(m.sale):'Receipt',m.delta>0?'+'+m.delta:m.delta]]:[]
    })),
    activity:()=>table(['Time','Action','Record'],state.events.flatMap(e=>{
      const label=e.subject==='order'?code(e.ref):e.subject==='item'?item(e.ref).sku:state.customers.find(c=>c.id===e.ref).name
      return matches(label,e.action)?[[date(e.occurred,true),esc(e.action),e.subject==='order'?orderLink(e.ref):esc(label)]]:[]
    }))
  }
  $('#results').innerHTML=data[section]()
}

function draw() {
  const [route,filter]=location.hash.slice(1).split('/')
  section=Object.hasOwn(sections,route)?route:'overview'
  const [title,caption,label,action]=sections[section]
  $('#current').textContent=title
  $('#today').textContent=date(new Date())
  $('#mode').textContent=state.demo?'Demo workspace':'Local workspace'
  document.title=title+' · YarshaByte ERP'
  for(const link of document.querySelectorAll('nav a')) {
    if(link.hash==='#'+section) link.setAttribute('aria-current','page')
    else link.removeAttribute('aria-current')
  }
  const options=section==='billing'?['Unbilled','Unpaid','Partial','Paid']:section==='orders'?['Draft','Confirmed','Shipped','Cancelled']:section==='inventory'?['low']:[]
  const summary=section==='billing'?'<div class="total">Total outstanding · <strong>'+money(state.invoices.reduce((n,i)=>n+i.due,0))+'</strong></div>':''
  page.innerHTML=`<div class="between heading"><div><h1>${title}</h1><p>${caption}</p></div>${action?button(action,icon('plus')+label,'primary'):''}</div>`+
    (section==='overview'?overview():`<section><div class="filters"><input type="search" id="search" placeholder="Search ${title.toLowerCase()}…" aria-label="Search records">
    ${summary}${options.length?`<select id="filter" aria-label="Filter records"><option value="">All ${section==='inventory'?'items':'statuses'}</option>
    ${options.map(v=>`<option value="${v}" ${v===filter?'selected':''}>${v==='low'?'Low stock':v}</option>`).join('')}</select>`:''}</div><div id="results"></div></section>`)
  if(section==='overview') $('#period').onchange=e=>{days=Number(e.target.value);draw()}
  else {
    $('#search').oninput=results
    if($('#filter')) $('#filter').onchange=e=>{location.hash=section+(e.target.value?'/'+e.target.value:'');results()}
    results()
  }
}

function show(title,content) {
  modal.innerHTML=`<div class="between"><h2 id="title">${esc(title)}</h2><button class="close" aria-label="Close" data-action="close">${icon('x')}</button></div>${content}<div role="alert"></div>`
  if(!modal.open) modal.showModal()
}

function edit(title,fields,label,command,payload) {
  show(title,`<form>${fields}<footer>${button('close','Cancel','')}<button class="primary">${label}</button></footer></form>`)
  modal.querySelector('form').onsubmit=e=>{
    e.preventDefault()
    save(command,payload(Object.fromEntries(new FormData(e.target))))
  }
}

async function save(command,data) {
  if(busy) return
  busy=true
  modal.querySelectorAll('button').forEach(b=>b.disabled=true)
  try {
    const result=await request(command,data)
    modal.close()
    await refresh()
    if(['orders','invoices','payments'].includes(command) && byOrder(result.id)) details(result.id)
    else notice('Saved to workspace.')
  } catch(error) {
    modal.querySelector('[role=alert]').textContent=error.message
  } finally {
    busy=false
    modal.querySelectorAll('button').forEach(b=>b.disabled=false)
  }
}

const field=(name,label,attrs='required maxlength="100"')=>`<label>${label}<input name="${name}" ${attrs}></label>`
const numberField=(name,label,min,value)=>field(name,label,`type="number" required min="${min}" max="1000000" value="${value}"`)
const choices=id=>state.items.map(i=>`<option value="${i.id}" ${i.id===id?'selected':''}>${esc(i.name)} · ${i.sku} · ${i.available} available</option>`).join('')
const needItem=()=>show('Add an item first',button('item','New item','primary'))

function newOrder() {
  if(!state.customers.length) return show('Add a customer first',button('customer','New customer','primary'))
  if(!state.items.length) return needItem()
  edit('New sales order',`<label>Customer<select required name="customer"><option value="">Select customer</option>
    ${state.customers.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
    <strong>Items and quantities</strong><div id="lines"></div>${button('add',icon('plus')+'Add item')}
    <div class="between total">Draft total <strong id="amount"></strong></div><p>Stock is reserved when you confirm the order.</p>`,
    'Save draft','orders',data=>({customer:+data.customer,lines:readLines()}))
  $('#lines').oninput=updateAmount
  addLine()
}

function readLines() {
  return [...document.querySelectorAll('.line')].map(row=>({
    item:Number(row.querySelector('select').value),qty:Number(row.querySelector('input').value)
  }))
}
function updateAmount() {
  $('#amount').textContent=money(readLines().reduce((n,l)=>n+(item(l.item)?.price||0)*l.qty,0))
}
function addLine() {
  const used=readLines().map(l=>l.item)
  const next=state.items.find(i=>!used.includes(i.id))
  if(!next || used.length===50) {
    modal.querySelector('[role=alert]').textContent='No more items can be added.'
    return
  }
  $('#lines').insertAdjacentHTML('beforeend',`<div class="line">
    <select required aria-label="Item">${choices(next.id)}</select>
    <input type="number" aria-label="Quantity" min="1" max="10000" required value="1">
    <button type="button" aria-label="Remove row" data-action="remove">${icon('x')}</button></div>`)
  updateAmount()
}

function billingDetails(id) {
  const i=invoice(id)
  if(!i) return '<footer>'+button('issue:'+id,'Issue invoice','primary')+'</footer>'
  const payments=state.payments.filter(p=>p.sale===id)
  return `<div class="between"><strong>${invoiceCode(id)} · ${date(i.issued)}</strong>${pill(billingStatus(i))}</div>
    ${payments.length?table(['Payment','Reference','Received','Amount'],payments.map(p=>[p.id,esc(p.reference),date(p.received),money(p.amount)])):''}
    <div class="between total">Balance due<strong>${money(i.due)}</strong></div>
    <footer>${button('print','Print invoice','')}${i.due?button('pay:'+id,'Record payment','primary'):''}</footer>`
}

function details(id) {
  const o=byOrder(id)
  const open=['Draft','Confirmed'].includes(o.status)
  const draft=o.status==='Draft'
  show(code(id),`<div class="between"><strong>${esc(o.buyer)}</strong>${pill(o.status)}</div>
    ${table(['Item','Qty','Rate','Amount'],o.lines.map(l=>[esc(item(l.item).name),l.qty,money(l.price),money(l.qty*l.price)]))}
    <div class="between total">Total<strong>${money(o.total)}</strong></div>
    ${o.status==='Shipped'?billingDetails(id):''}
    ${open?`<p>${draft?'Confirmation reserves all items.':'Shipping deducts all units from stock and cannot be undone.'}</p>
    <footer>${button('cancel:'+id,'Cancel order','danger')}${draft?button('confirm:'+id,'Confirm order','primary'):button('ship:'+id,'Ship order','primary')}</footer>`:''}`)
}

document.addEventListener('click',e=>{
  const control=e.target.closest('[data-action]')
  if(!control || busy) return
  const [action,ref]=control.dataset.action.split(':')
  const id=Number(ref)
  switch(action) {
    case 'print': {
      const copy=document.createElement('article')
      copy.id='printout'
      copy.innerHTML='<h1>YarshaByte · Sales invoice</h1>'+modal.innerHTML
      copy.querySelector('#title').removeAttribute('id')
      document.body.append(copy)
      try { window.print() } finally { copy.remove() }
      return
    }
    case 'issue':
      if(confirm('Issue a final invoice for '+code(id)+'?')) return save('invoices',{sale:id})
      return
    case 'pay': {
      const due=(invoice(id).due/100).toFixed(2)
      return edit('Payment · '+invoiceCode(id),field('reference','Unique receipt reference')+
        field('amount','Amount received (NPR)',`type="number" required min="0.01" step="0.01" max="${due}" value="${due}"`)+
        '<p>Posted payments are final. Check the reference and amount.</p>',
        'Post payment','payments',d=>({sale:id,reference:d.reference,amount:Math.round(+d.amount*100)}))
    }
    case 'close': return modal.close()
    case 'view': return details(id)
    case 'order': return newOrder()
    case 'add': return addLine()
    case 'remove':
      control.closest('.line').remove()
      modal.querySelector('[role=alert]').textContent=''
      return updateAmount()
    case 'customer':
      return edit('New customer',field('name','Customer name')+field('contact','Email or phone (optional)','maxlength="100"'),
        'Save customer','customers',data=>data)
    case 'history':
      return show(state.customers.find(c=>c.id===id).name,orderTable(state.orders.filter(o=>o.customer===id)))
    case 'item':
      return edit('New item',field('name','Item name')+field('sku','SKU','required maxlength="24"')+
        field('price','Unit price (NPR)','type="number" min="0.01" max="1000000" step="0.01" required')+
        `<div class="pair">${numberField('opening','Opening stock',0,0)}${numberField('minimum','Reorder level',0,5)}</div>`,
        'Save item','items',d=>({...d,price:Math.round(Number(d.price)*100),opening:+d.opening,minimum:+d.minimum}))
    case 'receipt':
      if(!state.items.length) return needItem()
      return edit('Receive stock',`<label>Item<select name="item">${choices(id)}</select></label>`+numberField('qty','Units received',1,1),
        'Receive stock','receipts',d=>({item:+d.item,qty:+d.qty}))
    case 'cancel':
      if(!confirm('Cancel '+code(id)+' and release any reserved stock?')) return
      return save('orders/'+id+'/cancel',{})
    case 'ship':
    case 'confirm': return save('orders/'+id+'/'+action,{})
  }
})
modal.oncancel=e=>{if(busy)e.preventDefault()}
window.onhashchange=()=>{modal.close();if(state)draw()}
$('#refresh').onclick=refresh
refresh()
