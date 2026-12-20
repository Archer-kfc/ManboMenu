import fs from 'node:fs';
import crypto from 'node:crypto';

const PAK = process.env.PAK_SRC || 'D:/Mod/ManboMenu_P.pak';
const DST = process.env.PAK_DST || 'D:/Mod/build/ManboMenu_P_paid_whitelisted.pak';
const FALLBACK = process.env.EXTRACT || 'D:/Mod/extracted_paid';
const FS = 221;
const buf = fs.readFileSync(PAK);
const footStart = buf.length - FS;
const f = buf.subarray(footStart);
const indexOffset = Number(f.readBigUInt64LE(25));
const indexSize = Number(f.readBigUInt64LE(33));
const idx = buf.subarray(indexOffset, indexOffset + indexSize);
// clone whole file; index bytes live at indexOffset inside it
const out = Buffer.from(buf);

function rfs(b,pos){const len=b.readInt32LE(pos);pos+=4;if(len===0)return["",pos];if(len>0)return[b.subarray(pos,pos+len-1).toString('latin1'),pos+len];const n=-len;return[b.subarray(pos,pos+n*2-2).toString('utf16le'),pos+n*2];}
let p=0, mp; [mp,p]=rfs(idx,p);
const nEnt=idx.readUInt32LE(p); p+=4; p+=8;
if(idx.readUInt32LE(p)){p+=4;p+=36;}else p+=4;
let fdi=null;
if(idx.readUInt32LE(p)){p+=4;fdi={off:Number(idx.readBigUInt64LE(p)),size:Number(idx.readBigUInt64LE(p+8))};p+=36;}else p+=4;
const encSize=idx.readUInt32LE(p); p+=4; const encStart=p;
const fdiBuf=buf.subarray(fdi.off,fdi.off+fdi.size);
let q=0; const dc=fdiBuf.readUInt32LE(q); q+=4; const files=[];
for(let i=0;i<dc;i++){let dn;[dn,q]=rfs(fdiBuf,q);const fc=fdiBuf.readUInt32LE(q);q+=4;for(let j=0;j<fc;j++){let fn;[fn,q]=rfs(fdiBuf,q);files.push({dir:dn,name:fn,encOffset:fdiBuf.readInt32LE(q)});q+=4;}}

function recLen(bits, pos){
  let L=4; let pos2=pos+4;
  const bs=bits&0x3f; if(bs===0x3f){L+=4;pos2+=4;}
  L += (bits&(1<<31))?4:8;
  L += (bits&(1<<30))?4:8;
  const slot=(bits>>23)&0x3f;
  if(slot!==0) L += (bits&(1<<29))?4:8;
  return L;
}

const PATCHDIR = process.argv[2] || 'D:/Mod/build/paid_patch';
const DSTOVERRIDE = process.argv[3];
const targets = ['Widget/HUD.uexp','Widget/menu.uexp','BP_manbo_LC.uexp','Widget/Exit.uexp','BP_manbo_LC.uasset','Widget/HUD.uasset','Widget/menu.uasset','Widget/Exit.uasset','PlayerList/WBP_PlayerRow.uexp','PlayerList/WBP_PlayerRow.uasset']
  .map(rel => [rel, fs.existsSync(PATCHDIR + '/' + rel) ? PATCHDIR + '/' + rel : FALLBACK + '/' + rel]);
const hdrTemplate = fs.readFileSync('D:/Mod/FreeManboMenu_P.pak').subarray(32768, 32768+53);
let cursor = (buf.length + 15) & ~15;
const appended = [];
const report = [];
for (const [rel, src] of targets){
  const fe = files.find(x => (x.dir.replace(/^\/+/,'') + x.name) === rel);
  if(!fe) throw new Error('entry not found '+rel);
  const recPos = indexOffset + encStart + fe.encOffset;
  const bits = out.readUInt32LE(recPos);
  const L = recLen(bits, recPos);
  const slot = (bits>>23)&0x3f;
  const data = fs.readFileSync(src);
  const hdr = Buffer.from(hdrTemplate);
  hdr.writeBigUInt64LE(BigInt(data.length), 8);
  hdr.writeBigUInt64LE(BigInt(data.length), 16);
  hdr.writeUInt32LE(0, 24);
  crypto.createHash('sha1').update(data).digest().copy(hdr, 28);
  appended.push(Buffer.concat([hdr, data]));
  const newOffset = cursor;
  cursor = (cursor + hdr.length + data.length + 15) & ~15;
  // choose bits by record length
  let newBits;
  if (L === 20) newBits = ((1<<30) | 0x3f) >>> 0;
  else if (L === 24) newBits = (0x3f) >>> 0;
  else if (L === 16) newBits = ((1<<31)|(1<<30)|0x3f) >>> 0;
  else throw new Error('unexpected record len '+L+' for '+rel);
  out.writeUInt32LE(newBits, recPos);
  let wp = recPos + 4;
  out.writeUInt32LE(0, wp); wp += 4;
  if (newBits & (1<<31)) { out.writeUInt32LE(newOffset, wp); wp += 4; } else { out.writeBigUInt64LE(BigInt(newOffset), wp); wp += 8; }
  if (newBits & (1<<30)) { out.writeUInt32LE(data.length, wp); wp += 4; } else { out.writeBigUInt64LE(BigInt(data.length), wp); wp += 8; }
  if (wp - recPos !== L) throw new Error('record write mismatch');
  report.push({rel, oldBits:'0x'+bits.toString(16), slot:slot, recLen:L, newBits:'0x'+newBits.toString(16), newOffset, len:data.length});
}

const parts = [out, Buffer.alloc(((buf.length+15)&~15) - buf.length, 0)];
let at = (buf.length + 15) & ~15;
const blobs = [];
for (const blob of appended){ blobs.push(blob); }
// rebuild sequentially with alignment padding between
const seq = [];
let pos = at;
for (const blob of appended){ seq.push({off:pos, blob}); pos = (pos + blob.length + 15) & ~15; }
const tail = Buffer.concat([Buffer.from(f), Buffer.alloc(0)]);
const newFooter = Buffer.from(f);
const idxAfter = out.subarray(indexOffset, indexOffset+indexSize);
crypto.createHash('sha1').update(idxAfter).digest().copy(newFooter, 41);
newFooter.writeBigUInt64LE(BigInt(indexOffset), 25);
newFooter.writeBigUInt64LE(BigInt(indexSize), 33);

// assemble
const chunks = [out, Buffer.alloc(at - out.length, 0)];
let cur = at;
for (let i=0;i<seq.length;i++){
  const s = seq[i];
  if (s.off > cur){ chunks.push(Buffer.alloc(s.off-cur,0)); cur = s.off; }
  chunks.push(s.blob); cur += s.blob.length;
}
chunks.push(newFooter);
const final = Buffer.concat(chunks);
fs.writeFileSync(DST, final);
console.log(JSON.stringify({pak:PAK, srcSize:buf.length, dstSize:final.length, entries:nEnt, indexOffset, indexSize, report}, null, 1));
