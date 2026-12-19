import {useState} from 'react'
import {ArrowDownLeft,ArrowDownRight,ArrowUpRight,ArrowRight,ChevronRight,Wallet,ChartColumn,ShoppingCart,CircleDollarSign,ReceiptText,Package,ShoppingBag,ClipboardList,Truck,FileCheck2,CheckCircle2,Plus} from 'lucide-react'
import {useERP,Avatar,Pill,LinkDoc,Table,num,money,shortDate,shortMoney,iconProps,Empty} from './ui'
import {alerts,trends,sum,orderState} from './metrics.mjs'

function line(points) {
  return points.map(([x,y],i)=>{
    if(!i)return 'M'+x+','+y
    const [prevX,prevY]=points[i-1]
    const dx=(x-prevX)*.42
    return 'C'+(prevX+dx)+','+prevY+' '+(x-dx)+','+y+' '+x+','+y
  }).join(' ')
}

function Spark({values,tone}) {
  const min=Math.min(...values),max=Math.max(...values)
  const d=line(values.map((v,i)=>[i*80/(values.length-1),26-(v-min)*22/(max-min||1)]))
  return <svg className="spark" viewBox="0 0 80 32" aria-hidden="true">
    <defs><linearGradient id={tone} x1="0" y1="0" x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".22"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
    <path d={d+' L80,32 L0,32 Z'} fill={'url(#'+tone+')'}/><path fill="none" d={d} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
  </svg>
}

function Metric({label,Icon,tone,url,series,get,isCount,reverse}) {
  const value=sum(series.current,get)
  const prior=sum(series.previous,get)
  const change=prior?(value-prior)/Math.abs(prior)*100:null
  const positive=reverse?change<0:change>0
  const Arrow=change>=0?ArrowUpRight:ArrowDownRight
  const values=series.current.map(row=>typeof get==='function'?get(row):row[get])
  return <a className={'panel stat '+tone} href={'#'+url} title={label+' · '+(isCount?num(value):money(value))}>
    <div className="stat-label"><span className="tile"><Icon size={17}/></span>{label}</div>
    <strong>{isCount?num(value):shortMoney(value)}</strong>
    <div className="stat-footer">
      {change==null?<small>No prior data</small>:<>
      <span className={'delta '+(change===0?'flat':positive?'gain':'loss')}><Arrow size={13}/>{Math.abs(change).toFixed(1)}%</span>
      <small>vs prior</small></>}
      <Spark values={values.slice(-12)} tone={tone}/>
    </div>
  </a>
}

function TrendChart({series}) {
  const [active,setActive]=useState(null)
  const [mode,setMode]=useState('Daily')
  const [visible,setVisible]=useState(['sales','expenses'])
  const {days}=useERP()
  let sales=0,expenses=0
  const rows=series.map(r=>{
    sales+=r.sales;expenses+=r.expenses
    return mode==='Daily'?r:{...r,sales,expenses}
  })
  const seriesInfo={sales:['Revenue','#694ce5'],expenses:['Expenses','#14a897']}
  const values=rows.flatMap(r=>visible.map(k=>r[k]))
  const min=Math.min(0,...values),max=Math.max(0,...values)
  const raw=(max-min)/4||10000
  const magnitude=10**Math.floor(Math.log10(raw))
  const step=[1,1.25,1.5,2,2.5,3,4,5,6,8,10].find(v=>v*magnitude>=raw)*magnitude
  const ceiling=Math.max(0,Math.ceil(max/step)*step)
  const floor=Math.min(0,Math.floor(min/step)*step)
  const x=i=>58+i*572/(days-1)
  const y=n=>204-180*(n-floor)/(ceiling-floor||1)
  const idx=active===null?null:Math.min(active,days-1)
  const point=idx!==null?rows[idx]:null
  const axis=Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1})
  const toggle=k=>setVisible(old=>!old.includes(k)?[...old,k]:old.length>1?old.filter(v=>v!==k):old)
  return <section className="panel trend">
    <div className="panel-head"><div><h2>Revenue and expenses</h2><small>Posted amounts in NPR</small></div>
      <select className="small-select" aria-label="Chart mode" value={mode} onChange={e=>setMode(e.target.value)}>
        <option>Daily</option><option>Cumulative</option></select>
    </div>
    <div className="legend">{Object.entries(seriesInfo).map(([k,[name,color]])=>
      <button key={k} aria-pressed={visible.includes(k)} onClick={()=>toggle(k)}><i style={{background:color}}/>{name}</button>)}</div>
    {max===min?<Empty title="No postings for this period"><p>Issue an invoice or record an expense to start the chart.</p></Empty>:
      <figure onMouseLeave={()=>setActive(null)} onBlur={()=>setActive(null)}>
        <svg viewBox="0 0 665 244" className="chart" tabIndex="0" role="img" aria-label="Revenue and expenses. Use left and right arrows to inspect a day."
          onFocus={()=>setActive(days-1)}
          onKeyDown={e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();setActive(Math.min(days-1,Math.max(0,(idx??days-1)+(e.key==='ArrowLeft'?-1:1))))}}}
          onPointerMove={e=>{const box=e.currentTarget.getBoundingClientRect();setActive(Math.min(days-1,Math.max(0,Math.round(((e.clientX-box.left)/box.width*665-58)/572*(days-1)))))}}>
          <defs><linearGradient id="revenue-area" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#7456e8" stopOpacity=".19"/><stop offset="1" stopColor="#7456e8" stopOpacity=".01"/></linearGradient></defs>
          {Array.from({length:Math.round((ceiling-floor)/step)+1},(_,i)=>floor+i*step).map(n=><g key={n}>
            <path d={'M58 '+y(n)+'h572'} stroke="#e4e6ed" strokeDasharray={n?'4 4':undefined}/>
            <text x={46} y={y(n)+4} textAnchor="end">{axis.format(n/100)}</text>
          </g>)}
          {rows.map((r,i)=>[0,1,2,3,4,5,6].map(n=>Math.round(n*(days-1)/6)).includes(i)&&<text key={i} textAnchor="middle" x={x(i)} y={231}>{shortDate(r.day)}</text>)}
          {visible.map(k=>{
            const path=line(rows.map((r,i)=>[x(i),y(r[k])]))
            return <g key={k}>{k==='sales'&&<path d={path+' L630,'+y(0)+' L58,'+y(0)+'Z'} fill="url(#revenue-area)"/>}
              <path d={path} fill="none" stroke={seriesInfo[k][1]} strokeWidth="2.8" strokeLinecap="round"/>
            </g>
          })}
          {point&&<g><path d={'M'+x(idx)+' 16V204'} stroke="#9ca1ad" strokeDasharray="4 3"/>
            {visible.map(k=><circle key={k} cx={x(idx)} cy={y(point[k])} r="5" strokeWidth="2" fill={seriesInfo[k][1]} stroke="white"/>)}</g>}
        </svg>
        {point&&<figcaption role="status" style={{left:Math.min(73,x(idx)/665*100)+'%'}}><b>{shortDate(point.day)}</b>
          {visible.map(k=><span key={k}>{seriesInfo[k][0]} · {money(point[k])}</span>)}</figcaption>}
      </figure>}
  </section>
}

export function Attention({full=false}){
  const {data,close}=useERP()
  const icons=[ReceiptText,FileCheck2,Truck,Package,ShoppingBag,ClipboardList]
  const issues=alerts(data)
  const open=issues.filter(i=>i.count)
  return <section className={full?'attention':'panel attention'}>
    {!full&&<div className="panel-head"><h2>Needs attention</h2><span className="number">{sum(issues,'count')}</span></div>}
    {!open.length?<Empty title="All caught up"><p>No overdue or pending work.</p></Empty>:issues.map((issue,i)=>{
      if(!issue.count)return null
      const Icon=icons[i]
      return <a key={issue.url} href={'#'+issue.url} onClick={close} className={'attention-item '+issue.tone}>
        <span className="tile"><Icon {...iconProps}/></span>{issue.label}<strong>{issue.count}</strong><ChevronRight size={15}/>
      </a>
    })}
  </section>
}

function Balances(){
  const {data}=useERP()
  const rows=[['Receivables',data.invoices,'billing',ArrowDownLeft],['Payables',data.bills,'bills',ArrowUpRight]]
  return <section className="panel balances"><div className="panel-head"><h2>Outstanding</h2><small>All time</small></div>
    {rows.map(([label,docs,url,Icon])=>{
      const total=sum(docs,'due')
      const late=sum(docs.filter(d=>d.dueDate<data.today),'due')
      return <a key={url} href={'#'+url+'/Outstanding'}>
        <span><Icon size={17}/>{label}</span><strong>{money(total)}</strong>
        <div className="balance-track"><div style={{width:(total?late/total*100:0)+'%'}}/></div>
        <small>{money(late)} overdue</small>
      </a>
    })}</section>
}

export default function Dashboard(){
  const {data,index,open,days,can}=useERP()
  const series=trends(data,days)
  const checklist=[['customer','Add a customer',data.customers.length],['item','Create an item or service',data.items.length],['order','Make your first sale',data.orders.length]]
  return <>
    {!data.orders.length&&can('operations')&&<section className="panel onboarding">
      <h2>Set up your first sale</h2><div>{checklist.map(([key,label,done])=><button key={key} disabled={!!done} onClick={()=>open(key)}>{done?<CheckCircle2 size={17}/>:<Plus size={17}/>}{label}</button>)}</div></section>}
    <div className="stats">
      <Metric label="Revenue" Icon={CircleDollarSign} tone="purple" url="reports/income" series={series} get="sales"/>
      <Metric label="Expenses" Icon={Wallet} tone="amber" url="reports/income" series={series} get="expenses" reverse/>
      <Metric label="Net income" Icon={ChartColumn} tone="green" url="reports/income" series={series} get={r=>r.sales-r.expenses}/>
      <Metric label="Sales orders" Icon={ShoppingCart} tone="blue" url="orders/Period" series={series} get="orders" isCount/>
    </div>
    <div className="split"><TrendChart series={series.current}/><Attention/></div>
    <div className="split lower"><section className="panel recent">
      <div className="panel-head"><h2>Recent orders</h2><a href="#orders">View all <ArrowRight size={15}/></a></div>
      <Table head={['Order','Customer','Date','Status','Amount']} empty="Create an order to see it here" rows={data.orders.slice(0,5).map(o=>[
        <LinkDoc id={o.id}/>,<span className="who"><Avatar name={o.buyer}/>{o.buyer}</span>,shortDate(o.created),<Pill value={orderState(o,index.items)}/>,<b>{money(o.total)}</b>
      ])}/>
    </section><Balances/></div>
  </>
}
