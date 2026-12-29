// Allocate at most once per document, sized to the largest eligible count.
// The returned map must be copied before the next call. The world owns
// none of this storage, including across resets or checkpoint restoration.
let inkMachine;
function inkAssignment(before,after,n){
  if(inkMachine===null||n<8192||n>inkOrderLimit)return;
  try{
    inkMachine??=new WebAssembly.Instance(new WebAssembly.Module(
      Uint8Array.from(atob(inkOrderProgram),c=>c.charCodeAt(0)))).exports;
    const buf=inkMachine.memory.buffer;
    const view=i=>new Uint32Array(buf,i*4*inkOrderLimit,n);
    new Float32Array(buf,0,4*n).set(before);
    new Float32Array(buf,16*inkOrderLimit,4*n).set(after);
    return {source:inkMachine.source,target:inkMachine.target,pair:inkMachine.pair,repair:inkMachine.repair,
      a:[view(8),view(9)],b:[view(10),view(11)],order:view(12),map:view(13),claimed:view(14).fill(0)};
  }catch{inkMachine=null;}
}
