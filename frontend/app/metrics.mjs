// Dates use Kathmandu calendar days. ISO day arithmetic is timezone neutral.
const parts = new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Kathmandu'})
export const isoDay=value=>value.length===10?value:parts.format(new Date(value))
export function shift(day,n) {
  const value=new Date(day+'T00:00:00Z')
  value.setUTCDate(value.getUTCDate()+n)
  return value.toISOString().slice(0,10)
}
export const age=(day,today)=>Math.round((Date.parse(today)-Date.parse(day))/86400000)
export const sum=(rows,get)=>rows.reduce((s,r)=>s+(typeof get==='function'?get(r):r[get]),0)
export const balanceState=(i,today)=>!i?'Unbilled':i.credited?'Credited':!i.due?'Paid':i.dueDate<today?'Overdue':i.due===i.amount?'Unpaid':'Partial'
export const orderState=(order,items)=>order.status==='Shipped'&&order.lines.every(l=>items.get(l.item).service)?'Delivered':order.status
export const low=items=>items.filter(i=>!i.service&&i.available<=i.minimum).sort((a,b)=>a.available-b.available)
export const signed=(row,account)=>(row.debit===account?row.amount:0)-(row.credit===account?row.amount:0)
export function periodRows(journal,from,to) {
  return journal.filter(row=>{
    const d=isoDay(row.occurred)
    return (!from||d>=from)&&(!to||d<=to)
  })
}
export function trial(accounts,rows) {
  const lines=Object.entries(accounts).map(([account,type])=>({account,type,debit:0,credit:0,net:0}))
  const index=new Map(lines.map(l=>[l.account,l]))
  for (const r of rows) {
    index.get(r.debit).debit+=r.amount
    index.get(r.credit).credit+=r.amount
  }
  for(const line of lines) line.net=line.debit-line.credit
  const total=type=>sum(lines.filter(l=>l.type===type),'net')
  return {lines,assets:total('Asset'),liabilities:-total('Liability'),equity:-total('Equity'),
          revenue:-total('Income'),expenses:total('Expense'),profit:-total('Income')-total('Expense')}
}
export function trends(data,days) {
  const daily=Array.from({length:days*2},(_,i)=>({
    day:shift(data.today,i-days*2+1),sales:0,expenses:0,receipts:0,orders:0
  }))
  const keyed=new Map(daily.map(d=>[d.day,d]))
  for(const r of data.journal) {
    const day=keyed.get(isoDay(r.occurred))
    if (!day) continue
    day.sales-=signed(r,'Sales')
    if(data.accounts[r.debit]==='Expense') day.expenses+=r.amount
    if(data.accounts[r.credit]==='Expense') day.expenses-=r.amount
    if(r.credit==='Receivables'||r.debit==='Receivables') day.receipts+=signed(r,'Cash')
  }
  for(const o of data.orders) {
    const day=keyed.get(isoDay(o.created))
    if(day&&o.status!=='Cancelled') day.orders++
  }
  return {current:daily.slice(days),previous:daily.slice(0,days)}
}
export function alerts(data){
  const overdue=rows=>rows.filter(i=>i.due>0&&i.dueDate<data.today)
  return [
    {label:'Overdue invoices',count:overdue(data.invoices).length,url:'billing/Overdue',tone:'red'},
    {label:'Overdue supplier bills',count:overdue(data.bills).length,url:'bills/Overdue',tone:'amber'},
    {label:'Ready to fulfill',count:data.orders.filter(o=>o.status==='Confirmed').length,url:'orders/Confirmed',tone:'purple'},
    {label:'Low stock items',count:low(data.items).length,url:'inventory/Low',tone:'amber'},
    {label:'Open purchase orders',count:data.purchases.filter(p=>['Ordered','Partial'].includes(p.status)).length,url:'purchases/Open',tone:'blue'},
    {label:'Overdue tasks',count:sum(data.projects,p=>p.tasks.filter(t=>t.due<data.today&&t.status!=='Done').length),url:'projects/Overdue',tone:'red'}
  ]
}
export function csv(rows) {
  function quote(value) {
    let text=String(value??'')
    if(typeof value==='string' && /^[\s\u0000-\u001f]*[=+@-]/u.test(text)) text="'"+text
    return '"'+text.replaceAll('"','""')+'"'
  }
  return '\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')
}

export function indexData(data) {
  const index={}
  for(const key of ['items','orders','purchases','quotes','customers','suppliers','warehouses','members','projects','movements','payments','journal','cash']){
    index[key]=new Map(data[key].map(r=>[r.id,r]))
  }
  index.invoices=new Map(data.invoices.map(i=>[i.sale,i]))
  index.bills=new Map(data.bills.map(i=>[i.purchase,i]))
  index.receipts=new Map(data.purchases.flatMap(p=>p.receipts.map(r=>[r.id,r])))
  return index
}
