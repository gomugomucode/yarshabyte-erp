import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'

export class Problem extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

function requireThat(ok, message, status) {
  if (!ok) throw new Problem(message, status)
}

function string(value, label, optional = false) {
  requireThat(typeof value === 'string' && (optional || value.trim()) && value.trim().length <= 100,
    `Enter ${label} (up to 100 characters).`)
  return value.trim()
}

function integer(value, label, min = 1, max = 10000) {
  requireThat(Number.isSafeInteger(value) && value >= min && value <= max,
    `${label} must be a whole number from ${min} to ${max}.`)
  return value
}

function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function openStore(path = ':memory:', demo = false) {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000')
  const one = (sql, ...args) => db.prepare(sql).get(...args)
  const all = sql => db.prepare(sql).all()
  const run = (sql, ...args) => db.prepare(sql).run(...args).lastInsertRowid
  const lookup = (table, id) => {
    integer(id, 'Record ID', 1, Number.MAX_SAFE_INTEGER)
    // Only internal table constants reach this helper.
    const row = one(`SELECT * FROM ${table} WHERE id=?`, id)
    requireThat(row, 'Record not found.', 404)
    return row
  }

  function execute(command, data, now) {
    requireThat(data && typeof data === 'object' && !Array.isArray(data), 'Expected a JSON object.')
    function log(action, subject, id) {
      run('INSERT INTO events(occurred,action,subject,ref) VALUES(?,?,?,?)', now, action, subject, id)
      return { id }
    }
    function receive(item, qty) {
      run('INSERT INTO movements(item,delta,occurred) VALUES(?,?,?)', item, qty, now)
    }
    if (command === 'customers') {
      const name = string(data.name, 'a customer name')
      requireThat(!one('SELECT id FROM customers WHERE name=?', name), 'Customer already exists.', 409)
      const id = run('INSERT INTO customers(name,contact) VALUES(?,?)', name, string(data.contact ?? '', 'a contact', true))
      return log('Added customer', 'customer', id)
    }
    if (command === 'items') {
      const sku = string(data.sku, 'a SKU').toUpperCase()
      requireThat(/^[A-Z0-9._-]{1,24}$/.test(sku), 'Use up to 24 letters, numbers, dots, underscores or hyphens for the SKU.')
      requireThat(!one('SELECT id FROM items WHERE sku=?', sku), 'SKU already exists.', 409)
      const id = run('INSERT INTO items(sku,name,price,minimum) VALUES(?,?,?,?)', sku,
        string(data.name, 'an item name'), integer(data.price, 'Price in paisa', 1, 100000000),
        integer(data.minimum ?? 5, 'Reorder level', 0, 1000000))
      const opening = integer(data.opening ?? 0, 'Opening quantity', 0, 1000000)
      if (opening) receive(id, opening)
      return log(`Added item with ${opening} units`, 'item', id)
    }
    if (command === 'receipts') {
      const item = lookup('items', data.item)
      receive(item.id, integer(data.qty, 'Quantity', 1, 1000000))
      return log(`Received ${data.qty} units`, 'item', item.id)
    }
    if (command === 'orders') {
      lookup('customers', data.customer)
      requireThat(Array.isArray(data.lines) && data.lines.length >= 1 && data.lines.length <= 50,
        'Include 1 to 50 items.')
      const id = run("INSERT INTO orders(customer,created,status) VALUES(?,?,'Draft')", data.customer, now)
      const seen = new Set()
      for (const line of data.lines) {
        const item = lookup('items', line?.item)
        requireThat(!seen.has(item.id), 'Combine duplicate items into one row.')
        seen.add(item.id)
        run('INSERT INTO lines(sale,item,qty,price) VALUES(?,?,?,?)', id, item.id, integer(line.qty, 'Quantity'), item.price)
      }
      return log('Created draft', 'order', id)
    }

    if (command === 'invoices') {
      const order = lookup('orders', data.sale)
      requireThat(order.status === 'Shipped', 'Ship the order before invoicing.', 409)
      requireThat(!one('SELECT sale FROM invoices WHERE sale=?', order.id), 'Already invoiced.', 409)
      run(`INSERT INTO invoices(sale,issued,amount)
        SELECT sale,?,sum(price*qty) FROM lines WHERE sale=? GROUP BY sale`, now, order.id)
      return log('Issued invoice', 'order', order.id)
    }
    if (command === 'payments') {
      const sale = integer(data.sale, 'Order ID', 1, Number.MAX_SAFE_INTEGER)
      const invoice = one('SELECT due FROM balances WHERE sale=?', sale)
      requireThat(invoice, 'Invoice not found.', 404)
      const amount = integer(data.amount, 'Payment in paisa', 1, Number.MAX_SAFE_INTEGER)
      requireThat(amount <= invoice.due, 'Payment exceeds outstanding balance.', 409)
      const reference = string(data.reference, 'a payment reference')
      requireThat(!one('SELECT id FROM payments WHERE reference=?', reference), 'Reference already posted.', 409)
      run('INSERT INTO payments(sale,reference,received,amount) VALUES(?,?,?,?)', sale, reference, now, amount)
      return log('Recorded payment', 'order', sale)
    }

    const match = /^orders\/([1-9]\d*)\/(confirm|ship|cancel)$/.exec(command)
    requireThat(match, 'Unknown command.', 404)
    const order = lookup('orders', Number(match[1]))
    const action = match[2]
    const next = {
      Draft: { confirm: 'Confirmed', cancel: 'Cancelled' },
      Confirmed: { ship: 'Shipped', cancel: 'Cancelled' }
    }[order.status]?.[action]
    requireThat(next, `Cannot ${action} a ${order.status.toLowerCase()} order.`, 409)
    if (action === 'confirm') {
      const shortage = one(`SELECT sku,available FROM lines JOIN inventory ON inventory.id=lines.item
        WHERE sale=? AND qty>available LIMIT 1`, order.id)
      if (shortage) throw new Problem(`Only ${shortage.available} available for ${shortage.sku}. Receive stock first.`, 409)
    }
    if (action === 'ship') {
      run(`INSERT INTO movements(item,sale,delta,occurred)
        SELECT item,sale,-qty,? FROM lines WHERE sale=?`, now, order.id)
    }
    run('UPDATE orders SET status=? WHERE id=?', next, order.id)
    return log(next, 'order', order.id)
  }

  transaction(db, () => {
    const version = one('PRAGMA user_version').user_version
    if (version > 2) throw new Error('Database requires a newer YarshaByte version.')
    if (!version) {
      db.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'))
    }
    if (version < 2) db.exec(readFileSync(new URL('billing.sql', import.meta.url), 'utf8'))
    if (!version && demo) seed(execute)
  })

  return {
    close: () => db.close(),
    command: (name, data) => transaction(db, () => execute(name, data, new Date().toISOString())),
    snapshot: () => transaction(db, () => {
      const orders = all(`SELECT o.*, c.name AS buyer FROM orders o JOIN customers c ON c.id=o.customer
                          ORDER BY o.id DESC`)
      const byId = new Map(orders.map(o => [o.id, Object.assign(o, {lines: [], total: 0})]))
      for (const line of all('SELECT * FROM lines ORDER BY rowid')) {
        const order = byId.get(line.sale)
        order.lines.push(line)
        order.total += line.qty * line.price
      }
      return {
        invoices: all('SELECT * FROM balances ORDER BY issued DESC'),
        payments: all('SELECT * FROM payments ORDER BY id DESC'),
        journal: all('SELECT * FROM journal ORDER BY occurred DESC, source DESC, voucher DESC'),
        demo, orders, customers: all('SELECT * FROM customers ORDER BY name'),
        items: all('SELECT * FROM inventory ORDER BY name'),
        movements: all('SELECT * FROM movements ORDER BY id DESC'),
        events: all('SELECT * FROM events ORDER BY id DESC')
      }
    })
  }
}

// Demo records use precisely the same validations and posting rules as live commands.
function seed(execute) {
  const ago = days => new Date(Date.now() - days * 86400000).toISOString()
  for (const name of ['Juniper House','Patan Collective','Summit Supply','Himal Trading','Kora Studio','Lakeside Goods']) {
    execute('customers', {name}, ago(15))
  }
  const catalog = [
    ['PK-28','Alpine daypack',4850,52], ['FL-01','Steel flask',1450,44],
    ['TR-20','Trekking poles',3200,42], ['CP-03','Enamel cup',650,64],
    ['LN-02','Camp lantern',2150,38], ['BN-05','Merino beanie',1250,42],
    ['MT-07','Trail mat',1800,3], ['BG-10','Dry bag',950,5], ['ST-09','Pocket stove',2850,2]
  ]
  for (const [sku,name,price,opening] of catalog) {
    execute('items', {sku,name,price:price*100,opening}, ago(15))
  }
  const quantities = [2,5,3,8,4,7,3,6,1,9,4,6,8,3,5,2,4,1]
  quantities.forEach((qty,i) => {
    const date = ago(Math.max(0,13-i))
    const lines = [{item:i%6+1,qty}, {item:(i+2)%6+1,qty:2}]
    const {id} = execute('orders', {customer:(i*5)%6+1,lines}, date)
    if (i !== 16) execute(`orders/${id}/confirm`, {}, date)
    if (i < 13 || i === 15) execute(`orders/${id}/ship`, {}, date)
    if (i < 12) {
      execute('invoices', {sale:id}, date)
      if (i < 9) execute('payments', {sale:id, reference:'DEMO-'+id, amount:100000}, date)
    }
  })
}
