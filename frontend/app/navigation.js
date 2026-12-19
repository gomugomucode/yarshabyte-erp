import { LayoutDashboard, ShoppingCart, ShoppingBag, Package, FolderKanban, ReceiptText, Wallet, BookOpen, ChartNoAxesCombined, History, Settings, Files, Landmark, Users, Warehouse, ArrowRightLeft, HandCoins, FileCheck2 } from 'lucide-react'

export const sections = {
  overview: ['Overview',LayoutDashboard],
  orders:['Sales orders',ShoppingCart,'New order','order'],
  quotes:['Quotations',Files,'New quotation','quote'],
  customers:['Customers',Users,'New customer','customer'],
  purchases:['Purchase orders',ShoppingBag,'New purchase order','purchase'],
  suppliers:['Suppliers',Landmark,'New supplier','supplier'],
  inventory:['Inventory',Package,'New item','item'],
  stock:['Stock ledger',ArrowRightLeft,'Receive stock','receive'],
  warehouses:['Warehouses',Warehouse,'New warehouse','warehouse'],
  projects:['Projects',FolderKanban,'New project','project'],
  billing:['Sales invoices',ReceiptText],
  bills:['Supplier bills',FileCheck2],
  payments:['Payments',HandCoins],
  cash:['Cash book',Wallet,'New cash entry','cash'],
  journal:['Journal',BookOpen],
  reports:['Reports',ChartNoAxesCombined],
  activity:['Activity',History],
  settings:['Settings',Settings],
  team:['Team',Users],
}

export const groups = [
  ['Overview',['overview'],'Workspace'],
  ['Sales',['orders','quotes','customers']],
  ['Purchasing',['purchases','suppliers']],
  ['Stock',['inventory','warehouses','stock']],
  ['Projects',['projects']],
  ['Billing',['billing','bills','payments'],'Finance'],
  ['Cash book',['cash']],
  ['Journal',['journal']],
  ['Reports',['reports']],
  ['Activity',['activity'],'Manage'],
  ['Settings',['settings','team']],
]

export const prefixes = { order:'SO',quote:'QT',purchase:'PO',invoice:'INV',bill:'BILL',project:'PRJ',cash:'CE',
  payment:'PAY',receipt:'GR',transfer:'TR',movement:'MOV',customer:'CUS',supplier:'SUP',item:'SKU',member:'USR',warehouse:'WH' }

export const commands = [
  ['order','New sales order', ShoppingCart],['quote','New quotation',Files],['customer','New customer',Users],
  ['purchase','New purchase order',ShoppingBag],['supplier','New supplier',Landmark],['item','New item',Package],
  ['receive','Receive stock',ArrowRightLeft],['transfer','Transfer stock',Warehouse],['project','New project',FolderKanban],
  ['cash','New cash entry',Wallet],
]
export const canCreate=(can,key)=>can(key==='cash'?'finance':'operations')
