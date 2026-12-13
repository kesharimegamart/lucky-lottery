export const presets={T20:[[6,10,15,20],[6,10]],ODI:[[10,20,30,40,50],[10,20]]};
export function slotKeys(format='T20',custom){
  const innings=format==='Custom'?custom:Object.hasOwn(presets,format)?presets[format]:null;
  if(!Array.isArray(innings)||innings.length!==2||!innings.every(Array.isArray)||!innings[0].length)
    throw Error('पहली पारी के ओवर भरें।');
  return innings.flatMap((overs,i)=>{
    if(overs.some(n=>!Number.isInteger(n)||n<3||n>50)||new Set(overs).size!==overs.length)
      throw Error('3 से 50 तक के ओवर भरें। एक पारी में ओवर दोहराएँ नहीं।');
    return [...overs].sort((a,b)=>a-b).map(n=>(i+1)+'-'+n);
  });
}
export function keysOf(match){
  return match?.board?Object.keys(match.board).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})):slotKeys();
}
export const longOf=match=>match?.longSlot||keysOf(match).filter(k=>k.startsWith('1-')).at(-1);
export const validSlot=key=>typeof key==='string'&&/^[12]-(?:[3-9]|[1-4][0-9]|50)$/.test(key);
