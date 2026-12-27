import {fields,profiles,resolveWater,properties,actions,planAction,resolvePhysics,planSequence,demonstration} from './profiles.mjs';
const [intent,arg='{}',extra='{}']=process.argv.slice(2);
try {
 const result=!intent?{version:2,profiles,fields,properties,actions,demonstration}
  :intent==='run'?planSequence(arg==='{}'?demonstration:JSON.parse(arg))
  :intent==='act'?planAction(arg,JSON.parse(extra))
  :intent==='configure'?resolvePhysics(JSON.parse(arg))
  :resolveWater(intent,JSON.parse(arg));
 console.log(JSON.stringify(result,null,2));
}catch(e){console.error(e.message);process.exitCode=1}
