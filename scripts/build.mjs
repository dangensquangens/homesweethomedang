import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const project=fileURLToPath(new URL('../',import.meta.url));
const output=resolve(project,'dist');

async function files(dir) {
  const entries=await readdir(dir,{withFileTypes:true});
  const paths=await Promise.all(entries.map(entry=>entry.isDirectory()?files(join(dir,entry.name)):join(dir,entry.name)));
  return paths.flat();
}

const names=['index.html','styles.css','manifest.webmanifest','.nojekyll'];
const sourceFiles=[...names.map(name=>join(project,name)),...await files(join(project,'src')),...await files(join(project,'assets'))].sort();
const checksum=createHash('sha256');
const paths=[];
for (const source of sourceFiles) {
  const path=relative(project,source);
  const destination=join(output,path);
  const bytes=await readFile(source);
  checksum.update(path).update(bytes);
  await mkdir(dirname(destination),{recursive:true});
  await copyFile(source,destination);
  if(path!=='.nojekyll') paths.push('./'+path.split(sep).join('/'));
}
const version=checksum.digest('hex').slice(0,14);
const template=await readFile(join(project,'scripts','offline-template.js'),'utf8');
const service=template.replace('/*VERSION*/ "dev"',JSON.stringify(version)).replace('/*ASSETS*/ []',JSON.stringify(['./',...paths]));
await writeFile(join(output,'sw.js'),service);
console.log(`Built ${paths.length} assets in dist/ (${version})`);
