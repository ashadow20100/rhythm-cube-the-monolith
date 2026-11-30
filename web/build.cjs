const fs=require('node:fs'),path=require('node:path'),esbuild=require('esbuild')
const dir=path.join(__dirname,'../assets/audio')
const tracks=['main_menu.ogg','chrome.ogg','animus2.ogg','animus.ogg','hit.ogg']
const assets=Object.fromEntries(tracks.map(name=>['assets/audio/'+name,fs.readFileSync(path.join(dir,name)).toString('base64')]))
const code=esbuild.buildSync({entryPoints:[path.join(__dirname,'app.js')],write:false,bundle:true,minify:true,target:'chrome110'}).outputFiles[0].text
const html=fs.readFileSync(path.join(__dirname,'template.html'),'utf8').replace('/* GAME */',()=> 'window.cubeSounds='+JSON.stringify(assets)+';\n'+code.replace(/<\/script/gi,'<\\/script'))
fs.writeFileSync(path.join(__dirname,'../play.html'),html)
fs.writeFileSync(path.join(__dirname,'../../Играть — Rhythm Cube · живые миры.html'),html)
console.log('Rhythm Cube offline ·',Buffer.byteLength(html),'bytes')

