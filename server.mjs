
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('.',import.meta.url));
const host='127.0.0.1';
const port=Number(process.env.RW_HMI_PORT||18742);
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.glb':'model/gltf-binary','.hdr':'application/octet-stream','.ttf':'font/ttf','.txt':'text/plain; charset=utf-8'};
const importMap='<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>';

const send=(res,status,type,body)=>{res.writeHead(status,{'Content-Type':type});res.end(body);};
const error=(res,status)=>send(res,status,'text/plain; charset=utf-8',status===404?'文件不存在':'请求无法处理');
createServer(async(req,res)=>{
  try {
    if(!['GET','HEAD'].includes(req.method)){error(res,405);return;}
    const url=new URL(req.url,'http://localhost');
    const pathname=decodeURIComponent(url.pathname);
    if(pathname==='/__hmi_health'){send(res,200,types['.txt'],'rw-g18-hmi-three');return;}
    const route=pathname==='/'?'/index.html':pathname;
    const publicAsset=/^\/(highway|vehicles|fonts)\//.test(route);
    if(!publicAsset&&!/^\/(?:index\.html$|drive\.html$|src\/|node_modules\/three\/(?:build|examples\/jsm)\/)/.test(route)){error(res,404);return;}
    const filename=resolve(join(root,publicAsset?'public':'','.'+route));
    const relativeRoot=resolve(join(root,publicAsset?'public':route.startsWith('/src/')?'src':route.startsWith('/node_modules/')?'node_modules/three':'.'));
    const extension=extname(filename);
    const type=types[extension];
    if(!filename.startsWith(relativeRoot+sep)||!type){error(res,404);return;}
    const info=await stat(filename);
    if(!info.isFile()){error(res,404);return;}
    const transform=route==='/index.html'||route==='/drive.html'||route.startsWith('/src/')&&(extension==='.js'||extension==='.json'&&url.searchParams.has('module'));
    if(transform){
      let code=await readFile(filename,'utf8');
      if(extension==='.html')code=code.replace('</head>',importMap+'</head>');
      if(extension==='.js')code=code.replaceAll('import.meta.env.BASE_URL','"/"').replace(/(from\s+['"])(\.[^'"]+\.json)(['"])/g,'$1$2?module$3');
      if(extension==='.json')code='export default '+code+';';
      send(res,200,extension==='.json'?types['.js']:type,req.method==='HEAD'?'':code);
      return;
    }
    res.writeHead(200,{'Content-Type':type,'Content-Length':info.size});
    if(req.method==='HEAD')res.end();
    else createReadStream(filename).on('error',()=>res.destroy()).pipe(res);
  } catch (err){error(res,err.code==='ENOENT'||err.code==='ENOTDIR'?404:400);}
}).on('error',error=>{console.error(error.message);process.exitCode=1;}).listen(port,host,()=>console.log('http://'+host+':'+port+'/'));

