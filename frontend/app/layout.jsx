import '@fontsource-variable/inter'
import './globals.css'

export const metadata = {title: 'YarshaByte ERP',description:'Sales, stock, projects and finance for YarshaByte.',robots:{index:false,follow:false}}

export default function Layout({children}) {
  return <html lang="en"><body>{children}</body></html>
}
