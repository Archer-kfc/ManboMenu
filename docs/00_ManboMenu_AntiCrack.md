# ManboMenu（曼波多人房助手）防破解机制拆解与通用破解复现

> 对象：Escape the Backrooms 逻辑模组 ManboMenu（品才 / MahiroFox）
> 样本：`ManboMenu_1218.pak`（1,035,269 B）与 `ManboMenu_1219.pak`（1,058,337 B，2026-12-19 17:58）
> 适用：UE 4.27 蓝图逻辑模组（Content/Paks/LogicMods/*.pak）
> 本文所有数字均取自 1218/1219 两版实测；新版偏移会变，方法不变。

---

## 0. 一句话结论

这套「防破解」全部跑在客户端、全部是蓝图字节码里的普通比较与跳转，没有签名校验、没有服务端判定、没有加密。把几处 `IFNOT` 的跳转目标改成「下一句」，再打掉两个「失败回调」和一个「定时看门狗」，整套门槛就没了。真正花时间的不是破解，是**定位**。

---

## 1. 样本结构与字节码基础

pak 解包后是标准 UE 资产对（`.uasset` 元数据 + `.uexp` 数据）。1219 共 119 个文件。

| 文件 | 作用 | 关键内容 |
|---|---|---|
| `Widget/HUD.uasset/.uexp` | 主 HUD 逻辑 | `ExecuteUbergraph_HUD` 8836 stmts（1218：8516） |
| `Widget/menu.uasset/.uexp` | 菜单面板 | `ExecuteUbergraph_menu` 6099 stmts（1218：6122）；另有「白名单文字」导出（96 stmts） |
| `Widget/Exit.uasset/.uexp` | 退出遮罩控件 | `Delay(self, 5.0)` → LaunchURL×2 → `QuitGame` |
| `BP_manbo_LC.uasset/.uexp` | 付费加载器 | `ExecuteUbergraph_BP_manbo_LC` 555 stmts（1218：547），另含定时器导出「检测」 |
| `PlayerList/WBP_PlayerRow.uasset/.uexp` | 玩家列表行 | 决定名字颜色/皇冠的跳转（343 stmts） |

**导出 stub**：每个蓝图函数导出在 `.uexp` 末尾都有一个 `EX_LocalFinalFunction`，操作数是「要跳到 ubergraph 的哪条语句」的 in-memory 地址（字节 `1d <u32>`，即 IntConst）。把这里的值改成 ubergraph 里某条 `EX_Return` 的地址，整个回调就等于 `return`。

---

## 2. 工具链与「两个坐标空间」（新手必踩的坑）

### 2.1 工具

- 解包：`pak_extract4.mjs <pak> <outdir>`（按 pak 索引取条目，Oodle 压缩用 krakcli 解）。
- 反编译：UAssetAPI 内核的 `uapcli`（.NET）：
  - `dotnet uapcli.dll <uasset> <out.json>`：全量 JSON（各 export 的语句数组）。
  - `dotnet uapcli.dll --offsets <uasset> <FunctionName>`：打印 `idx / startAddr / len / opcode` —— **in-memory 地址表**。
  - `dotnet uapcli.dll --bcbin <uasset> <FunctionName> <out.bin>`：输出序列化字节码 `.bin` 与 `.tsv`（每行 `i / off / size / type`）。
- 重打包：`rebuild_paid.mjs <patchDir> <dstPak>`（env `PAK_SRC / PAK_DST / EXTRACT`），只覆盖 10 个目标文件后重压。
- 辅助：`bcstart.mjs <json> <tsv> <uexp>` 暴力求 `bcStart`：找使全部语句的 `bcStart+tsvOff[i]+i` 恰好落在对应 opcode 上的初值（0 误读）。

### 2.2 坐标空间

| 来源 | 空间 | 用途 |
|---|---|---|
| JSON 的 `CodeOffset / PushingAddress`；`--offsets` 的 `startAddr` | **in-memory 地址** | 写进 `EX_Jump / EX_JumpIfNot` 的操作数（跳转目标） |
| `--bcbin` 的 `.tsv` `off` | **序列化偏移** | 只用来算文件偏移：`raw = bcStart + tsvOff[i] + i` |

补丁修改文件用第二套（`raw+1` 是 u32 操作数），写进去的值用第一套。

### 2.3 可达性分析

要判断「这条 trap 到底会不会被执行」，手画流程图不够，写个小解释器更快：
- 指令语义：`PUSH` 把目标压执行流栈并继续下一条；`POP` 弹栈跳转；`POPIFNOT` 条件假时弹栈跳转；`JumpIfNot` 两支都走；`Delay` 按 `SkipOffsetConst` 建边。
- 从入口 BFS，看 trap 块（`Create Exit_C … Delay 5 … QuitGame`）和 `EX_Return` 是否可达。LC 侧还可以做带栈的符号 VM。

---

## 3. 防护体系（四层 + 三条退出链）

### 3.1 白名单循环（判断「你是不是付费用户」）

`CreateSteamIDFromString` × 33 → `SETARR` 到数组 → `Array_Length` → `Less` → 循环里 `Array_Get` 与 `GetLocalSteamIDFromSteam()` 比 `EqualEqual_UNetIDUnetID` → 相等则 `白名单用户 := true`。

1219 里这个循环被挪到了最前面（stmt 30-107），1218 里在 stmt 458-534（好友校验之后）。`白名单用户` 在 HUD 内一共只有 10 处引用：1 处赋值 + 9 个门（`IFNOT 白名单用户 → 某功能分支/授权分支`）。

门（1219）：stmt 117 / 372 / 402 / 569 / 742 / 989 / 999 / 1062 / 8225。
处理：全部改成「下一条语句地址」= 恒走 false 分支（等价于恒 true 放行），从此功能与这个 flag 无关。

### 3.2 好友校验（两处，失败 → 5 秒退出陷阱）

**第一处（HUD 循环）**：`GetAndStoreFriendsList` 成功回调里遍历好友，用 `EqualEqual_StriStri` 找作者号昵称 **「诗歌剧小曼波」**；找不到 → `IFNOT var[cs]` 跳 trap 块：
`PUSH → Create Exit_C → AddToViewport(0) → POP → Delay(self, 5.0) → 关卡名判定 → QuitGame`。
（1218：stmt 425 → 12454；1219：stmt 1726 → 48820。）

**第二处（Construct 尾部二次校验）**：`cs2 == 76561199527025182` 且 `GetSteamPersonaName == 诗歌剧小曼波` 且 `persona(76561199527025182) == 诗歌剧小曼波`，任一不满足 → 同样跳 trap（1218：stmt 6787/6791/6795 → 12454；1219：7069/7073/7077 → 48820）。

为什么这层最阴：**普通付费用户（不是作者好友）也原生 `白名单用户 = false`**，因为白名单循环在好友校验之后才可达。所以看日志 `wl=false` 不代表补丁出错。

### 3.3 反泄露 persona 校验

付费 LC 用 `GetSteamPersonaName` 反查泄露号（`76561199527025182`）是否还叫「诗歌剧小曼波」。离线 / Steam 查询失败会返回空串 → 校验假 → 弹 Exit_C。这就是「离线也退出」的来源。

### 3.4 三条「5 秒退出」链

1. **Exit 控件**：`Delay(self, 5.0)` → `LaunchURL` 作者主页 ×2 → `QuitGame`。`Exit.uexp` 的 float32 `5.0` 在偏移 1037，改成 `1e9` 即整条链失效（版本更新只要 Exit 文件没改就一直有效）。
2. **HUD trap**：`Delay 5.0` 之后做关卡名判定：只在 `MainMenuMap` / `Lobby` / `splashscreenmap` 不退出，其他关卡 → `QuitGame`。→ 大厅待着没事、进关卡 5 秒后干净退出，无崩溃无红字。
3. **付费 LC「检测」看门狗（每 5 秒）**：LC 的定时器导出「检测」→ `Delay(1)` → 4 连校验（sm / persona），**无论真假四个分支全都** `Create Exit_C + Delay 5 → QuitGame`；在 `JIF` 改道后（会走进正常流）就会周期性触发。

另外付费 LC 的「失败回调」`OnFailure_C31A`（好友列表查询失败）也是 `Create Exit_C`，离线/Steam 抖动就会触发 —— 所以要走完整付费包，必须同时打掉回调 stub。

---

## 4. 补丁原语（P1-P16）

| # | 原语 | 做法 | 1219 实测值（1218 值见括号） |
|---|---|---|---|
| P1 | 旧作者 ID 换自己的 ID | `76561198781680776` → 你的 SteamID64（latin1 替换） | menu 8 处、HUD 2 处、PlayerRow 1 处、LC 2 处 |
| P2 | Exit 倒计时 | `Exit.uexp` float32@1037 `5.0 → 1e9` | 未变（Exit 文件没改） |
| P4 | 更好的玩家列表：白名/皇冠 | PlayerRow 两个 `EX_Jump` 目标互换（`host.SetVisibility(0)` addr ↔ `Img_Avatar.SetColorAndOpacity` addr） | raw@22896 `9061→9099`、raw@23373 `9099→9061`（1218：22769/23246） |
| P9 | 菜单白名单文案恒显 | menu「白名单文字」的 `EX_SwitchValue` case0 局部变量索引 2→0 | u32@688150（1218：689362） |
| P10 | HUD 9 个白名单门 | `IFNOT` 目标 = 下一句 in-memory 地址 | 117→5027、372→9624、402→10356、569→15434、742→20183、989→26812、999→27041、1062→28776、8225→307563 |
| P10b | HUD 加载器门 | 让「LC 无效」分支不弹 Exit_C，直接去白名单循环 | stmt 21 raw 211556 `4846→904`（=stmt 30） |
| P13 | 好友校验 trap 跳 | `IFNOT` 目标改为通过点（下一句） | stmt 1726 raw 279292 `48820→49409`（=stmt 1727） |
| P12 | 失败回调中和 | HUD `OnFailure_5AED` 的 stub IntConst → ubergraph `EX_Return` | uexp value@650214 `48793→316746`（stmt 8834 Return） |
| P14 | LC 五个门 | `IFNOT` 改下一句 | stmt 283 raw 23516 `14165→8061`；371:29323 `12988→12284`；373:29405 `12837→12346`；377:29597 `14316→12478`；381:29791 `14467→12620` |
| P15 | LC 检测看门狗 | 「检测」export 的 stub IntConst → `EX_Return` | uexp value@35850 `16372→17180` |
| P12b | LC 失败回调 | `OnFailure_C31A` stub → `EX_Return` | uexp value@36427 `7445→17180`（12018 版：35911 `7473→16917`） |
| P11 | 坐标空间坑 | 见 §2.2 | 1218 曾把 tsv 坐标当跳转目标 → 乱跳 |

> 1218 → 1219 结构改动：HUD 8516→8836 stmts（白名单循环从 458-534 挪到 30-107）、LC 547→555（新增 463-478 好友查询段）、Row 342→343（bcStart 8687→8738）、menu 6122→6099。**每一版的 raw 都必须重算**。

---

## 5. 从零复现（可照抄）

### Step 0 环境
- Node 18+；.NET 9（`DOTNET_ROLL_FORWARD=Major`）；ue4ss + Oodle 库（krak）解 pak。
- `uapcli`（UAssetAPI）。

### Step 1 解包 + diff
```bash
node tools/pak_extract4.mjs ManboMenu_1219.pak extracted_1219
# diff 上一版 extracted_1218：文件数、大小、md5 → 改动清单
```

### Step 2 反编译
```bash
UAP="tools/uapcli/bin/Release/net9.0/uapcli.dll"
DOTNET_ROLL_FORWARD=Major dotnet $UAP extracted_1219/Widget/HUD.uasset out/1219_HUD.json
DOTNET_ROLL_FORWARD=Major dotnet $UAP extracted_1219/Widget/menu.uasset out/1219_menu.json
DOTNET_ROLL_FORWARD=Major dotnet $UAP extracted_1219/BP_manbo_LC.uasset out/1219_lc.json
DOTNET_ROLL_FORWARD=Major dotnet $UAP extracted_1219/PlayerList/WBP_PlayerRow.uasset out/1219_row.json
DOTNET_ROLL_FORWARD=Major dotnet $UAP --offsets extracted_1219/Widget/HUD.uasset ExecuteUbergraph_HUD > out/1219_hud_offsets.txt
DOTNET_ROLL_FORWARD=Major dotnet $UAP --bcbin  extracted_1219/Widget/HUD.uasset ExecuteUbergraph_HUD out/1219_hud_bc.bin
```
（`--bcbin` 会同时产生 `.tsv`；`bcstart.mjs out/1219_HUD.json out/1219_hud_bc.bin.tsv extracted_1219/Widget/HUD.uexp` 求 bcStart=210465。）

### Step 3 找「门」和「trap」
按特征搜 JSON / 字符串：
- 白名单：`CreateSteamIDFromString` 连续 30+ 次 → 后跟 `SETARR` / `Array_Length` / `EqualEqual_UNetIDUnetID`；`白名单用户` 变量引用（赋值 1 处 + 门 9 处）。
- 好友校验：`GetAndStoreFriendsList`、`EqualEqual_StriStri`、昵称字符串、泄露号 `76561199527025182`。
- 退出：`QuitGame`、`Create Exit_C`、`Delay 5.0`、`GetCurrentLevelName`、`MainMenuMap/Lobby/splashscreenmap`。
- 看门狗：LC 里 `BindDelegate` + `K2_SetTimerDelegate(delegate, 5.0, true)` 的目标导出。

### Step 4 把 stmt 换成 raw
对每条 `ISNOT/IFNOT` 的语句号 `i`：
```
raw = bcStart + tsvOff[i] + i      // 必须 b[raw] === 0x07（EX_JumpIfNot）
old 操作数 = readUInt32LE(raw+1)  // 与 JSON 的旧 CodeOffset 必须一致
写 new 操作数（= 目标语句的 in-memory startAddr）
```
导出的 stub IntConst：uexp 文件偏移 = Export.SerialOffset − uasset 大小；字节 `0x1d`，值紧跟其后 4 字节。

### Step 5 写补丁脚本
一个脚本 = 「复制目标文件到 build/paid_patchNN → 按表逐项读旧值校验（不对就 throw）→ 写新值 → 打印各文件 md5」。每项都写死「旧值必须等于 X」，防止偏移算错还静默通过。

### Step 6 重打包 + 回读校验
```bash
PAK_SRC=D:/Mod/ManboMenu_1219.pak PAK_DST=build/ManboMenu_P_v44_paidlc.pak EXTRACT=D:/Mod/extracted_1219 \
  node tools/rebuild_paid.mjs build/paid_patch44 build/ManboMenu_P_v44_paidlc.pak
node tools/pak_extract4.mjs build/ManboMenu_P_v44_paidlc.pak out/ex44   # 看 fail:[]
node tools/verify44.mjs     # 逐项读回：14 gate / ID 计数 / stub / float / jumps / switch
```

### Step 7 装机冒烟
pak 放到 `…/Content/Paks/LogicMods/`；进游戏后看 UE4SS 的 Lua 日志：`mon … exit=-1`（无退出弹窗）、菜单文案「您是白名单用户」、紫名+皇冠、按钮都在；进关卡 30 秒不退出即通过。

---

## 6. 1218 → 1219 的迁移实录（方法演示）

1219 把 HUD 白名单循环提到最前面，trap 块换成 109-116，好友校验挪到 1704-1726，二次校验挪到 7053-7077，LC 加了两段新逻辑 → 直接拿 1218 偏移写进去必定乱跳。

定位顺序（约 2 小时）：
1. `cmp1219.mjs` 找改动文件 → 确认只有 HUD/menu/LC/Row/若干新资产变了，Exit 未变（P2 直接沿用）。
2. `hud1219*.mjs`：扫 `白名单用户` 的 10 处引用 → 得 9 个门的 stmt → 用 `--offsets` 表拿下一句地址 → 用 tsv 算 raw → opcode+旧值双校验。
3. 扫 `QuitGame`/隧道：`Create Exit_C` 只在 stmt 110 与 1705 两处 → trap 只有 109-116 和 1704-1709 → 门就是 21 与 1726。
4. 二次校验：扫 `GetAndStoreFriendsList`/泄露号 → 得 7053-7077，三个 `IFNOT → 48820` 改 `→ 下一句`。
5. OnFailure：扫 exports 名 `OnFailure_5AED…` → 取 SerialOffset 减 uasset 大小 → 找 `0x1d` → 改成 Return 地址 316746。
6. LC：先找 `EX_Return`（最后 stmt 553）的 addr=17180；再找 5 个 `JIF`（sb2/sb/A/B/C）与「检测」「OnFailure_C31A」两个 stub。
7. Row：`--offsets` 找 `SetVisibility(0)` 与 `SetColorAndOpacity` 的 stmt addr → 在 JSON 里找所有 GOTO 到这两个 addr 的 `EX_Jump` → 取两个操作数的 raw → 互换。
8. menu：找「白名单文字」export → `--bcbin` 得 tsv → `bcstart` → 找 `EX_SwitchValue` 的 CaseTerm var index → 2→0。

---

## 7. 为什么这套防护「拦不住」

- 全部判断在客户端蓝图字节码里：没有代码签名，没有完整性校验，没有服务器裁决。
- 「防破解」实际依赖的是**误导**（Delay 5、无红字、干净退出，让玩家以为是自己网络/游戏问题）与**门槛成本**（偏移每版变、无文档）。
- 只要有人把「白名单用户」这个布尔量相关控制流全部中和，所有功能就与「你是不是付费用户」脱钩；退出的三条链各自都是一处可改的数据。
- 作者能做的只有：每版改结构（1219 已改）、继续加检查点、或把泄露者拉黑。

---

## 附录 A：1219 直接可用补丁清单（v44）

HUD 14 个 `EX_JumpIfNot`（opcode 0x07 @raw，u32@raw+1）：
```
21   211556  4846→904
117  217482  6528→5027
372  223451  9715→9624
402  224423  10433→10356
569  231473  15511→15434
742  238262  20726→20183
989  247427  26889→26812
999  247748  27118→27041
1062 250243  29319→28776
8225 624850  307568→307563
1726 279292  48820→49409
7069 579680  48820→275181
7073 579872  48820→275313
7077 580066  48820→275455
```
HUD `OnFailure_5AED` stub：`0x1d`@uexp 650213，值 48793→316746。
LC 5 门：`283:23516 14165→8061`、`371:29323 12988→12284`、`373:29405 12837→12346`、`377:29597 14316→12478`、`381:29791 14467→12620`；
LC「检测」stub `0x1d`@35849 16372→17180；LC `OnFailure_C31A` stub `0x1d`@36426 7445→17180。
Row：u32@22896 9061→9099、u32@23373 9099→9061。
menu：u32@688150 2→0。
Exit：float@1037 5.0→1e9。
ID 替换：`76561198781680776` → 你的 SteamID64（menu 8 / HUD 2 / Row 1 / LC 2）。

## 附录 B：验证要点

- `verify44.mjs` 读回：HUD 14 gate 全对、4 个文件 ID 计数（旧 0 / 新 N）、HUD stub 316746、Exit 1e9、Row 9099/9061、menu 0、LC 5 gate + 2 stub。
- 冒烟指标：Lua 日志 `mon … exit=-1` 连续数百条、无 `EXIT swept`、菜单第 12 页正常、紫名+皇冠、进关卡 30 秒+ 不退出。
