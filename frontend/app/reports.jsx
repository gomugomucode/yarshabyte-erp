import {useState} from 'react'
import {Download,Printer,CheckCircle2,AlertTriangle} from 'lucide-react'
import {useERP,Table,Summary,LinkDoc,exportRows,money,date,code,iconProps} from './ui'
import {age,periodRows,trial,shift,sum} from './metrics.mjs'

const reports={income:'Income statement',balance:'Balance sheet',trial:'Trial balance',aging:'Outstanding balances',stock:'Stock valuation'}
const moneyExport=n=>Number((n/100).toFixed(2))

function financialReport(data,kind,from,to) {
  const rows=periodRows(data.journal,kind==='balance'?'':from,to)
  const result=trial(data.accounts,rows)
  const lines=result.lines.filter(l=>l.debit||l.credit)
  const {assets,liabilities,equity,profit,revenue,expenses}=result
  if(kind==='trial') {
    const debit=sum(lines,'debit'),credit=sum(lines,'credit')
    return {head:['Account','Class','Debits','Credits','Net debit'],moneyStart:2,
      summary:[['Debits',money(debit)],['Credits',money(credit)],['Difference',money(debit-credit)]],
      rows:lines.map(l=>[l.account,l.type,l.debit,l.credit,l.net]),footer:['Totals','',debit,credit,debit-credit],
      description:'Account activity in this period. Negative net debit indicates a credit balance.'}
  }
  if(kind==='balance'){
    const report=['Asset','Liability','Equity'].flatMap(type=>lines.filter(l=>l.type===type).map(l=>[type,l.account,type==='Asset'?l.net:-l.net]))
    if(profit)report.push(['Equity','Cumulative earnings',profit])
    return {head:['Class','Account','Balance'],rows:report,moneyStart:2,
      summary:[['Assets',money(assets)],['Liabilities',money(liabilities)],['Equity incl. earnings',money(equity+profit)]],
      footer:['Balance check','Assets less liabilities and equity',assets-liabilities-equity-profit],
      description:'Cumulative balances through the selected date. Expenses reduce earnings.'}
  }
  return {head:['Class','Account','Amount'],moneyStart:2,
    summary:[['Revenue',money(revenue)],['Expenses',money(expenses)],['Net income',money(profit)]],
    rows:['Income','Expense'].flatMap(type=>lines.filter(l=>l.type===type).map(l=>[type,l.account,type==='Income'?-l.net:l.net])),
    footer:['Net income','Revenue less expenses',profit],description:'Invoiced sales less credit notes, cost of sales, stock adjustments and expenses for this period.'}
}

function agingReport(data,index){
  const rows=[]
  for(const i of [...data.invoices,...data.bills].filter(i=>i.due).sort((a,b)=>a.dueDate.localeCompare(b.dueDate))){
    const name=i.sale?index.orders.get(i.sale).buyer:index.purchases.get(i.purchase).vendor
    const days=age(i.dueDate,data.today)
    const bucket=days<=0?'Current':days<=30?'1–30 days':days<=60?'31–60 days':days<=90?'61–90 days':'90+ days'
    rows.push([code(i.sale||i.purchase,i.sale?'invoice':'bill'),name,i.dueDate,bucket,i.sale?i.due:0,i.purchase?i.due:0])
  }
  return {head:['Document','Party','Due','Aging','Receivable','Payable'],rows,moneyStart:4,
    summary:[['Receivable',money(sum(data.invoices,'due'))],['Payable',money(sum(data.bills,'due'))],['Overdue documents',rows.filter(r=>r[2]<data.today).length]],
    render:row=>[<LinkDoc type={row[0].startsWith('INV')?'order':'purchase'} id={+row[0].split('-')[1]}>{row[0]}</LinkDoc>,row[1],date(row[2]),row[3]],
    description:'Open balances as of '+date(data.today)+'. Aging starts on the day after the due date.'}
}

function stockReport(data,index) {
  const rows=data.items.flatMap(i=>i.locations.filter(l=>l.onHand>0).map(l=>[
    i.sku,i.name,index.warehouses.get(l.warehouse).name,l.onHand,l.reserved,l.available,Math.round(l.value/l.onHand),l.value
  ]))
  const value=sum(data.items,'value')
  return {head:['SKU','Item','Warehouse','On hand','Reserved','Available','Avg. cost','Total value'],rows,moneyStart:6,
    summary:[['Units',sum(data.items,'onHand')],['Reserved',sum(data.items,'reserved')],['Total value',money(value)]],
    description:'Current stock by warehouse. Average cost is rounded for display. Totals use the recorded movement values.'}
}

export default function Reports(){
  const {data,index,filter,days}=useERP()
  const kind=Object.hasOwn(reports,filter)?filter:'income'
  const [from,setFrom]=useState(shift(data.today,1-days))
  const [to,setTo]=useState(data.today)
  const current=['stock','aging'].includes(kind)
  const valid=current||to&&((from&&from<=to)||kind==='balance')
  const report=kind==='aging'?agingReport(data,index):kind==='stock'?stockReport(data,index):financialReport(data,kind,from,to)
  const {rows,head,summary,description,footer,moneyStart,render}=report
  const format=(row,download=false)=>[...(render&&!download?render(row):row.slice(0,moneyStart)),...row.slice(moneyStart).map(download?moneyExport:money)]
  const label=reports[kind]
  const range=current?date(data.today):kind==='balance'?'As of '+date(to):date(from)+' – '+date(to)
  const download=()=>exportRows(label,[[data.company.name,label,range,'NPR'],head,...rows.map(row=>format(row,true)),...(footer?[format(footer,true)]:[])])
  const ok=Object.values(data.differences).every(n=>n===0)
  return <div className="report">
    <div className="report-tools">
      <label>Report<select aria-label="Report" value={kind} onChange={e=>location.hash='reports/'+e.target.value}>{Object.entries(reports).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
      {!current&&<>
        {kind!=='balance'&&<label>From<input type="date" max={to} value={from} onChange={e=>setFrom(e.target.value)}/></label>}
        <label>Through<input type="date" max={data.today} value={to} onChange={e=>setTo(e.target.value)}/></label>
      </>}
      <button disabled={!valid} onClick={download}><Download {...iconProps}/>Export</button>
      <button disabled={!valid} onClick={()=>window.print()}><Printer {...iconProps}/>Print</button>
    </div>
    {!valid?<div role="alert" className="error">Choose a valid date range.</div>:<>
      <div className="print-header"><h1>{data.company.name}</h1><h2>{label} · {range}</h2></div>
      <Summary entries={summary}/>
      <section className="panel">
        <div className="panel-head"><div><h2>{label}</h2><p>{description}</p></div></div>
        <Table head={head} rows={rows.map(row=>format(row))} footer={footer&&format(footer)} empty="No transactions for this report"/>
      </section>
      <a className={'reconcile '+(ok?'positive':'negative')} href="#settings">
        {ok?<><CheckCircle2 {...iconProps}/>Current ledger matches stock, customer and supplier balances</>:<><AlertTriangle {...iconProps}/>Check current ledger differences in Settings</>}
      </a>
    </>}
  </div>
}
