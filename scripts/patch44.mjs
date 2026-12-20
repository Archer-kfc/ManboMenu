// FuckManbo 补丁模板（1219）——开源版：路径与 SteamID 全部走环境变量
// 用法：
//   SRC=D:/Mod/extracted_1219 OUT=D:/Mod/build/paid_patch44 node patch44.template.mjs
//   想用自己的号（P1 ID 替换）：再加 ME_STEAMID=<你的17位SteamID64>
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const SRC = process.env.SRC || './extracted_1219';
const OUT = process.env.OUT || './paid_patch44';
const WL  = process.env.OLD_ID || '76561198781680776';   // 作者旧白名单 ID（分析对象）
const ME  = process.env.ME_STEAMID || '';                // 想替换成自己的号就填这个

const TARGETS = ['Widget/HUD.uexp','Widget/menu.uexp','Widget/Exit.uexp','Widget/HUD.uasset','Widget/menu.uasset','Widget/Exit.uasset','BP_manbo_LC.uasset','BP_manbo_LC.uexp','PlayerList/WBP_PlayerRow.uasset','PlayerList/WBP_PlayerRow.uexp'];
fs.rmSync(OUT,{recursive:true,force:true});
for(const rel of TARGETS){ fs.mkdirSync(path.dirname(OUT+'/'+rel),{recursive:true}); fs.copyFileSync(SRC+'/'+rel, OUT+'/'+rel); }

function subAll(buf, from, to){ const s=buf.toString('latin1'); let n=0,i=s.indexOf(from); while(i>=0){ buf.write(to,i,'latin1'); n++; i=s.indexOf(from,i+1);} return n; }

// P1: ID 替换（可选）
if(!ME){
  console.log('ME_STEAMID 未设置：跳过 P1');
} else {
  if(!/^7656119\d{10}$/.test(ME) || ME.length!==WL.length) throw new Error('ME_STEAMID 需为 17 位 SteamID64');
  const expectId={'Widget/menu.uexp':8,'PlayerList/WBP_PlayerRow.uexp':1,'Widget/HUD.uexp':2,'BP_manbo_LC.uexp':2};
  for(const rel of Object.keys(expectId)){
    const p=OUT+'/'+rel, buf=fs.readFileSync(p); const n=subAll(buf,WL,ME); fs.writeFileSync(p,buf);
    console.log(rel,'idReplaced='+n,'expected='+expectId[rel]);
    if(n!==expectId[rel]) throw new Error('id count mismatch '+rel+' '+n);
  }
}

// P2: Exit float 5.0 -> 1e9
{
  const p=OUT+'/Widget/Exit.uexp', buf=fs.readFileSync(p);
  if(buf.readFloatLE(1037)!==5) throw new Error('unexpected exit float');
  buf.writeFloatLE(1e9,1037); fs.writeFileSync(p,buf); console.log('Exit float@1037 -> 1e9 ok');
}

// P4: PlayerRow 皇冠跳转互换
{
  const p=OUT+'/PlayerList/WBP_PlayerRow.uexp'; const b=fs.readFileSync(p);
  if(b[22895]!==0x06||b[23372]!==0x06) throw new Error('row jump opcode unexpected');
  if(b.readUInt32LE(22896)!==9061||b.readUInt32LE(23373)!==9099) throw new Error('unexpected row jump operands');
  b.writeUInt32LE(9099,22896); b.writeUInt32LE(9061,23373);
  fs.writeFileSync(p,b); console.log('crown jumps swapped ->',b.readUInt32LE(22896),b.readUInt32LE(23373));
}

// P9: menu 白名单文字 switch case0 var index 2 -> 0
{
  const p=OUT+'/Widget/menu.uexp'; const b=fs.readFileSync(p);
  if(b.readUInt32LE(688150)!==2) throw new Error('unexpected menu switch var index');
  b.writeUInt32LE(0,688150); fs.writeFileSync(p,b); console.log('menu case0 var@688150 -> 0');
}

// P10/P11/P13: HUD 14 个 JIF
{
  const p=OUT+'/Widget/HUD.uexp'; const b=fs.readFileSync(p);
  const gates=[[21,211556,4846,904],[117,217482,6528,5027],[372,223451,9715,9624],[402,224423,10433,10356],[569,231473,15511,15434],[742,238262,20726,20183],[989,247427,26889,26812],[999,247748,27118,27041],[1062,250243,29319,28776],[8225,624850,307568,307563],[1726,279292,48820,49409],[7069,579680,48820,275181],[7073,579872,48820,275313],[7077,580066,48820,275455]];
  for(const [si,raw,oldv,newv] of gates){
    if(b[raw]!==0x07) throw new Error('opcode not JumpIfNot stmt '+si+' raw '+raw);
    if(b.readUInt32LE(raw+1)!==oldv) throw new Error('operand mismatch stmt '+si);
    b.writeUInt32LE(newv,raw+1);
    console.log('HUD gate',si,raw,oldv+'->'+newv);
  }
  // P12: OnFailure_5AED stub -> EX_Return 316746
  const off=650213;
  if(b[off]!==0x1d) throw new Error('expected IntConst at 650213');
  if(b.readUInt32LE(off+1)!==48793) throw new Error('unexpected OnFailure entry');
  b.writeUInt32LE(316746,off+1);
  console.log('HUD OnFailure_5AED stub -> 316746');
  fs.writeFileSync(p,b);
}

// P14/P15: 付费 LC
{
  const p=OUT+'/BP_manbo_LC.uexp'; const b=fs.readFileSync(p);
  const lcGates=[[283,23516,14165,8061],[371,29323,12988,12284],[373,29405,12837,12346],[377,29597,14316,12478],[381,29791,14467,12620]];
  for(const [si,raw,oldv,newv] of lcGates){
    if(b[raw]!==0x07) throw new Error('LC opcode not JumpIfNot stmt '+si);
    if(b.readUInt32LE(raw+1)!==oldv) throw new Error('LC operand mismatch stmt '+si);
    b.writeUInt32LE(newv,raw+1); console.log('LC gate',si,raw,oldv+'->'+newv);
  }
  const stubs=[[35849,16372,'检测'],[36426,7445,'OnFailure_C31A']];
  for(const [off,oldv,name] of stubs){
    if(b[off]!==0x1d) throw new Error('expected IntConst at '+off);
    if(b.readUInt32LE(off+1)!==oldv) throw new Error('unexpected '+name+' entry');
    b.writeUInt32LE(17180,off+1); console.log('LC '+name+' stub -> 17180');
  }
  fs.writeFileSync(p,b);
}

function md5(p){return crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');}
for(const rel of TARGETS) console.log('md5',rel,md5(OUT+'/'+rel),fs.statSync(OUT+'/'+rel).size);
