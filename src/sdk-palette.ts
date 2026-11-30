// Shared limited ramps preserve the authored hue and avoid one new material per RGB value.
export type Surface='enamel'|'stone'|'metal'|'light'|'ground'|'signal'|'hero'
function ramp(a:number,b:number,count:number){
 return Array.from({length:count},(_,i)=>{
  const t=i/(count-1),c=(s:number)=>Math.round(((a>>s)&255)*(1-t)+((b>>s)&255)*t)
  return c(16)*65536+c(8)*256+c(0)
 })
}
const obsidian = [0x242730, 0x2b303a, 0x363b47]
const obsidianShell = [0x181c24, 0x1e282d, 0x342321, 0x1f2820]
const alabaster = [0xede6d8, 0xf7f4ec]
const pearl = [0x7e8a97, 0xaeb8c2, 0xd6dce0]
const silverTeal = [0x3e5961, 0x6b8c94, 0xaec7cc]
const terracotta = [0x5c342b, 0xa8583e, 0xc97b4c]
// Slab clay, edge highlight, wave charge and dark pillar body.
const hostile = [0xc87d63, 0xd48e72, 0xb86d55, 0x302222]
const sunlit = [0xf3ca6e, 0xf4ddaa, 0xe4dfd3, 0xe8e2d5, 0xf0ebe0, 0xebc474]
const gold = [0xdfbb74, 0xe8b968, 0xf2be5c, 0xffe3a8, 0xffe6aa]
const moss = [0x2e3b28, 0x556642, 0x8c9b6e, 0xc4cca2]
const sky = [0xcad8e3, 0xe8edf0, 0xf7f4ec]

// Keep the stage morphs smooth while sharing a bounded set of SDK materials.
const mineral = [obsidian, alabaster, pearl, silverTeal, terracotta, gold, moss, sky]
 .flatMap(stops => stops.slice(1).flatMap((end, i) => ramp(stops[i], end, 6)))
 .concat(obsidianShell)
const swatches:Record<Surface,number[]>={
 enamel: mineral,
 stone: [...mineral, ...hostile, ...sunlit],
 metal: [...obsidianShell, ...obsidian, ...pearl, ...silverTeal, ...terracotta, ...gold, ...alabaster],
 signal: [...terracotta, ...hostile, ...gold, 0xc96b57, ...alabaster, ...sunlit],
 light: [...gold, ...alabaster, ...sunlit],
 ground: [0x161920, 0x1c2029, ...obsidianShell, ...obsidian, 0x8a99ad],
 hero: [0xf7f4ec, 0xf2be5c, 0xc96b57]
}
const cached=new Map<string,number>()
export function sdkSwatch(kind:string,c:{x:number;y:number;z:number}){
 const surface=(kind in swatches?kind:'enamel') as Surface
 const r=Math.round(c.x*255),g=Math.round(c.y*255),b=Math.round(c.z*255),key=surface+'/'+r+'/'+g+'/'+b
 const hit=cached.get(key);if(hit!==undefined)return hit
 let best=0,min=Infinity
 for(const hex of swatches[surface]){
  const d=((hex>>16)-r)**2*.29+(((hex>>8)&255)-g)**2*.54+((hex&255)-b)**2*.17
  if(d<min){min=d;best=hex}
 }
 if(cached.size>4096)cached.clear()
 cached.set(key,best);return best
}
