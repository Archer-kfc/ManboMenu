#!/usr/bin/env node
// gen_my_pak.mjs —— 把成品 pak 里的 SteamID 换成你自己的，生成个人版 pak（纯字节替换，秒出，字节数不变）
//
// 用法:
//   node tools/gen_my_pak.mjs <你的SteamID64> [basePak] [outPak]
// 例:
//   node tools/gen_my_pak.mjs 76561190000000001
//   node tools/gen_my_pak.mjs 76561190000000001 D:/Mod/build/ManboMenu_P_v44_neutral.pak D:/Mod/my.pak
//
// 环境变量:
//   OLD_ID   要被替换掉的旧 ID。默认 76561198781680776（中性包里的作者白名单 ID）；
//            若 base 是别人做好的个人包（里面已经是他的 ID），把 OLD_ID 设成那个 ID。
//   BASE_PAK 默认 basePak（D:/Mod/build/ManboMenu_P_v44_neutral.pak）
//
// 原理：成品 pak 里这 10 个被改过的资产是未压缩存放的，ID 字符串直接以 ASCII 出现
// 共 13 处（menu 8 / PlayerRow 1 / HUD 2 / LC 2），长度都是 17 字节，原地替换即可，
// 不需要解包、重打包，输出字节数与 base 完全一致。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ME = (process.argv[2] || '').trim();
if (!/^7656119\d{10}$/.test(ME)) {
  console.error('用法: node tools/gen_my_pak.mjs <17位SteamID64> [basePak] [outPak]');
  process.exit(1);
}
const OLD = process.env.OLD_ID || '76561198781680776';
if (OLD === ME) { console.error('你的 ID 和旧 ID 相同，无需替换'); process.exit(1); }
if (OLD.length !== 17) { console.error('OLD_ID 必须是 17 位 SteamID64'); process.exit(1); }

const BASE = process.argv[3] || process.env.BASE_PAK || 'D:/Mod/build/ManboMenu_P_v44_neutral.pak';
const OUT  = process.argv[4] || path.join(path.dirname(BASE), 'ManboMenu_P_v44_' + ME + '.pak');
if (!fs.existsSync(BASE)) { console.error('basePak 不存在: ' + BASE); process.exit(1); }

const EXPECT_TOTAL = 13;          // menu 8 + PlayerRow 1 + HUD 2 + LC 2
const buf = fs.readFileSync(BASE);
let n = 0, i = buf.indexOf(OLD);
if (i < 0) {
  console.error('在 base pak 里没找到 ' + OLD);
  console.error('若 base 是别人做好的个人包，请用  OLD_ID=<他的ID>  再跑一次');
  process.exit(2);
}
while (i >= 0) { buf.write(ME, i, 'latin1'); n++; i = buf.indexOf(OLD, i + 1); }
if (n !== EXPECT_TOTAL) {
  console.error('替换处数 = ' + n + '，预期 ' + EXPECT_TOTAL + '：base 可能不是 v44 结构，未写出文件');
  process.exit(3);
}
fs.writeFileSync(OUT, buf);

// 回读校验
const rb = fs.readFileSync(OUT);
let mine = 0, k = rb.indexOf(ME); while (k >= 0) { mine++; k = rb.indexOf(ME, k + 1); }
const oldLeft = rb.includes(OLD) ? 1 : 0;
const md5 = crypto.createHash('md5').update(rb).digest('hex');
console.log('replaced=' + n + ' myOccurrences=' + mine + ' oldLeft=' + oldLeft);
console.log('md5=' + md5 + '  size=' + rb.length);
console.log(mine === EXPECT_TOTAL && oldLeft === 0 ? 'OK: ' + OUT : 'FAIL');
process.exit(mine === EXPECT_TOTAL && oldLeft === 0 ? 0 : 4);
