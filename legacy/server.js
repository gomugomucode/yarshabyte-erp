import { createServer } from 'node:http'
import { readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { openStore, Problem } from './erp.js'

const assets = new Map([
  ['/', 'text/html'], ['/app.js','text/javascript'], ['/style.css','text/css']
])

async function body(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new Problem('Use application/json.', 415)
  }
  const chunks = []
  let size = 0
  for await (const part of req) {
    size += part.length
    if (size > 32768) throw new Problem('Request too large.', 413)
    chunks.push(part)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()) }
  catch { throw new Problem('Invalid JSON.') }
}

export function api(store) {
  return createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Type','application/json; charset=utf-8')
    try {
      const host = `127.0.0.1:${req.socket.localPort}`
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== `http://${host}`)) {
        throw new Problem('Use the local workspace address.',403)
      }
      const path = req.url.split('?')[0]
      if (req.method === 'GET' && assets.has(path)) {
        const file = path === '/' ? '/index.html' : path
        const bytes = readFileSync(new URL('./public'+file,import.meta.url))
        res.setHeader('Content-Type',assets.get(path)+'; charset=utf-8')
        return res.end(bytes)
      }
      if (req.method === 'GET' && path === '/api/workspace') {
        return res.end(JSON.stringify(store.snapshot()))
      }
      if (req.method === 'POST' && path.startsWith('/api/')) {
        const result = store.command(path.slice(5),await body(req))
        return res.end(JSON.stringify(result))
      }
      throw new Problem('Route not found.',404)
    } catch (error) {
      const known = error instanceof Problem
      if (!known) console.error(error)
      res.statusCode = known ? error.status : 500
      res.end(JSON.stringify({error:known ? error.message : 'Could not complete request.'}))
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const demo = process.argv.includes('--demo')
  const dir = process.env.YB_DATA || join(process.env.LOCALAPPDATA || homedir(), 'YarshaByte','data')
  mkdirSync(dir,{recursive:true})
  const file = join(dir, demo ? 'demo.sqlite' : 'workspace.sqlite')
  const port = Number(process.env.PORT || (demo ? 4311 : 4310))
  const server = api(openStore(file,demo))
  server.listen(port,'127.0.0.1', () => {
    console.log(`YarshaByte ${demo?'demo':'workspace'} is ready. Open http://127.0.0.1:${server.address().port}\nDatabase: ${file}\nPress Ctrl+C to stop.`)
  })
}
