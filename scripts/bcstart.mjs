import fs from 'fs';
const [jsonP, tsvP, uexpP, fnName] = process.argv.slice(2);
const j=JSON.parse(fs.readFileSync(jsonP,'utf8'));
const fn=j.Exports.find(e=>String(e.ObjectName).includes(fnName||'ExecuteUbergraph'));
const bc=fn.ScriptBytecode;
const tsv=fs.readFileSync(tsvP,'utf8').trim().split(/\r?\n/).map(l=>l.split('\t'));
const offs=tsv.map(m=>({i:+m[0],off:+m[1],size:+m[2],type:m[3]}));
const buf=fs.readFileSync(uexpP);
function tname(x){return (x['$type']||'').split(',')[0].split('.').pop();}
const tokmap={EX_PushExecutionFlow:0x4c,EX_ComputedJump:0x4e,EX_CallMath:0x68,EX_Let:0x0f,EX_LetBool:0x14,EX_JumpIfNot:0x07,EX_Context:0x19,EX_LetObj:0x5f,EX_PopExecutionFlow:0x4d,EX_Jump:0x06,EX_BindDelegate:0x61,EX_VirtualFunction:0x1b,EX_PopExecutionFlowIfNot:0x4f,EX_SetArray:0x31,EX_AddMulticastDelegate:0x5c,EX_Return:0x04,EX_EndOfScript:0x53,EX_LocalVirtualFunction:0x45,EX_LocalFinalFunction:0x46,EX_IntConst:0x1d,EX_FloatConst:0x1e,EX_ObjectConst:0x1f,EX_StringConst:0x20,EX_UnicodeStringConst:0x21,EX_NothingIntConst:0x2a,EX_LetValueOnPersistentFrame:0x18,EX_SwitchValue:0x6c,EX_ArrayConst:0x50,EX_InstanceVariable:0x1e,EX_SetArray:0x31};
// scan from usage: bcStart is where serialized ubergraph begins in uexp (after exports). brute force with step check every 5th known-type stmt
let found=-1,best=-1,bestBase=-1;
const sample=[]; for(let k=0;k<offs.length;k+=3){ const o=offs[k]; const t=tname(bc[o.i]); if(t in tokmap) sample.push(o); }
for(let base=0; base<buf.length-100; base++){
  let ok=0,bad=0;
  for(const o of sample){
    const t=tname(bc[o.i]);
    const op=buf[base+o.off+o.i];
    if(op===tokmap[t]) ok++; else {bad++; if(bad>2) break;}
  }
  if(bad===0 && ok>sample.length*0.9){found=base;break;}
  if(ok>best){best=ok;bestBase=base;}
}
console.log('bcStart',found,'best',best,'/'+sample.length,'bestBase',bestBase,'stmts',bc.length,'tsv',offs.length,'file',buf.length);
if(found<0) process.exit(1);
let badlist=[];
for(const o of offs){ const t=tname(bc[o.i]); if(t in tokmap){ const op=buf[found+o.off+o.i]; if(op!==tokmap[t]) badlist.push([o.i,t,op]); } }
console.log('opcode misreads',badlist.length, JSON.stringify(badlist.slice(0,8)));
fs.writeFileSync(tsvP+'.bcstart.txt', String(found));
