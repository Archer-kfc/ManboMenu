import fs from 'fs';
import crypto from 'crypto';
const D='D:/Mod/out/ex44/';
const b=fs.readFileSync(D+'Widget/HUD.uexp');
const gates=[[21,211556,904],[117,217482,5027],[372,223451,9624],[402,224423,10356],[569,231473,15434],[742,238262,20183],[989,247427,26812],[999,247748,27041],[1062,250243,28776],[8225,624850,307563],[1726,279292,49409],[7069,579680,275181],[7073,579872,275313],[7077,580066,275455]];
let ok=0; for(const [si,raw,exp] of gates){ const v=b.readUInt32LE(raw+1); if(b[raw]===7&&v===exp) ok++; else console.log('BAD',si,raw,b[raw],v,exp); }
console.log('HUD gates ok',ok+'/'+gates.length);
const expectId={'Widget/HUD.uexp':2,'Widget/menu.uexp':8,'PlayerList/WBP_PlayerRow.uexp':1,'BP_manbo_LC.uexp':2};
for(const rel of Object.keys(expectId)){ const s=fs.readFileSync(D+rel).toString('latin1'); let old=0,i=s.indexOf('76561198781680776'); while(i>=0){old++;i=s.indexOf('76561198781680776',i+1);} let me=0; i=s.indexOf('YourSteamID'); while(i>=0){me++;i=s.indexOf('YourSteamID',i+1);} console.log(rel,'oldID',old,'myID',me, (old===0&&me===expectId[rel])?'OK':'BAD'); }
console.log('HUD onfail IntConst', b.readUInt32LE(650214), b.readUInt32LE(650214)===316746?'OK':'BAD');
const e=fs.readFileSync(D+'Widget/Exit.uexp'); console.log('Exit float@1037', e.readFloatLE(1037));
const r=fs.readFileSync(D+'PlayerList/WBP_PlayerRow.uexp'); console.log('row jumps@22896/23373', r.readUInt32LE(22896), r.readUInt32LE(23373), (r.readUInt32LE(22896)===9099&&r.readUInt32LE(23373)===9061)?'OK':'BAD');
const m=fs.readFileSync(D+'Widget/menu.uexp'); console.log('menu case0 var@688150', m.readUInt32LE(688150), m.readUInt32LE(688150)===0?'OK':'BAD');
const lc=fs.readFileSync(D+'BP_manbo_LC.uexp');
const lg=[[283,23516,8061],[371,29323,12284],[373,29405,12346],[377,29597,12478],[381,29791,12620]];
let lo=0; for(const [si,raw,exp] of lg){ if(lc[raw]===7&&lc.readUInt32LE(raw+1)===exp) lo++; else console.log('LC BAD',si,raw,lc[raw],lc.readUInt32LE(raw+1),exp); }
console.log('LC gates ok', lo+'/'+lg.length);
console.log('LC 检测 IntConst@35850', lc.readUInt32LE(35850), lc.readUInt32LE(35850)===17180?'OK':'BAD');
console.log('LC OnFailure_C31A IntConst@36427', lc.readUInt32LE(36427), lc.readUInt32LE(36427)===17180?'OK':'BAD');
for(const rel of ['BP_manbo_LC.uexp','BP_manbo_LC.uasset','Widget/HUD.uexp','Widget/HUD.uasset','Widget/menu.uexp','Widget/menu.uasset','Widget/Exit.uexp','Widget/Exit.uasset','PlayerList/WBP_PlayerRow.uexp','PlayerList/WBP_PlayerRow.uasset']) console.log('md5',rel, fs.statSync(D+rel).size, crypto.createHash('md5').update(fs.readFileSync(D+rel)).digest('hex'));
