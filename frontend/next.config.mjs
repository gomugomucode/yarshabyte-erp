export default {
  devIndicators: false,
  poweredByHeader: false,
  async rewrites() {
    return [{source: '/api/:path*', destination: 'http://127.0.0.1:8000/api/:path*'}]
  }
}
