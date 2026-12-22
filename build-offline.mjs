
import {mkdir, readdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, posix} from 'node:path';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const imported=new Map();
const toId=path=>'rw/'+path;
function resolveSpecifier(spec,importer){
  if(spec==='three')return 'node_modules/three/build/three.module.js';
  if(spec.startsWith('three/addons/'))return 'node_modules/three/examples/jsm/'+spec.slice(13);
  if(spec.startsWith('.'))return posix.normalize(posix.join(dirname(importer).replaceAll('\\','/'),spec));
  throw new Error('Unsupported dependency: '+spec);
}
async function addModule(path){
  if(imported.has(path))return;
  imported.set(path,'');
  let source=await readFile(path,'utf8');
  const deps=new Set();
  if(path.endsWith('.json'))source='export default '+source+';';
  else source=source.replace(/(\bfrom\s*|\bimport\s*)(['"])(three(?:\/addons\/[^'"]+)?|\.[^'"\r\n]+)\2/g,(_match,keyword,quote,spec)=>{
    const target=resolveSpecifier(spec,path);
    deps.add(target);
    return keyword+quote+toId(target)+quote;
  });
  imported.set(path,'data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  for(const dep of deps)await addModule(dep);
}
const entries=[['index.html','src/hmi/app.js','打开荣乌高速三维HMI.html'],['drive.html','src/main.js','公路漫游.html']];
for(const [,entry] of entries)await addModule(entry);
const type={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',glb:'model/gltf-binary',hdr:'application/octet-stream',ttf:'font/ttf'};
const assets={};
async function readAssets(dir){
  for(const item of await readdir('public/'+dir,{withFileTypes:true})){
    const name=dir+'/'+item.name;
    if(name==='vehicles/eh7.glb')continue;
    if(item.isDirectory()){await readAssets(name);continue;}
    const mime=type[item.name.split('.').at(-1)];
    if(mime)assets[name]='data:'+mime+';base64,'+(await readFile('public/'+name)).toString('base64');
  }
}
for(const folder of ['highway','vehicles','fonts'])await readAssets(folder);
await mkdir('offline',{recursive:true});
await writeFile('offline/assets.js','globalThis.__rwAssets='+JSON.stringify(assets)+';\nglobalThis.__rwOffline=true;\n');
const map=JSON.stringify({imports:Object.fromEntries([...imported].map(([path,url])=>[toId(path),url]))});
for(const [html,entry,output] of entries){
  let source=await readFile(html,'utf8');
  for(const match of [...source.matchAll(/<link rel="stylesheet" href="\/([^"]+)">/g)]){
    source=source.replace(match[0],'<style>\n'+await readFile(match[1],'utf8')+'\n</style>');
  }
  const startup=html==='index.html'?'src/hmi/start.js':entry;
  source=source.replace('<script type="module" src="/'+startup+'"></script>',
    '<script src="./offline/assets.js"></script>\n<script type="importmap">'+map+'</script>\n<script type="module">import "'+toId(entry)+'";</script>');
  await writeFile(output,source,'utf8');
}
console.log('Offline HMI: '+imported.size+' modules, '+Object.keys(assets).length+' assets');

