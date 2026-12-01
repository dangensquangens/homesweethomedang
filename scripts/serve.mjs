import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const site=fileURLToPath(new URL('../',import.meta.url));
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8',
  '.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};

export function serve({dir=site,prefix='/',port=4173}={}) {
  const root=resolve(dir);
  return createServer(async (req,res)=>{
    try {
      let path=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
      if(!['GET','HEAD'].includes(req.method) || !path.startsWith(prefix)) {res.writeHead(404).end();return;}
      path=path.slice(prefix.length);
      if(!path) path='index.html';
      const target=resolve(root,path);
      if(!target.startsWith(root+sep)||(await stat(target)).isDirectory()) {res.writeHead(404).end();return;}
      const body=await readFile(target);
      res.writeHead(200,{'Content-Type':mime[extname(target)] ?? 'application/octet-stream','Cache-Control':'no-store','Content-Length':body.length});
      res.end(req.method==='HEAD'?undefined:body);
    } catch {res.writeHead(404).end();}
  }).listen(port,'127.0.0.1');
}

const executable=process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url);
if(executable) {
  const {values}=parseArgs({options:{dir:{type:'string',default:'.'},prefix:{type:'string',default:'/'},port:{type:'string',default:'4173'}}});
  const server=serve({dir:resolve(site,values.dir),prefix:values.prefix,port:Number(values.port)});
  server.on('listening',()=>console.log(`Local: http://127.0.0.1:${server.address().port}${values.prefix}`));
}
