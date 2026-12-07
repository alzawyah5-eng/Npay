process.env.NEXT_TELEMETRY_DISABLED='1';
export default {poweredByHeader:false, turbopack:{root:import.meta.dirname}, outputFileTracingRoot:import.meta.dirname, experimental:{proxyClientMaxBodySize:'12mb'},
  async rewrites(){return [{source:'/v1/admin/:path*',destination:'http://127.0.0.1:4100/v1/admin/:path*'}];},
  async headers(){return [{source:'/(.*)',headers:[{key:'X-Frame-Options',value:'DENY'},{key:'Referrer-Policy',value:'no-referrer'},{key:'X-Content-Type-Options',value:'nosniff'},{key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=()'}]}];}};
