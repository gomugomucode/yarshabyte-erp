import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {isoDay,shift,trial,periodRows,trends,age,balanceState,csv} from '../app/metrics.mjs'

const accounts={Cash:'Asset',Sales:'Income',Transport:'Expense',Capital:'Equity'}
const journal=[
  {debit:'Cash',credit:'Capital',amount:1000,occurred:'2026-11-01T14:01:00Z'},
  {debit:'Cash',credit:'Sales',amount:123456,occurred:'2026-12-01T18:15:00Z'},
  {debit:'Transport',credit:'Cash',amount:1000,occurred:'2026-12-03T12:00:00Z'},
  {debit:'Cash',credit:'Transport',amount:1000,occurred:'2026-12-04T03:00:00Z'},
]

test('Kathmandu midnight and inclusive periods',()=>{
  assert.equal(isoDay('2026-12-01T18:14:59Z'),'2026-12-01')
  assert.equal(isoDay('2026-12-01T18:15:00Z'),'2026-12-02')
  assert.equal(shift('2024-03-01',-1),'2024-02-29')
  assert.equal(periodRows(journal,'2026-12-02','2026-12-03').length,2)
  assert.equal(age('2026-11-30','2026-12-03'),3)
})
test('balanced sheet, expense reversal and KPI periods',()=>{
  const result=trial(accounts,journal)
  assert.equal(result.profit,123456)
  assert.equal(result.assets,result.liabilities+result.equity+result.profit)
  const data={journal,accounts,today:'2026-12-04',orders:[{created:'2026-12-04',status:'Cancelled'},{created:'2026-12-04',status:'Draft'}]}
  const series=trends(data,2)
  assert.equal(series.current.at(-1).expenses,-1000)
  assert.equal(series.previous.at(-1).sales,123456)
  assert.equal(series.current.at(-1).orders,1)
})
test('aging status prioritizes credits and payment',()=>{
  const invoice={due:10,dueDate:'2026-01-02',amount:12}
  assert.equal(balanceState(invoice,'2026-01-02'),'Partial')
  assert.equal(balanceState(invoice,'2026-01-03'),'Overdue')
  assert.equal(balanceState({...invoice,due:0},'2026-01-03'),'Paid')
  assert.equal(balanceState({...invoice,credited:true},'2026-01-03'),'Credited')
})
test('CSV escapes cells and protects formula-like user text',()=>{
  assert.equal(csv([['a"b',' =2+3','@cmd',-7]]),'\uFEFF"a""b","\' =2+3","\'@cmd","-7"')
})
