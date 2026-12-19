import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdtempSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from './erp.js'
import { api } from './server.js'

function fixture(t) {
  const s=openStore()
  t.after(s.close)
  s.command('customers',{name:'Test'})
  s.command('items',{sku:'abc',name:'Widget',price:1234,opening:5})
  const draft=()=>s.command('orders',{customer:1,lines:[{item:1,qty:4,price:1}]})
  draft()
  return {...s,draft}
}

test('failed lines roll back the entire draft and event',t=>{
  const s=fixture(t)
  const before=s.snapshot()
  assert.throws(()=>s.command('orders',{customer:1,lines:[{item:1,qty:1},{item:1,qty:2}]}),/duplicate/)
  assert.deepEqual(s.snapshot(),before)
})

test('reservations prevent overselling, cancellation releases, shipment posts once',t=>{
  const s=fixture(t)
  s.draft()
  s.command('orders/1/confirm',{})
  assert.equal(s.snapshot().items[0].available,1)
  assert.throws(()=>s.command('orders/2/confirm',{}),/Only 1/)
  s.command('orders/1/cancel',{})
  s.command('orders/2/confirm',{})
  s.command('orders/2/ship',{})
  assert.throws(()=>s.command('orders/2/ship',{}),/Cannot/)
  assert.equal(s.snapshot().items[0].onHand,1)
  s.command('receipts',{item:1,qty:3})
  assert.equal(s.snapshot().items[0].available,4)
})

test('shipment to cash uses stored rates and reconciles receivables',t=>{
  const s=fixture(t)
  const issue=()=>s.command('invoices',{sale:1,amount:1})
  assert.throws(issue,/Ship/)
  s.command('orders/1/confirm',{})
  s.command('orders/1/ship',{})
  issue()
  assert.throws(issue,/Already/)
  const pay=(reference,amount)=>s.command('payments',{sale:1,reference,amount})
  pay('A',1000)
  assert.equal(s.snapshot().invoices[0].due,3936)
  assert.throws(()=>pay('a',1),/already/)
  assert.throws(()=>pay('B',3937),/exceeds/)
  pay('B',3936)
  assert.equal(s.snapshot().invoices[0].due,0)
  assert.equal(s.snapshot().journal.reduce((n,j)=>n+(j.debit==='Receivables'?1:-1)*j.amount,0),0)
})

test('v1 upgrade preserves records and survives reopening',()=>{
  const folder=mkdtempSync(join(tmpdir(),'yb-'))
  const path=join(folder,'test.sqlite')
  const db=new DatabaseSync(path)
  db.exec(readFileSync(new URL('schema.sql',import.meta.url),'utf8'))
  db.exec("INSERT INTO customers(name,contact) VALUES('Existing','')")
  db.close()
  const s=openStore(path)
  s.command('customers',{name:'New'})
  s.close()
  const reopened=openStore(path)
  assert.equal(reopened.snapshot().customers.length,2)
  assert.deepEqual(reopened.snapshot().journal,[])
  reopened.close()
  unlinkSync(path)
  rmdirSync(folder)
})

test('HTTP demo, static assets, JSON writes and origin guard',async t=>{
  const s=openStore(':memory:',true)
  const server=api(s)
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();s.close()})
  const get=(path,options)=>fetch('http://127.0.0.1:'+server.address().port+path,options)
  for(const path of ['/','/app.js','/style.css']) assert.equal((await get(path)).status,200)
  const demo=await (await get('/api/workspace')).json()
  assert.equal(demo.journal.length,21)
  assert.equal((await get('/api/workspace',{headers:{origin:'https://example.org'}})).status,403)
  const post=()=>get('/api/customers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Unique'})})
  assert.equal((await post()).status,200)
  assert.equal((await post()).status,409)
})
