import { fileURLToPath } from 'node:url'

const test = process.env.YB_BROWSER_TEST === '1'
export default {
  devIndicators: false,
  poweredByHeader: false,
  outputFileTracingRoot: fileURLToPath(new URL('.',import.meta.url)),
  distDir: test ? '.next-test' : '.next',
  async rewrites() {
    const django = test ? 'http://127.0.0.1:8012' : 'http://127.0.0.1:8000'
    return [{source:'/api/:path*',destination:django+'/api/:path*'}]
  },
  async headers(){
    return [{source:'/:path*',headers:[
      {key:'X-Frame-Options',value:'DENY'},
      {key:'X-Content-Type-Options',value:'nosniff'},
      {key:'Referrer-Policy',value:'same-origin'}
    ]}]
  }
}
