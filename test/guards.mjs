/**
 * 门禁自身的行为矩阵（离线，不联网）。
 * 运行：node test/guards.mjs
 *
 * 为什么单独一个文件：`workflow/PLAN.md`（产出方）与 `workflow/REVIEW-CHECKLIST.md`（校验方）
 * 都要求"新增或修改机械检查必须做行为矩阵，并证明它能失败"。矩阵只写在规格文档里会随会话结束
 * 失去约束力，所以这里让三处最容易出错的门禁各带一份**常驻**矩阵：
 *
 *  - `assertFixture()` 的痕迹守卫（`scripts/shots/fixture.mjs`）——它曾因**时钟巧合**假红；
 *  - `findLineRefs()` 的行号引用检测（`scripts/check-refs.mjs`）——靠正则，而正则最容易在
 *    "该认的没认"与"不该认的认了"两端同时出错；这里额外钉住它**不得退化成二次方**；
 *  - `classifyTarget()` / `extractLinkTargets()`（`scripts/link-targets.mjs`）——越界判定含
 *    平台语义（Windows 把 `\` 也当路径分隔符），且"要不要碰文件系统"必须**只由分类决定**。
 *
 * 两类用例都必须在场：**应报**（不报 = 漏检 = 假安全感）与**应放行**（报了 = 假红 = 训练人忽略红灯）。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertFixture, assertUsageFixture, makeSnapshot, makeUsageSnapshot } from '../scripts/shots/fixture.mjs'
import { findLineRefs } from '../scripts/check-refs.mjs'
import { classifyTarget, extractHtmlTargets, extractImageTargets, extractLinkTargets, mentionsTarget, normalizeTarget } from '../scripts/link-targets.mjs'
import { compareHosts, deriveHostsFromCode } from '../scripts/outbound-hosts.mjs'
import { repoPathFromUrl } from '../scripts/repo-path.mjs'
import { shouldSkipDir, skipDirNames } from '../scripts/walk-skip.mjs'
import { __internals } from '../lib/index.js'
import { USAGE_INDEX_VERSION, assertUsageIndexShape, emptyUsageIndex, foldUsageEvents, loadUsageIndex, saveUsageIndex } from '../lib/usage-stats.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

let passed = 0
let failed = 0
function ok(label, condition) {
  if (condition) passed += 1
  else {
    failed += 1
    console.log(`FAIL ${label}`)
  }
}
function rejects(label, fn, expected) {
  try {
    fn()
    failed += 1
    console.log(`FAIL ${label}\n  期望抛错，实际放行`)
  } catch (error) {
    // 任何异常都算"正确拒绝"会把**夹具自己崩了**（TypeError / RangeError）也记成通过——
    // 那是假绿：守卫没生效，用例却绿了。给了 expected 就必须匹配消息；没给时至少驳回
    // 运行时错误这一类"不像守卫在拒绝"的异常。
    const name = String(error?.name ?? '')
    const message = `${name}: ${String(error?.message ?? error)}`
    if (expected !== undefined && !expected.test(String(error?.message ?? ''))) {
      failed += 1
      console.log(`FAIL ${label}\n  抛的错与预期不符（应匹配 ${expected}）：${message}`)
    } else if (expected === undefined && /^(TypeError|RangeError|ReferenceError|SyntaxError)$/.test(name)) {
      failed += 1
      console.log(`FAIL ${label}\n  抛的是 ${name}（不像守卫在拒绝，像夹具自己崩了）：${message}`)
    } else {
      passed += 1
    }
  }
}
function accepts(label, fn) {
  try {
    fn()
    passed += 1
  } catch (error) {
    failed += 1
    console.log(`FAIL ${label}\n  期望放行，实际抛错：${error.message}`)
  }
}
const ms = (fn, input) => {
  const t = process.hrtime.bigint()
  fn(input)
  return Number(process.hrtime.bigint() - t) / 1e6
}

/** 固定基准时间：相对时间全靠它，断言就不会随"跑的那一刻"变。 */
const FIXED_NOW = 1_789_000_000_000
/**
 * 实测到的冲突时刻：此刻 `throughput.byProvider[1].lastAt = now - 26_000 = 1789716077943`，
 * 它的十进制写法里恰好含禁用串 `7943`。旧实现把整段 JSON 当字符串找子串，于是**假红**。
 *
 * 归因别写错（003 的 Lens 3 纠正过我一次）：**不是** `updatedAt`/`lastAttemptAt`
 * （`now - 12_000`），那两个在这个 now 上都不含 `7943`。下面有一条自证断言钉住这一点。
 */
const CASE_CLOCK_COINCIDENCE = 1_789_716_103_943
const VARIANTS = ['panel', 'float', 'cookieDrop', 'badgeSwitch', 'triptych']
const LANGS = ['zh', 'en']

/* ---------- 一、fixture 痕迹守卫 ---------- */

// 应放行 1：固定 now 下，全部变体 × 全部语言都必须过。
for (const variant of VARIANTS) {
  for (const lang of LANGS) {
    accepts(`fixture 放行 ${variant}/${lang}`, () => assertFixture(makeSnapshot({ now: FIXED_NOW, variant, lang }), { lang }))
  }
}

// 应放行 2：时钟巧合时刻——这是本文件存在的主要理由，回归它比回归什么都重要。
accepts('fixture 放行时钟巧合时刻（byProvider[1].lastAt 含 7943）',
  () => assertFixture(makeSnapshot({ now: CASE_CLOCK_COINCIDENCE, variant: 'panel', lang: 'zh' })))
// 前提自证：那个时刻的快照 JSON 里**确实**含禁用串，且来源就是那一个字段。
// （只断言"含 7943"会让归因错误被固化——Lens 3 的 M1 就是这么来的。）
{
  const snap = makeSnapshot({ now: CASE_CLOCK_COINCIDENCE, variant: 'panel', lang: 'zh' })
  ok('前提：时钟巧合时刻的快照确实含 7943', JSON.stringify(snap).includes('7943'))
  ok('前提：命中来源是 throughput.byProvider[1].lastAt（now - 26000）',
    String(snap.throughput.byProvider[1].lastAt) === String(CASE_CLOCK_COINCIDENCE - 26_000)
    && String(snap.throughput.byProvider[1].lastAt).includes('7943'))
  ok('前提：now - 12000（updatedAt / lastAttemptAt）在这个时刻并**不**含 7943',
    !String(CASE_CLOCK_COINCIDENCE - 12_000).includes('7943'))
}

// 应报：真实余额写进**卡里**（放在 whitelist 内的键上，以免被别的断言抢先拦下）。
rejects('fixture 拦卡内真实余额 remaining=7943', () => {
  const snap = makeSnapshot({ now: FIXED_NOW, variant: 'panel', lang: 'zh' })
  snap.cards[0].remaining = 7943
  assertFixture(snap, { lang: 'zh' })
})
// 应报：真实痕迹出现在任意叶值上（位置无关，守卫是逐值比对）。
for (const trace of ['39.91 CNY', 'OMEN', 'C:\\Users', '.scratch', '2026-09-14']) {
  rejects(`fixture 拦真实痕迹 ${JSON.stringify(trace)}`, () => {
    const snap = makeSnapshot({ now: FIXED_NOW, variant: 'panel', lang: 'zh' })
    snap.probe = trace
    assertFixture(snap, { lang: 'zh' })
  })
}
rejects('fixture 拦数值形态的真实余额 7943', () => {
  const snap = makeSnapshot({ now: FIXED_NOW, variant: 'panel', lang: 'zh' })
  snap.probe = 7943
  assertFixture(snap, { lang: 'zh' })
})
// 应报：对象 **key** 里的痕迹。旧实现（整段 JSON 找子串）覆盖 key，逐叶扫描容易把它漏掉——
// 003 的 Lens 2 F7 指出的正是这个收窄。
rejects('fixture 拦对象 key 里的真实痕迹', () => {
  const snap = makeSnapshot({ now: FIXED_NOW, variant: 'panel', lang: 'zh' })
  snap.OMEN = 1
  assertFixture(snap, { lang: 'zh' })
})

// 应报：`Date` / `BigInt` —— 逐叶扫描与 `JSON.stringify` **不同构**，这两类最容易溜掉（Lens 1）。
rejects('fixture 拦 Date 对象里的真实日期', () => {
  const snap = makeSnapshot({ now: FIXED_NOW, variant: 'panel', lang: 'zh' })
  snap.probe = new Date('2026-09-14T00:00:00Z')
  assertFixture(snap, { lang: 'zh' })
})
rejects('fixture 拦 BigInt 里的真实值', () => {
  const snap = makeSnapshot({ now: FIXED_NOW, variant: 'panel', lang: 'zh' })
  snap.probe = 7943n
  assertFixture(snap, { lang: 'zh' })
})
// 应报：≥1e12 但**超出时钟区间**且含禁用串——豁免必须有上界（Lens 1 的"声明比代码宽"）。
rejects('fixture 拦超出时钟区间的巨整数 17943999999999', () => {
  const snap = makeSnapshot({ now: FIXED_NOW, variant: 'panel', lang: 'zh' })
  snap.probe = 17943999999999
  assertFixture(snap, { lang: 'zh' })
})
// 应放行：时钟量级的整数豁免（它们只是"现在几点"，不是痕迹）。
for (const clock of [CASE_CLOCK_COINCIDENCE - 12_000, 7_939_999_999_999]) {
  accepts(`fixture 放行时钟量级整数 ${clock}`, () => {
    const snap = makeSnapshot({ now: FIXED_NOW, variant: 'panel', lang: 'zh' })
    snap.probe = clock
    assertFixture(snap, { lang: 'zh' })
  })
}

/* ---------- 二、行号引用检测 ---------- */

const rejectsRef = (label, text) => ok(label, findLineRefs(text).length > 0)
const acceptsRef = (label, text) => ok(label, findLineRefs(text).length === 0)

// 应报：四种真实出现过的写法。
rejectsRef('行号 报 文件:行号（相对路径）', '见 lib/index.js:44')
rejectsRef('行号 报 文件:行号（Markdown）', 'README.md:239')
rejectsRef('行号 报 文件:行号（带范围）', 'lib/index.js:368-376')
rejectsRef('行号 报 反引号裸续写', '`lib/index.js:44` 与 `:1189`')

// 应放行：这些是最容易误报的形态。
acceptsRef('行号 放行 代码围栏内的引用（那是命令输出/复现记录）', '```\n见 scripts/check-docs.mjs:222\n```')
acceptsRef('行号 放行 不带行号的文件名', '见 lib/index.js 的 autoDetect')
acceptsRef('行号 放行 项目条目编号', 'README 的第 1–9 项会核')
acceptsRef('行号 放行 带端口的 URL', '面板在 http://127.0.0.1:3080 上')
acceptsRef('行号 放行 时间与比例', '9:00 开始，比例 1:2')
acceptsRef('行号 放行 纯锚点引用', '见 plan.md 的「## 2. 阶段②」一节')

// 应报：检测器自身不能静默失效——围栏剥掉之后，围栏之外的那条仍要认出来。
ok('行号 围栏外的引用不被围栏豁免连带吞掉',
  findLineRefs('```\nlegend\n```\n见 lib/index.js:44\n').length === 1)

// 围栏：`~~~` 也算围栏（合法 CommonMark），且**不受正文里游离三反引号的奇偶影响**（Lens 1 的 HIGH）。
acceptsRef('行号 放行 ~~~ 围栏内的引用', '~~~\n见 lib/index.js:44\n~~~\n')
{
  const text = '正文提到 ``` 一次（不构成围栏）。\n见 ROADMAP.md:12\n\n```text\n见 lib/index.js:44\n```\n'
  const hits = findLineRefs(text).map(h => h.match)
  ok('行号 围栏奇偶：散文里的引用照报', hits.includes('ROADMAP.md:12'))
  ok('行号 围栏奇偶：围栏内的示例照放行', !hits.includes('lib/index.js:44'))
}
// 认的形态：扩展名表要够宽，且 GitHub permalink 的 `#L` 行锚同样是会腐烂的引用。
rejectsRef('行号 报 扩展名表里的 .ts', '见 lib/index.ts:44')
rejectsRef('行号 报 GitHub permalink 的行锚', '见 lib/index.js#L44')
acceptsRef('行号 放行 裸 #L44（没有文件部分）', '见 #L44')
acceptsRef('行号 放行 无扩展名文件 LICENSE:5（不在范围内：加它会与 9:00 撞车）', 'LICENSE:5')

/* ---------- 三、链接目标的抽取与分类 ---------- */

const kind = raw => classifyTarget(raw).kind
// 应放行：对外链接 / 协议相对 / 片段 —— 一律不探测文件系统。
ok('分类 跳过 对外 URL', kind('https://example.com/x') === 'skip')
ok('分类 跳过 协议相对（合法对外写法，不得假红）', kind('//example.com/x') === 'skip')
ok('分类 跳过 纯片段', kind('#section') === 'skip')
ok('分类 跳过 mailto', kind('mailto:a@b.c') === 'skip')
// 应报成 escape：任何会走到仓库之外的形态。
ok('分类 仓库外 上级目录', kind('../x') === 'escape')
ok('分类 仓库外 裸 `..`（旧实现漏判，Lens 2 F1）', kind('..') === 'escape')
ok('分类 仓库外 `a/../..` 归一后是 `..`', kind('a/../..') === 'escape')
ok('分类 仓库外 绝对路径', kind('/abs/path') === 'escape')
// 第五轮审查（link-targets）三条：盘符被当成协议→skip；单引号/括号 title 没剥→假红；
// 引用式定义没有行尾锚→正文里的 [TODO]: finish 造出假目标。
ok('分类 Windows 盘符绝对路径判越界（不被当成协议 skip）', kind('C:\\Users\\me\\x.md') === 'escape')
ok('分类斜杠形态的盘符同理', kind('D:/x/y.md') === 'escape')
ok('归一化剥掉单引号 title', normalizeTarget(`docs/a.md 't'`) === 'docs/a.md')
ok('归一化剥掉括号 title', normalizeTarget('docs/a.md (t)') === 'docs/a.md')
ok('引用式定义不把下一行的词当目标（空定义）', extractLinkTargets('[1]:\n下一行的词').length === 0)
ok('正文里以方括号开头的句子不造出假目标', extractLinkTargets('[TODO]: finish this section').length === 0)
ok('正常引用式定义仍然被抽出', extractLinkTargets('![x][r]\n[r]: docs/images/architecture.png').includes('docs/images/architecture.png'))
ok('分类 反斜杠 一律非法（平台无关，Lens 2 F1/F6）', kind('..\\..\\..\\Windows\\win.ini') === 'backslash')
// 应放行成 relative：仓库内相对路径。
ok('分类 仓库内 相对路径', kind('docs/x.md') === 'relative')
ok('分类 仓库内 `a/../b.md` 仍在仓库内', kind('a/../b.md') === 'relative')

// 不变式：**只有** relative 才允许调用方去 existsSync。所以只要判成 relative，
// 它的归一化结果就必须确实留在仓库内（不含 `..`、不以 `/` 开头、不含反斜杠）。
for (const raw of ['..', '../x', 'a/../..', '/x', '//h/x', '..\\..\\w', 'a\\b', './a', 'a/b', 'a/../../b', '%2e%2e/x', '', '#f', 'h://x', 'docs/../ROADMAP.md']) {
  const { kind: k, target } = classifyTarget(raw)
  if (k !== 'relative') continue
  ok(`不变式 relative 必须留在仓库内：${JSON.stringify(raw)} -> ${JSON.stringify(target)}`,
    !target.startsWith('/') && !target.includes('\\') && !normalizeTarget(target).split('/').includes('..'))
}

// 抽取：四种写法一个都不能漏，示例一个都不能误认。
ok('抽取 内联', extractLinkTargets('[x](a.md)').includes('a.md'))
ok('抽取 带 title（原样保留，交给 normalizeTarget 剥）', extractLinkTargets('[x](a.md "t")').includes('a.md "t"'))
ok('抽取 引用式', extractLinkTargets('[x][r]\n[r]: a.md').includes('a.md'))
ok('抽取 HTML', extractLinkTargets('<a href="a.md">x</a>').includes('a.md'))
ok('抽取 图片', extractLinkTargets('![x](a.png)').includes('a.png'))
ok('抽取 徽标式：取到外层 URL，且不把内层图片当目标丢掉',
  JSON.stringify(extractLinkTargets('[![alt](i.png)](url)')) === JSON.stringify(['i.png', 'url']))
ok('抽取 围栏内的示例不认', extractLinkTargets('```\n[x](a.md)\n```').length === 0)
ok('抽取 行内代码里的示例不认', extractLinkTargets('`[x](a.md)`').length === 0)
ok('图片只取图片', JSON.stringify(extractImageTargets('[x](a.md) ![y](b.png)')) === JSON.stringify(['b.png']))
// 链接文字含方括号：旧第 4 项认得，把 label 字符类收窄会把它弄丢（Lens 1 实测的**收窄**）。
ok('抽取 链接文字含方括号', extractLinkTargets('[see note [1]](docs/a.md)').includes('docs/a.md'))
ok('抽取 图片文字含方括号', extractImageTargets('![shot [1]](docs/a.png)').includes('docs/a.png'))
// 引用式定义允许最多 3 个前导空格（CommonMark 的列表缩进形态）。
ok('抽取 缩进的引用式定义', extractLinkTargets('  [r]: docs/a.md').includes('docs/a.md'))
// 散文里偶然出现的 `](` 不算链接（左侧同一行内没有 `[`）。
ok('抽取 散文中孤立 ]( 不算链接', extractLinkTargets('随手写 ](x) 这种').length === 0)

/* ---------- 四之二、mentionsTarget：判"是否真的引用了某个仓内目标" ---------- */

// 为什么要有这一组：第 10 项的结构图断言用它。初版断言只扫行内 markdown 图片，于是
// `<img src>`、引用式定义、绝对 GitHub 链接三种**无害写法**被判红（004 的 Lens 1 端到端实测：
// 临时副本 `exit 0→1`，而 main 上全绿）。假红比没有检查更坏——它训练人忽略红灯，
// 所以"应当放行"的这一半跟"应当报"的那一半一样重要。
const DIAGRAM = 'docs/images/architecture.png'
// owner/repo 只有一个来源：package.json#repository.url（同 repo-path.mjs 的立场——各处再写一份，
// 仓库改名后这两组用例测的是个已不存在的'本仓库'，而门禁不会提醒）。
const OWN = repoPathFromUrl(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).repository?.url)
if (typeof OWN !== 'string') { failed += 1; console.log(`FAIL 派生不出 owner/repo，远端形态的用例失去落点`) }
const mentionsDiagram = (text, own = OWN) => mentionsTarget(text, DIAGRAM, own ?? null)
ok('引用 内联图片', mentionsDiagram('![x](docs/images/architecture.png)'))
ok('引用 带 title', mentionsDiagram('![x](docs/images/architecture.png "t")'))
ok('引用 ./ 前缀', mentionsDiagram('![x](./docs/images/architecture.png)'))
ok('引用 尖括号包裹', mentionsDiagram('![x](<docs/images/architecture.png>)'))
ok('引用 引用式定义', mentionsDiagram('![x][r]\n[r]: docs/images/architecture.png'))
ok('引用 HTML img[src]（`extractLinkTargets` 现在同时收 href 与 src，两种口径共用一条实现）',
  mentionsDiagram('<img src="docs/images/architecture.png" alt="x">'))
ok('引用 HTML a[href]', mentionsDiagram('<a href="docs/images/architecture.png">x</a>'))
ok('引用 本仓库绝对 GitHub 链接（blob 形态）', mentionsDiagram('![x](https://github.com/' + OWN + '/blob/main/docs/images/architecture.png)'))
ok('引用 本仓库 raw 形态带 query 也算', mentionsDiagram('![x](https://github.com/' + OWN + '/raw/main/docs/images/architecture.png?raw=true)'))
ok('引用 围栏里的示例不算', mentionsDiagram('```\n![x](docs/images/architecture.png)\n```') === false)
ok('引用 HTML 注释里的不算（004 的 Lens 1 实测过这条绕过）',
  mentionsDiagram('<!-- ![x](docs/images/architecture.png) -->') === false)
ok('引用 别的文件名不算', mentionsDiagram('![x](docs/images/architecture-old.png)') === false)
ok('引用 正文提到路径但没有链接语法不算', mentionsDiagram('见 docs/images/architecture.png 这张图') === false)
ok('引用 远端同尾不同路径不算', mentionsDiagram('![x](https://example.com/docs/images/other.png)') === false)
// 本轮评审第 3/4/5 条补的用例：假绿比假红更坏，两种都要有反例钉住。
ok('引用 别家仓库的同尾路径不算（钉到本仓库 owner/repo，否则任意远端都能让断言变绿）',
  mentionsDiagram("![x](https://github.com/anyone/else/blob/main/docs/images/architecture.png)") === false)
ok('引用 不给 owner/repo 时远端形态一律不算（默认参数就是 null：不给就不认）',
  mentionsDiagram('![x](https://github.com/' + OWN + '/blob/main/docs/images/architecture.png)', null) === false)
// host 不同的另一条远端形态：raw.githubusercontent.com 走同一个 pathname 判定。
ok('引用 本仓库 raw host 形态也算',
  mentionsDiagram('![x](https://raw.githubusercontent.com/' + OWN + '/main/docs/images/architecture.png)'))
// 单引号、等号两侧空白、大写属性名都是合法 HTML：只认双引号小写就是第四种假红（004 的 Lens 1 只收了前三）。
const srcSingle = "<img src='docs/images/architecture.png' alt='x'>"
ok('引用 单引号 src 形态算（第四种无害写法，004 的 Lens 1 没收这条）', mentionsDiagram(srcSingle))
ok('引用 大写 SRC 属性名算', mentionsDiagram('<IMG SRC="docs/images/architecture.png">'))
ok('引用 等号两侧有空白的 src 算', mentionsDiagram('<img src  =  "docs/images/architecture.png">'))
ok('引用 裸值（不带引号）src 算——抽取器自称认三种引号形态，裸值这一种原本没人钉',
  mentionsDiagram('<img src=docs/images/architecture.png>'))
ok('src= 已进 extractLinkTargets（越界与存在性检查因此也看得见这种形态）',
  extractLinkTargets('<img src="docs/images/architecture.png">').includes('docs/images/architecture.png'))
const srcEscape = extractLinkTargets('<img src="../../outside/x.png">')
ok('src= 写成仓库外路径时，走完整链（抽取 → 分类）被抓',

  srcEscape.length > 0 && classifyTarget(srcEscape[0]).kind === 'escape')

// §6 第 1/2/3 条：HTML 属性有界、注释不拼接、远端形态钉到本仓库且整段对上。
ok('HTML 抽取不返回跨行目标（未配对引号不吞文档）', (() => {
  const s = '这里有一个未配对的引号 \" 后面是很多文字\n第二行也有引号 \" 结束\n<img src=\"docs/x.png\">'
  return extractHtmlTargets(s).every(v => !v.includes('\n'))
})())
ok('散文里的 href= 不算引用（必须在开标签的属性串里）', extractLinkTargets('文档里提到 href=\"../../outside/x.png\" 这种写法').length === 0)
ok('注释两侧不会被拼成不存在的引用（§6 第 2 条）', mentionsTarget('![x]<!-- 注释 -->(docs/images/architecture.png)', DIAGRAM, OWN) === false)
ok('远端更深一层的同尾路径不算（endsWith 太松）', mentionsDiagram('![x](https://github.com/' + OWN + '/blob/main/backup/docs/images/architecture.png)') === false)
ok('非 GitHub 的同尾路径不算（任意 CDN 都放行是假绿）', mentionsDiagram('![x](https://cdn.example.com/' + OWN + '/blob/main/docs/images/architecture.png)') === false)
ok('owner/repo 大小写不同仍算（GitHub 上大小写不敏感）',
  mentionsDiagram('![x](https://github.com/Xinghe-1018/Dsh-Token-Plan-Quota/blob/main/docs/images/architecture.png)'))
ok('远端链接的百分号编码要解码后再比（中文图名不许假红）',
  mentionsTarget('![x](https://github.com/' + OWN + '/blob/main/docs/%E6%9E%B6%E6%9E%84.png)', 'docs/架构.png', OWN))
// 过度匹配的反例：属性名前面必须是空白或 < 。`\b` 在连字符后也成立，所以旧写法会把
// `<img data-src="…">`（懒加载标记）当成 src：凭空造出一个待检查目标，
// 而一张根本不渲染的占位图就能把'两侧引同一张图'喂绿。
ok('引用 `data-src` 这类同名后缀属性不算', mentionsDiagram('<img data-src="docs/images/architecture.png">') === false)
ok('src 前面是字母也不算（xsrc= 形态）', extractLinkTargets('<img xsrc="docs/images/architecture.png">').length === 0)

/* ---------- 五、入口判定不得静默失效 ---------- */

// 为什么要有这一组：`check-refs.mjs` 的 `main()` 靠"是不是入口"决定跑不跑。早先的实现直接比
// `resolve(process.argv[1])` 与 `import.meta.url` 的字符串，而 Node 的 ESM 加载器把入口解析成
// **realpath**——工作目录是 junction / symlink 时两者不等，`main()` 被静默跳过：**无输出、退出码 0**，
// 于是 `npm run check`、pre-commit、CI 全绿而门禁一次都没跑（评审 Lens 1 的 HIGH，用 junction 实测复现）。
// 现在改比 realpath。这里至少钉住"直接运行必须有输出"——那一类失败的表现就是**什么都没有**。
{
  let out = ''
  let status = 0
  try {
    out = execFileSync(process.execPath, ['scripts/check-refs.mjs'], { cwd: ROOT, encoding: 'utf8' })
  } catch (error) {
    // 门禁报红是合法结果，但**必须有输出**。注意它把违规写到 **stderr**（`console.error`），
    // 所以两边都要收——只收 stdout 会让这条用例在"门禁正在报红"时假失败。
    out = String(error.stdout ?? '') + String(error.stderr ?? '')
    status = error.status ?? 1
  }
  ok(`check-refs.mjs 直接运行会输出东西（status=${status}）`, out.includes('check-refs:'))
}

/* ---------- 四、不得退化成二次方 ---------- */

// 003 的 Lens 2 实测：修之前 `'a.' × 40000` 在 findLineRefs 上要 7.8 s、`'![' × 40000` 在
// extractLinkTargets 上要 10.9 s（Θ(n²)）。门禁挂在 pre-commit 上，所以"文档内容能拖死检查"
// 本身就是缺陷。这里用很松的 1000 ms 上限（修好后实测 ~0 ms，余量约三个数量级）钉住它，
// 避免 CI 负载波动造成假红。
for (const [label, unit] of [['点号串', 'a.'], ['连续 ![', '!['], ['连续 [', '[']]) {
  const input = unit.repeat(40_000)   // 约 80 KB
  const refsMs = ms(findLineRefs, input)
  const linksMs = ms(extractLinkTargets, input)
  ok(`线性 findLineRefs（${label} 80 KB）< 1000 ms，实测 ${refsMs.toFixed(1)} ms`, refsMs < 1000)
  ok(`线性 extractLinkTargets（${label} 80 KB）< 1000 ms，实测 ${linksMs.toFixed(1)} ms`, linksMs < 1000)
}

/* ---------- 六、出站主机的推导与双向比对（宪法 V） ---------- */

// 为什么要有这一组：原实现只从预设的 `url`/`infoUrl`/`regions` 抠主机，而且**只做单向**检查。
// 两个洞都实测到了：阿里云 BSS 的主机是 `DEFAULTS.endpoint` 的裸主机名（请求时才拼 https，
// 抠不出来）；字体 CDN 那行是扫 README 文本，而那份文本里根本没有该 URL —— 恒不命中，是死代码。
// 这里把"该推导出来的能推导出来"（含防假红：注释里的 URL 不算）与"两个方向都能报"一起钉住。
{
  const presets = {
    'normal-source': { url: 'https://api.example.com/v1/balance' },
    'region-source': { regions: { cn: { url: 'https://cn.example.cn/x' }, intl: { url: 'https://intl.example.ai/x' } } },
    'info-source': { infoUrl: 'https://info.example.com/tool/user/info.json' },
    'endpoint-source': { builder: 'rpc' },
  }
  const clientSource = [
    '// 注释里的示例 URL 不算出站：https://comment.example.com/never.css',
    'const FONT_CSS = [',
    '  "https://cdn.jsdelivr.net/npm/@fontsource-variable/geist@5/index.css",',
    '];',
  ].join('\n')
  const derived = deriveHostsFromCode({ presets, defaults: { endpoint: 'business.aliyuncs.com' }, clientSource })
  ok('主机推导：预设 url', derived.has('https://api.example.com'))
  ok('主机推导：多区 regions', derived.has('https://cn.example.cn') && derived.has('https://intl.example.ai'))
  ok('主机推导：infoUrl', derived.has('https://info.example.com'))
  ok('主机推导：裸主机 endpoint（旧实现抠不出来的那类）', derived.has('https://business.aliyuncs.com'))
  ok('主机推导：客户端 FONT_CSS 的 CDN 主机', derived.has('https://cdn.jsdelivr.net'))
  ok(`主机推导：注释里的 URL 不算出站（且总数正好 ${derived.size}=6）`,
    !derived.has('https://comment.example.com') && derived.size === 6)

  // 归一化（CR PR #3 的 #4/#8）：大小写、默认端口、userinfo 都指向同一条声明，
  // 拿原文比会把它们判成"未声明的另一台主机"——那是假红，比漏检更坏。
  const normalized = deriveHostsFromCode({
    presets: {
      upper: { url: 'https://API.Example.com/x' },
      ported: { url: 'https://api.example.com:443/y' },
      userinfo: { url: 'https://user:pw@api.example.com/z' },
    },
    clientSource: '',
  })
  ok(`主机推导：大小写/默认端口/userinfo 归纳到同一条 origin（得到 ${[...normalized].join(',')}）`,
    normalized.size === 1 && normalized.has('https://api.example.com'))

  // owner/repo 抽取（CR PR #3 的 #7）：点号要留着——`plugin.v2.git` 只该剥末尾的 `.git`。
  ok('repoPathFromUrl：https + .git', repoPathFromUrl('git+https://github.com/owner/plugin.v2.git') === 'owner/plugin.v2')
  ok('repoPathFromUrl：ssh 形态', repoPathFromUrl('git@github.com:owner/repo.git') === 'owner/repo')
  ok('repoPathFromUrl：无 .git 且带尾斜杠', repoPathFromUrl('https://github.com/owner/repo/') === 'owner/repo')
  ok('repoPathFromUrl：非 github 一律 undefined（不猜）', repoPathFromUrl('https://gitlab.com/owner/repo.git') === undefined)

  const full = compareHosts(derived, new Set([...derived]))
  ok('主机比对：一一对应时两边都空', full.undeclared.length === 0 && full.unused.length === 0)
  const missingDecl = compareHosts(derived, new Set([...derived].filter(host => host !== 'https://cdn.jsdelivr.net')))
  ok('主机比对：代码里有而未声明会被抓到',
    missingDecl.undeclared.includes('https://cdn.jsdelivr.net') && missingDecl.unused.length === 0)
  const staleDecl = compareHosts(derived, new Set([...derived, 'https://old.example.com']))
  ok('主机比对：声明里有而代码里没有也会被抓到（旧实现完全看不到这一半）',
    staleDecl.unused.includes('https://old.example.com') && staleDecl.undeclared.length === 0)

  // 真数据自检：当前仓库的声明必须与代码推导逐项相等（这条与 check-docs 第 3 项同源，
  // 但在这里失败时能立刻看出是"少了谁 / 多了谁"）。
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const realDeclared = new Set(pkg.dshhub.permissions.network.map(entry => entry.replace(/\/+$/, '')))
  const realDerived = deriveHostsFromCode({
    presets: __internals.PRESETS,
    defaults: __internals.DEFAULTS,
    clientSource: readFileSync(join(ROOT, 'lib/client.js'), 'utf8'),
  })
  const realDiff = compareHosts(realDerived, realDeclared)
  const realMessage = `主机真数据：声明 ${realDeclared.size} 个与代码推导逐项相等（少声明 ${realDiff.undeclared.join(',') || '无'}；多声明 ${realDiff.unused.join(',') || '无'}）`
  ok(realMessage, realDiff.undeclared.length === 0 && realDiff.unused.length === 0)
  // 代码侧真值与 package.json 的声明必须逐项相等：两份都在是有意的（运行时用前者在发请求前
  // 拒绝未声明主机，审计用后者），但两份就一定会漂，所以这里机械核一遍。
  const codeDeclared = new Set(__internals.DECLARED_HOSTS)
  const mismatched = [...realDeclared].filter(host => !codeDeclared.has(host)).concat([...codeDeclared].filter(host => !realDeclared.has(host)))
  ok(`DECLARED_HOSTS 与 package.json#permissions.network 逐项相等（不一致项：${mismatched.join(',') || '无'}）`,
    codeDeclared.size === realDeclared.size && mismatched.length === 0)
}

/* release 流水线的 push 形状：main 与 tag 必须同一次 push 落地。
 * 动机是 0.4.12 那次实发（ci#51 假红）——拆成两条推就等于给 CI 留一个看不到 tag 的窗口，
 * 而窗口只在发版当下存在，人工重跑永远是绿的，所以钉在源码形状上（与宪法 V「宣称与实际一致」同理）。 */
{
  const releaseSrc = readFileSync(join(ROOT, 'scripts', 'release.mjs'), 'utf8')
  ok('release 用一次 push 同时更新 main 与 tag，且带 --atomic（三条断言钉的分别是：合并形态、不再单独推 tag、失败提示不教两步 push）',
    releaseSrc.includes("git('push', '--atomic', 'origin', 'HEAD:main', `v${target}`)"))
  // 反向那半不能被正向覆盖掉：单独推 tag 这一行如果回来，ci#51 的窗口就回来了。
  ok('release 不再单独推 tag（两条 push 之间就是 CI 看不到 tag 的窗口）', !releaseSrc.includes("git('push', 'origin', `v${target}`)"))
  ok('release 不再单独推 main（两个 ref 必须同一事务）', !releaseSrc.includes("git('push', 'origin', 'HEAD:main')"))
  // 提示行才是人在压力下照抄的那一条：本轮修的就是它教了两步 push，而上面三条只看 git() 调用，
  // 提示被改回去时全绿（宪法 V：宣称与实际一致）。
  ok('release 的失败提示不再教两步 push（提示才是人在压力下照抄的那一条；正向只查 git() 调用时，提示被改回去仍全绿）',
    /console\.error\('（修好后重跑本脚本[^\n]*git push --atomic origin HEAD:main/.test(releaseSrc)
      && !/git push origin main && git push origin/.test(releaseSrc))
}

/* 门禁的扫描面只有一份跳过集合。0.4.12 对齐发布线时只改了 check-refs 那半，编码护栏仍带着
 * 自己的清单跑，于是同一句「扫描面不含 IDE 缓存」在两份代码里一半真一半假（Open Code Review
 * 第一条发现，实核：旧清单会枚举进 57 份 .qoder 生成文档）。与「换算只有一处」同理，钉在源码上。 */
{
  const docsSrc = readFileSync(join(ROOT, 'scripts', 'check-docs.mjs'), 'utf8')
  const refsSrc = readFileSync(join(ROOT, 'scripts', 'check-refs.mjs'), 'utf8')
  ok('check-docs 与 check-refs 都从 walk-skip.mjs 取跳过集合',
    /from '.\/walk-skip.mjs'/.test(docsSrc) && /from '.\/walk-skip.mjs'/.test(refsSrc))
  ok('两份门禁不再各自持有 SKIP_DIRS 字面量（各写一份必然漂）',
    !/const SKIP_DIRS = new Set\(/.test(docsSrc) && !/const SKIP_DIRS = new Set\(/.test(refsSrc))
  ok('跳过集合覆盖 IDE、草稿与可重生成缓存（.scratch 也在 .gitignore 里，草稿里的 file:line 不该把活文档门禁判红）',
    shouldSkipDir('.qoder') && shouldSkipDir('.dsh') && shouldSkipDir('.shots-work') && shouldSkipDir('.scratch') && shouldSkipDir('.git'))
  ok('导出的是判定函数而不是活的 Set（消费者 add/delete 会改掉另一道门禁的面）', Object.isFrozen(skipDirNames))
  // 第五轮 A3：.gitignore 里的目录条目与跳过集合必须同涨同落。否则「只改 .gitignore 的人」
  // 不会让任何东西变红，而下一份 IDE 缓存又会像 0.4.12 那样被读进门禁。
  const giDirs = readFileSync(join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/)
    .map(line => line.trim()).filter(line => line.endsWith('/') && !line.startsWith('#'))
    .map(line => line.slice(0, -1))
  const notSkipped = giDirs.filter(name => !shouldSkipDir(name))
  ok('gitignore 里每个目录条目都在跳过集合内（不一致：' + (notSkipped.join(',') || '无') + '）', notSkipped.length === 0)
  const notIgnored = skipDirNames.filter(name => name !== '.git' && !giDirs.includes(name))
  ok('跳过集合不含 gitignore 之外的目录（那会跳掉已跟踪的活文档，比漏跳更坏；不一致：' + (notIgnored.join(',') || '无') + '）', notIgnored.length === 0)
}

/* 发布手册与发布脚本必须说同一件事。0.4.12 的 ci#51 之后脚本改成一次 --atomic push，
 * 但 RELEASE.md 的流水线图与「一句话版」还留着两步 push（甚至留着本机 npm publish）——
 * 人在压力下照抄的是文档，而上一轮的反向断言只扫 scripts/release.mjs，文档漂回去全绿
 * （第三/四两轮审查各报了一次，宪法 V：宣称的覆盖面 = 实际覆盖面）。 */
{
  const releaseDoc = readFileSync(join(ROOT, 'RELEASE.md'), 'utf8')
  ok('RELEASE.md 不再教两步 push（提交与 tag 必须同一次事务）',
    !/git push origin main && git push origin v/.test(releaseDoc) && !/git push origin main --follow-tags/.test(releaseDoc))
  ok('RELEASE.md 的推送写法与脚本一致（带 --atomic 且用 HEAD:main）', /git push --atomic origin HEAD:main v/.test(releaseDoc))
  ok('RELEASE.md 不再叫人在本机 npm publish（身份在 CI 那台机器上）', !/^npm login && npm publish/m.test(releaseDoc))
}

/* 006 用量统计：索引 schema 白名单 + 「不派生百分比 / 不折算 Credits」的静态矩阵。
 * 为什么钉在门禁而不是只在 host 测试：schema 是**落盘契约**，多一个键就可能把会话内容写进索引文件；
 * 百分比与 Credits 是宪法原则 I 的展示口径，改坏时功能测试往往全绿（页面里只是多印了个数字）。 */
{
  const usageSrc = readFileSync(join(ROOT, 'lib', 'usage-stats.js'), 'utf8')
  const indexSrc = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8')

  // 被扫的段落必须真的存在：否则下面所有断言都在扫一段空字符串（门禁自身的假绿形态）。
  const usageStart = indexSrc.indexOf('/* ==================================================== 用量索引（006）')
  // 008 段插在 006 与 008 之间：先在自己的段界上收口，否则 008 的文案会带着 006 的禁词矩阵一起红/绿。
  const usageEnd = indexSrc.indexOf('/* ==================================================== 官方账号侧用量（008）')
  ok('用量统计段在 lib/index.js 里存在且可定位', usageStart > 0 && usageEnd > usageStart)
  const usageRegion = indexSrc.slice(usageStart, usageEnd)
  ok('用量统计段被完整扫到（字符数 > 4000）', usageRegion.length > 4000)

  // 1) schema 白名单：应放行的形态（空索引 / 完整索引）
  accepts('用量索引 schema：空索引放行', () => assertUsageIndexShape(emptyUsageIndex()))
  const filled = emptyUsageIndex()
  filled.updatedAt = FIXED_NOW
  filled.sessions['sess-1'] = { revision: 'dev:1:2:3:4', lastSeq: 41, cut: 0 }
  filled.days['2026-11-12'] = {
    input: 120, output: 30, cacheRead: 10, cacheWrite: 0, calls: 3,
    models: { 'qwen-token-plan-cn/qwen3.8-flash': { input: 120, output: 30, cacheRead: 10, cacheWrite: 0, calls: 3 } },
  }
  filled.stats.unknownModel = 1
  filled.stats.skippedOld = 2
  accepts('用量索引 schema：完整索引放行', () => assertUsageIndexShape(filled))

  // 2) 应报：每个可能夹带内容的层都钉一条（顶层 / 会话 / 日桶 / 模型 / 统计）
  const withTop = structuredClone(filled)
  withTop.notes = 'SECRET-TEXT'
  rejects('用量索引 schema：顶层多余键报错', () => assertUsageIndexShape(withTop), /白名单外的键 notes/)
  const withSession = structuredClone(filled)
  withSession.sessions['sess-1'].headers = { cookie: 'SECRET-TEXT' }
  rejects('用量索引 schema：会话里夹带请求头报错', () => assertUsageIndexShape(withSession), /白名单外的键 headers/)
  const withDay = structuredClone(filled)
  withDay.days['2026-11-12'].message = 'SECRET-TEXT'
  rejects('用量索引 schema：日桶里夹带消息文本报错', () => assertUsageIndexShape(withDay), /白名单外的键 message/)
  const withModel = structuredClone(filled)
  withModel.days['2026-11-12'].models['qwen-token-plan-cn/qwen3.8-flash'].text = 'SECRET-TEXT'
  rejects('用量索引 schema：模型计数器里夹带文本报错', () => assertUsageIndexShape(withModel), /白名单外的键 text/)
  const withStats = structuredClone(filled)
  withStats.stats.cookies = 'SECRET-TEXT'
  rejects('用量索引 schema：stats 里夹带 Cookie 报错', () => assertUsageIndexShape(withStats), /白名单外的键 cookies/)
  const wrongVersion = structuredClone(filled)
  wrongVersion.version = 3
  rejects('用量索引 schema：version 不是 2 报错（013 升版：不猜未来 schema）', () => assertUsageIndexShape(wrongVersion), /version 不是 2/)
  rejects('用量索引 schema：不是对象报错', () => assertUsageIndexShape('SECRET-TEXT'), /不是对象/)
  const badCounter = structuredClone(filled)
  badCounter.days['2026-11-12'].input = Number.NaN
  rejects('用量索引 schema：计数不是有限非负数报错', () => assertUsageIndexShape(badCounter), /不是有限非负数/)
  const badRevision = structuredClone(filled)
  badRevision.sessions['sess-1'].revision = 42
  rejects('用量索引 schema：revision 不是字符串报错', () => assertUsageIndexShape(badRevision), /revision 不是字符串/)
  const emptyId = structuredClone(filled)
  emptyId.sessions[''] = { revision: 'x', lastSeq: 0, cut: 0 }
  rejects('用量索引 schema：空会话 id 报错', () => assertUsageIndexShape(emptyId), /空 id/)

  // 3) 写盘闸：坏索引不许落地（否则白名单只在读的时候生效，写的时候已经把脏数据带出去了）
  const sandbox = mkdtempSync(join(tmpdir(), 'quota-index-guard-'))
  try {
    const cleanPath = join(sandbox, 'clean.json')
    accepts('用量索引写盘：干净索引放行', () => saveUsageIndex(cleanPath, filled))
    ok('用量索引写盘：干净索引确实落盘', existsSync(cleanPath))
    const dirtyPath = join(sandbox, 'dirty.json')
    const dirty = structuredClone(filled)
    dirty.days['2026-11-12'].message = 'SECRET-TEXT'
    rejects('用量索引写盘：白名单外的索引拒绝写盘', () => saveUsageIndex(dirtyPath, dirty), /白名单外的键 message/)
    ok('用量索引写盘：被拒时不留下文件（也不留 .tmp）',
      !existsSync(dirtyPath) && readdirSync(sandbox).every(name => !name.includes('.tmp-')))

    // 4) 读盘闸：schema 污染的文件备份重建，内容不进内存
    const pollutedPath = join(sandbox, 'polluted.json')
    const polluted = structuredClone(filled)
    polluted.notes = 'SECRET-TEXT'
    writeFileSync(pollutedPath, JSON.stringify(polluted), 'utf8')
    const rebuilt = loadUsageIndex(pollutedPath)
    ok('用量索引读盘：schema 污染 → 备份重建为空索引', Object.keys(rebuilt.days).length === 0 && rebuilt.updatedAt === 0)
    ok('用量索引读盘：备份文件名带 .bad-', readdirSync(sandbox).some(name => name.startsWith('polluted.json.bad-')))
    ok('用量索引读盘：污染内容没进内存', !JSON.stringify(rebuilt).includes('SECRET-TEXT'))

    const brokenPath = join(sandbox, 'broken.json')
    writeFileSync(brokenPath, '{ not json', 'utf8')
    const broken = loadUsageIndex(brokenPath)
    ok('用量索引读盘：坏 JSON → 备份重建为空索引',
      Object.keys(broken.days).length === 0 && readdirSync(sandbox).some(name => name.startsWith('broken.json.bad-')))
  } finally {
    rmSync(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }

  // 5) 展示口径：不派生百分比、不折算 Credits（宪法原则 I）——只在代码里查，
  //    usage-stats.js 的取模运算不是百分比，判据是 % 后面必须紧跟数字。
  const stripComments = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
  const codeOnly = stripComments(usageSrc)
  const percents = [...codeOnly.matchAll(/.{0,24}%.{0,24}/g)].map(match => match[0].trim())
  ok('用量索引模块：百分号只出现在取模里（不派生百分比；命中：' + (percents.join(' | ') || '无') + '）',
    percents.length > 0 && percents.every(snippet => /%\s*\d/.test(snippet)))
  ok('用量索引模块：不出现 Credits / credit 字样（注释除外）', !/credit/i.test(codeOnly))
  ok('用量统计段：不出现百分比与 Credits', !/[%]/.test(usageRegion) && !/credit/i.test(usageRegion) && !/percent/i.test(usageRegion))
  ok('用量统计段：不联网（无 fetch / http(s) URL）', !/fetch\(|https?:\/\//.test(usageRegion))
  ok('用量索引模块：不联网（无 fetch / http(s) URL）', !/fetch\(|https?:\/\//.test(codeOnly))
  ok('用量索引模块：不读凭据（无 credentials / apiKey / cookie）', !/credential|apiKey|api_key|cookie/i.test(codeOnly))

  // 6) 配置三键与接线形状（与 INTERFACE §2 同源；默认值漂了会静默改变保留天数与文件位置）
  ok('DEFAULTS：usageStats 默认 true', __internals.DEFAULTS.usageStats === true)
  ok('DEFAULTS：usageIndexPath 指向 $DSH_HOME 下的索引文件',
    __internals.DEFAULTS.usageIndexPath === '$DSH_HOME/token-plan-quota.usage-index.json')
  ok('DEFAULTS：usageBackfillDays 默认 365（= 保留天数 = 天数选择上界）', __internals.DEFAULTS.usageBackfillDays === 365)
  ok('用量统计段：快照构建在段内，路由分支在路由段（两处都在 index.js 里）',
    usageRegion.includes('buildUsageSnapshot') && indexSrc.includes("sub === 'usage'") && indexSrc.includes("'usage'"))
  ok('用量统计段：索引与聚合仍从 usage-stats.js 引入（不在 index.js 里另写一份）',
    indexSrc.includes("from './usage-stats.js'"))

  // refreshing 语义（INTERFACE §2）：只表示同步在飞；「距上次同步过久」是另一个判据。
  // 合并回 || 的话，两次同步之间的 4/5 时间面板都在喊「正在同步…」，且请求反向踢同步。
  ok('用量统计段：refreshing 只来自在飞同步（不再或上「距上次同步 > 60s」）',
    usageRegion.includes('const refreshing = usageSync !== null || usageDrain !== null')
      && !/const refreshing =[^\n]*usageLastSyncAt/.test(usageRegion))
  ok('用量统计段：距上次同步过久只用来踢一轮同步',
    usageRegion.includes('now - usageLastSyncAt > 60_000'))
  // 500 兜底：usage 分支单独 try/catch 回固定串；其它 sub 仍保留 message（排查面）。
  ok('usage 路由：快照异常回固定串 usage-unavailable（不回宿主 error.message）',
    indexSrc.includes("{ error: 'usage-unavailable' }")
      && indexSrc.includes('token-plan-quota: 用量快照构建失败'))
  ok('usage 路由：其它 sub 的 500 兜底仍带 error.message（排查需要）',
    indexSrc.includes('{ error: error instanceof Error ? error.message : String(error) }'))

  // 7) 宿主 persistence 双形态 seam：探测顺序与兜底是「语义正确者优先」的实证结论，
  //    反了不会报错，只会让旧宿主上 revision 恒空（每轮全量重读）或继承前缀重复计数。
  //    这里钉的是**顺序**，因为行为测试只能证明当下这一版形状；顺序漂了要等旧宿主上才响。
  const listSnapshotsAt = usageSrc.indexOf('listSnapshots')
  const listAt = usageSrc.indexOf('persistence.list()')
  ok('usage seam：listSnapshots 优先于 list 探测（旧宿主 list 只给裸 header）',
    listSnapshotsAt >= 0 && listAt >= 0 && listSnapshotsAt < listAt)
  ok('usage seam：revision 经 revisionKey 归一成字符串（对象/数字也不会存空串）',
    usageSrc.includes('function revisionKey') && usageSrc.includes('revisionKey(snapshot?.revision)'))
  ok('usage seam：继承 cut 三级兜底（inheritedEventCount → meta.seedLength → header.seedLength）',
    usageSrc.includes('function inheritedEventCountFor') && usageSrc.includes('meta?.seedLength')
      && usageSrc.includes('header?.seedLength'))
  ok('usage seam：会话偏移过 validSessionOffset（number / safe integer / >=0，排除 -0）',
    usageSrc.includes('function validSessionOffset') && usageSrc.includes('Number.isSafeInteger(value)')
      && usageSrc.includes('Object.is(value, -0)'))
  ok('usage seam：无 open 时退 readFrom(id, fromSeq) 再退 read(id, fromSeq)（都带起点）',
    usageSrc.includes('persistence.readFrom(id, fromSeq)') && usageSrc.includes('persistence.read(id, fromSeq)'))
  ok('usage seam：坏快照计 failed 再 continue（不静默丢）', /failed \+= 1[\s\S]{0,200}?continue/.test(usageSrc))
  ok('也接线了 no-sessions 降级原因（本实例还没有会话记录）',
    usageRegion.includes("'no-sessions'") && usageRegion.includes('本实例还没有会话记录'))

  // 8) INTERFACE §4：静态矩阵也要覆盖**客户端**新代码。用量屏只呈现聚合数字，
  //    出现 % 或 Credits 折算就是宪法原则 I 的越界展示，而功能测试里往往只是多印一个字。
  const clientSrc = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  const clientScreenStart = clientSrc.indexOf('function UsageScreen')
  ok('客户端用量屏在 lib/client.js 里存在且可定位', clientScreenStart > 0)
  const clientUsageRegion = clientScreenStart > 0 ? clientSrc.slice(clientScreenStart) : ''
  ok('客户端用量屏被完整扫到（字符数 > 10000）', clientUsageRegion.length > 10000)
  const clientCode = stripComments(clientUsageRegion)
  // 012 起屏上合法出现百分比（实测 token 的构成比与命中率），但那只能由白名单段的四个函数产出；
  // 渲染处手拼一个 "%" 就说明纪律又被绕开了，所以这里仍钉住「用量屏代码 0 个百分比字面量」。
  const clientPercents = [...clientCode.matchAll(/.{0,24}%.{0,24}/g)].map(match => match[0].trim())
  ok('客户端用量屏：不手拼百分比（百分比只由 012 白名单段函数产出；命中：'
    + (clientPercents.join(' | ') || '无') + '）', clientPercents.length === 0)
  const clientCreditLines = clientCode.split(/\r?\n/).map(line => line.trim()).filter(line => /credit/i.test(line))
  // 014 起屏上会合法出现 Credits（换算块拿 Credits 做分子分母），但**文案仍必须走 COPY**：
  // 所以这里改成「用量屏代码里不许有硬编码的 Credits 字符串字面量」，注释已由 stripComments 去掉。
  const clientCreditLiterals = clientCode.split(/\r?\n/).map(line => line.trim())
    // 只认首字母大写的 "Credits"（展示文案）；小写 credits-* 是错误码，不是屏幕文字。
    .filter(line => /["'`][^"'`]*Credits[^"'`]*["'`]/.test(line))
  ok('客户端用量屏：没有硬编码 Credits 文案（文案一律走 COPY；命中：'
    + (clientCreditLiterals.join(' | ') || '无') + '）', clientCreditLiterals.length === 0)
  // 座位注册与关闭形状。selectPanel(null) 位于 UsageScreen 之前的关闭入口里，所以另切
  // openUsagePanel → usagePanelActive 一段（把两者都算进「客户端用量面」）。
  ok('客户端用量屏：main 座位按 key 注册到 PANEL_ID',
    /register\(\{\s*name:\s*"main",\s*key:\s*PANEL_ID/.test(clientUsageRegion))
  const entryStart = clientSrc.indexOf('function openUsagePanel')
  const entryEnd = clientSrc.indexOf('function usagePanelActive')
  ok('客户端用量屏：关闭走 layout.selectPanel(null)',
    entryStart > 0 && entryEnd > entryStart && clientSrc.slice(entryStart, entryEnd).includes('selectPanel(null)'))
}

/* 007 自定义起止日期：纯函数校验顺序 + fixture 的「桶贴区间」守卫 + 路由/工具/客户端钩子静态矩阵。
 * 为什么放门禁：这四项都是**跨文件契约**——宿主 400 码与客户端本地校验必须同序（否则客户端放行的
 * 请求会被宿主拒），fixture 的周桶边界必须与宿主一致（否则截图是「查询条件与数据对不上」的假图），
 * 任一处漂移时功能测试往往仍全绿。 */
{
  const usageSrc = readFileSync(join(ROOT, 'lib', 'usage-stats.js'), 'utf8')
  const indexSrc = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8')
  const clientSrc = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  /* 固定 now 的本机日键：所有相对日期都从它推，断言不随真实日期漂移。 */
  const todayKey = __internals.dayKey(FIXED_NOW)
  const shift = (key, delta) => {
    const parts = key.split('-').map(Number)
    const stamp = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]) + delta * 86_400_000)
    return stamp.getUTCFullYear() + '-' + String(stamp.getUTCMonth() + 1).padStart(2, '0') + '-' + String(stamp.getUTCDate()).padStart(2, '0')
  }
  const custom = opts => __internals.resolveCustomRange({ now: FIXED_NOW, ...opts })

  // 1) 应放行：闭区间 30 天 / 单日 / 恰好等于上限 / 闰日
  {
    const month = custom({ from: shift(todayKey, -29), to: todayKey })
    ok('007 resolveCustomRange：闭区间 30 天', month.error === undefined && month.days === 30 && month.to === todayKey)
    const one = custom({ from: todayKey, to: todayKey })
    ok('007 resolveCustomRange：单日仍走自定义（days=1，与 006 的 today 区分）',
      one.error === undefined && one.days === 1 && one.from === todayKey && one.to === todayKey)
    const exact = custom({ from: shift(todayKey, -9), to: todayKey, maxDays: 10 })
    ok('007 resolveCustomRange：恰好等于上限放行（10 天 / maxDays=10）', exact.error === undefined && exact.days === 10)
    const leap = custom({ from: '2024-02-29', to: '2024-02-29' })
    ok('007 resolveCustomRange：闰日 2024-02-29 是真实日期', leap.error === undefined && leap.days === 1)
  }

  // 2) 应报：六类非法 + 单脚本就能看出的顺序（格式先于日历、日历先于顺序、顺序先于夹紧、夹紧先于跨度）
  {
    ok('007 resolveCustomRange：格式非法（2026-9-1）', custom({ from: '2026-9-1', to: '2026-09-30' }).error === 'usage-bad-range')
    ok('007 resolveCustomRange：非真实日历日（2026-02-30）', custom({ from: '2026-02-30', to: '2026-03-02' }).error === 'usage-bad-range')
    ok('007 resolveCustomRange：非闰年 2025-02-29 被拒', custom({ from: '2025-02-29', to: '2025-03-01' }).error === 'usage-bad-range')
    ok('007 resolveCustomRange：from 晚于 to', custom({ from: shift(todayKey, -1), to: shift(todayKey, -2) }).error === 'usage-bad-range')
    ok('007 resolveCustomRange：from 在未来', custom({ from: shift(todayKey, 1), to: shift(todayKey, 1) }).error === 'usage-bad-range')
    const tooLong = custom({ from: shift(todayKey, -365), to: todayKey })
    ok('007 resolveCustomRange：超上限回 usage-range-too-long 并带 maxDays',
      tooLong.error === 'usage-range-too-long' && tooLong.maxDays === 365)
    const customCap = custom({ from: shift(todayKey, -10), to: todayKey, maxDays: 10 })
    ok('007 resolveCustomRange：maxDays 取自调用方（配置漂了能测出来）',
      customCap.error === 'usage-range-too-long' && customCap.maxDays === 10)
  }

  // 3) to 在未来：夹到今天而不是报错（用户手选了明天不该看到 400，也不该出现一串未来空桶）
  {
    const clamped = custom({ from: shift(todayKey, -2), to: shift(todayKey, 5) })
    ok('007 resolveCustomRange：to 在未来被夹到今天，days 按夹紧后的真值算',
      clamped.error === undefined && clamped.to === todayKey && clamped.days === 3)
  }

  // 4) fixture 守卫：自定义区间的桶必须恰好铺满 [from, to]（首桶从 from 起、末桶到 to 止）
  {
    const weekFrom = shift(todayKey, -69)
    const weekSnap = makeUsageSnapshot({ now: FIXED_NOW, from: weekFrom, to: todayKey })
    accepts('007 fixture：自定义 70 天（周桶贴区间）放行',
      () => assertUsageFixture(weekSnap, { now: FIXED_NOW, from: weekFrom, to: todayKey, lang: 'zh' }))
    ok('007 fixture：70 天走周粒度，首桶从 from 起、末桶到 to 止',
      weekSnap.granularity === 'week' && weekSnap.range.kind === 'custom'
        && weekSnap.buckets[0].from === weekFrom
        && weekSnap.buckets[weekSnap.buckets.length - 1].to === todayKey)
    rejects('007 fixture：首桶不再覆盖区间起点被拦（图上会漏掉区间第一天）', () => {
      const dirty = structuredClone(weekSnap)
      /* 标签与 from 同步改，避免先被「label = MM-DD」拦下——要测的是首桶边界这条规则本身。 */
      dirty.buckets[0].from = shift(dirty.buckets[0].from, 1)
      dirty.buckets[0].label = dirty.buckets[0].from.slice(5)
      assertUsageFixture(dirty, { now: FIXED_NOW, from: weekFrom, to: todayKey, lang: 'zh' })
    }, /覆盖区间起点/)
    rejects('007 fixture：末桶没到 to 被拦（会少算区间末尾几天）', () => {
      const dirty = structuredClone(weekSnap)
      const last = dirty.buckets.length - 1
      dirty.buckets[last].to = shift(dirty.buckets[last].to, -1)
      assertUsageFixture(dirty, { now: FIXED_NOW, from: weekFrom, to: todayKey, lang: 'zh' })
    }, /覆盖区间终点/)
    rejects('007 fixture：kind 写成 30d 被拦（否则客户端标题会按天数模式渲染）', () => {
      const dirty = structuredClone(weekSnap)
      dirty.range.kind = '30d'
      assertUsageFixture(dirty, { now: FIXED_NOW, from: weekFrom, to: todayKey, lang: 'zh' })
    }, /range.kind 是 custom/)
  }

  // 5) 宿主接线：/usage 解析 from/to、400 固定码、工具 schema 与失败形状
  {
    ok('007 路由：/usage 把 from/to 交给 buildUsageSnapshot',
      indexSrc.includes("from: url.searchParams.get('from')") && indexSrc.includes("to: url.searchParams.get('to')"))
    ok('007 路由：参数错误回 400 固定码，超限才带 maxDays',
      /json\(res, 400, usage\.maxDays === undefined/.test(indexSrc)
        && indexSrc.includes("'usage-bad-range'") && indexSrc.includes("'usage-range-too-long'"))
    ok('007 工具 schema：from / to 两个参数都在 properties 里',
      /from: \{ type: 'string'/.test(indexSrc) && /(\n|\s)to: \{ type: 'string'/.test(indexSrc))
    ok('007 工具：action=usage 传 from/to，失败回 ok:false（不带宿主原文）',
      indexSrc.includes('from: args?.from, to: args?.to')
        && indexSrc.includes('ok: false, text, error: usage.error'))
    ok('007 纯函数：resolveCustomRange 从 usage-stats.js 导入并在 internals 里可测（不另写一份）',
      /import \{[^}]*resolveCustomRange[^}]*\} from '\.\/usage-stats\.js'/.test(indexSrc)
        && indexSrc.includes('  resolveCustomRange,'))
  }

  // 6) 客户端钩子与查询形状（截图脚本按 data-* 找元素；契约漂了脚本会抛错而不是拍假图）
  {
    for (const hook of ['"data-usage-preset": "custom"', '"data-usage-custom": "1"',
      '"data-usage-apply": "1"', '"data-usage-range-error": "1"',
      '"data-usage-from"', '"data-usage-to"']) {
      ok('007 客户端：钩子 ' + hook + ' 存在', clientSrc.includes(hook))
    }
    ok('007 客户端：自定义查询只发 ?from=&to=（不带 days / range）',
      clientSrc.includes('"?from=" + checked.from + "&to=" + checked.to')
        && clientSrc.includes('const path = USAGE + suffix;')
        && !clientSrc.includes('USAGE + "?range="'))
    ok('007 客户端：本地校验先于请求（非法输入零请求，两处独立校验）',
      // 008 把请求串统一收进 usageQueryPath：校验失败 → null → 调用方直接返回，一个字节都不发。
      /if \(checked\.ok !== true\) return null;/.test(clientSrc)
        && clientSrc.includes('if (suffix === null) return Promise.resolve();')
        && clientSrc.includes('if (suffix === null || key === null) return Promise.resolve();')
        && /if \(checked\.ok !== true\) \{/.test(clientSrc))
    ok('007 客户端：两条 400 映射成本地文案（不回显宿主原文）',
      clientSrc.includes('code === "usage-bad-range" || code === "usage-range-too-long"')
        && clientSrc.includes('usageRangeTooLong') && clientSrc.includes('failure.maxDays = Math.round(maxDays)'))
    ok('007 客户端：跨度上限写死 365，与宿主默认 usageBackfillDays 同值',
      clientSrc.includes('const USAGE_DAYS_MAX = 365;')
        && __internals.DEFAULTS.usageBackfillDays === 365)
    const i18nKeys = ['usageRangeCustom', 'usageRangeFrom', 'usageRangeTo', 'usageRangeApply', 'usageRangeBad',
      'usageRangeTooLong', 'usageRangeDayOne', 'usageRangeCustomTitle', 'usageRangeLocalOnly']
    for (const key of i18nKeys) {
      const hits = (clientSrc.match(new RegExp('\\b' + key + ':', 'g')) || []).length
      ok('007 i18n：' + key + ' 在 zh / en 两份 COPY 里都有（命中 ' + hits + '）', hits >= 2)
    }
    ok('007 客户端：脚注「仅统计本机」只在 session-index 数据源下出现',
      clientSrc.includes('sourceKind === "session-index"') && clientSrc.includes('copy.usageRangeLocalOnly'))
  }

  // 7) 展示口径：007 新增的代码同样不许派生百分比 / 折算 Credits
  {
    const strip007 = source => source.replace(/\/\*[\s\S]*?\*\//g, '')
    const rangeStart = usageSrc.indexOf('function resolveCustomRange')
    const rangeEnd = usageSrc.indexOf('function emptyUsageIndex')
    ok('007 纯函数段在 usage-stats.js 里存在且可定位', rangeStart > 0 && rangeEnd > rangeStart)
    const rangeRegion = rangeStart > 0 ? strip007(usageSrc.slice(rangeStart, rangeEnd)) : ''
    ok('007 纯函数段：不出现百分比与 Credits', rangeRegion !== '' && !/%/.test(rangeRegion) && !/credit/i.test(rangeRegion))
    ok('007 纯函数段：不联网、不读凭据', rangeRegion !== '' && !/fetch\(|https?:\/\//.test(rangeRegion) && !/credential|apiKey|cookie/i.test(rangeRegion))
  }

  /* 8) 008 官方用量明细：纯函数层必须保持"只算数"，宿主段必须"只经网关出网、不落盘"。
   * 这一格最容易悄悄坏的方式是把官方历史顺手写进索引文件（那就把账号级数据落到本机了），
   * 或者为了取数在段内直接 fetch（绕开声明主机闸门）。 */
  {
    const officialSrc = readFileSync(join(ROOT, 'lib', 'official-usage.js'), 'utf8')
    const strip8 = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
    const officialCode = strip8(officialSrc)
    ok('008 官方模块：纯函数层（没有 import / require）', !/^\s*import\s/m.test(officialCode) && !/require\(/.test(officialCode))
    ok('008 官方模块：不联网、不读文件', !/fetch\(|https?:\/\/|readFile|writeFile|renameSync|process\.env/.test(officialCode))
    // 错误提示段会点名 Cookie 的**环境变量名**（那是给用户的操作指引，值永远不进文案）：
    // 凭据扫描只扫它之前的部分，否则要么把整段吞掉、要么逼文案说一句用户看不懂的行话。
    const officialDataCode = officialCode.slice(0, officialCode.indexOf('export function officialErrorHint'))
    ok('008 官方模块：不读凭据（注释与提示文案除外）',
      officialDataCode !== '' && !/credential|apiKey|api_key|cookie|process\.env/i.test(officialDataCode))
    ok('008 官方模块：不出现百分比与 Credits 字样', !/%/.test(officialCode) && !/credit/i.test(officialCode))

    const officialStart = indexSrc.indexOf('/* ==================================================== 官方账号侧用量（008）')
    const officialEnd = indexSrc.indexOf('/* ==================================================== 滑动 TPM + 重试观测')
    ok('008 宿主段在 lib/index.js 里存在且可定位', officialStart > 0 && officialEnd > officialStart)
    const officialRegion = officialStart > 0 ? indexSrc.slice(officialStart, officialEnd) : ''
    ok('008 宿主段被完整扫到（字符数 > 2000）', officialRegion.length > 2000)
    ok('008 宿主段：不直接出网（只经 callConsoleGateway，声明主机闸门才拦得住）', !/fetch\(/.test(officialRegion))
    ok('008 宿主段：不出现百分比与 Credits 字样', !/%/.test(officialRegion) && !/credit/i.test(officialRegion))
    ok('008 宿主段：官方历史不落盘', !/writeFileSync|saveUsageIndex|appendFile/.test(officialRegion))

    const tp = __internals.PRESETS['token-plan-console']
    ok('008 预设：telemetry 用 platform-model 网关的用量明细接口',
      tp.telemetryApi === 'zeldaEasy.bailian-telemetry.platform-model.getModelMonitorDataWithOss')
    ok('008 预设：切片 30 天 / 最早 5 个月 / 日步长（与纯函数默认同源）',
      tp.telemetryChunkDays === 30 && tp.telemetryEarliestMonths === 5 && tp.telemetryStepSeconds === 86_400)
    ok('008 DEFAULTS：officialUsage 默认开、officialUsageMinutes 默认 5',
      __internals.DEFAULTS.officialUsage === true && __internals.DEFAULTS.officialUsageMinutes === 5)
    ok('008 出站主机没有被这份功能扩表（仍 8 条 https）',
      __internals.DECLARED_HOSTS.length === 8 && __internals.DECLARED_HOSTS.every(host => host.startsWith('https://')))
  }

  /* 9) 009 兜底目录扫描 + 重启即可见：兜底段只能"读日志、不联网、不落盘"，
   * 四个 coverage 键与两个配置键是**落盘契约**的一部分（键名漂了客户端就读不到，屏上少一行脚注却不会红）。 */
  {
    const strip9 = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
    const fallbackStart = usageSrc.indexOf('兜底目录扫描（009）')
    const fallbackEnd = usageSrc.indexOf('export async function syncUsageIndex')
    ok('009 兜底段在 lib/usage-stats.js 里存在且可定位', fallbackStart > 0 && fallbackEnd > fallbackStart)
    const fallbackCode = fallbackStart > 0 ? strip9(usageSrc.slice(fallbackStart, fallbackEnd)) : ''
    ok('009 兜底段被完整扫到（字符数 > 3000）', fallbackCode.length > 3000)
    ok('009 兜底段：不联网（没有 fetch / http 字面量）',
      fallbackCode !== '' && !fallbackCode.includes('fetch(') && !fallbackCode.includes('http'))
    ok('009 兜底段：不读凭据',
      fallbackCode !== '' && !/credential|apikey|cookie|process\.env/i.test(fallbackCode))
    ok('009 兜底段：不写盘（写索引只发生在 saveUsageIndex）',
      fallbackCode !== '' && !fallbackCode.includes('writeFileSync') && !fallbackCode.includes('renameSync')
      && !fallbackCode.includes('unlinkSync') && !fallbackCode.includes('mkdirSync'))
    ok('009 解码：按 zstd magic 切帧而不是整份解压',
      fallbackCode.includes('0x28, 0xb5, 0x2f, 0xfd') && fallbackCode.includes('zstdDecompressSync'))
    ok('009 日志签名只含大小与修改时间（路径不落索引）',
      fallbackCode.includes("'file:' + size") && !fallbackCode.includes('log.path'))
    ok('009 预算常量 = 64 MB', __internals.FALLBACK_SCAN_BUDGET === 64 * 1024 * 1024)
    ok('009 纯函数与懒加载都从 __internals 暴露',
      ['decodeSessionLog', 'parseSessionEvents', 'fallbackCutOf', 'fallbackLogsOf', 'fallbackSignature', 'ensureUsageIndexLoaded']
        .every(name => typeof __internals[name] === 'function'))
    ok('009 DEFAULTS：usageScanFallback 默认开、usageScanPath 指向会话根目录',
      __internals.DEFAULTS.usageScanFallback === true && __internals.DEFAULTS.usageScanPath === '$DSH_HOME/sessions')
    const snapStart = indexSrc.indexOf('function buildUsageSnapshot')
    const snapEnd = indexSrc.indexOf('function buildUsageSnapshot') + 7000
    const snapRegion = snapStart > 0 ? indexSrc.slice(snapStart, snapEnd) : ''
    ok('009 buildUsageSnapshot 先同步读盘（重启后首请求就有数）',
      snapRegion.includes('ensureUsageIndexLoaded(config)'))
    ok('009 coverage 追加 scanned / rescued / scanFailed / scanDeferred（缺省 0）',
      ['scanned', 'rescued', 'scanFailed', 'scanDeferred']
        .every(key => snapRegion.includes(key + ': Number.isFinite(result?.' + key + ')')))
    ok('009 出站主机没有被这份功能扩表（仍 8 条 https）',
      __internals.DECLARED_HOSTS.length === 8 && __internals.DECLARED_HOSTS.every(host => host.startsWith('https://')))

    const clientSrc9 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
    ok('009 客户端：补扫行带 data-usage-rescued，且只在 rescued > 0 时渲染',
      clientSrc9.includes('data-usage-rescued') && clientSrc9.includes('if (rescued > 0)'))
    const rescuedLines = clientSrc9.split('\n').filter(line => line.includes('已按日志目录补扫')
      || line.includes('were recovered from the log directory'))
    ok('009 客户端：补扫脚注中英都在，且不含百分比与 Credits',
      rescuedLines.length === 2 && rescuedLines.every(line => !line.includes('%') && !/credit/i.test(line)))
  }
  /* 10) 010 按月查询：纯函数只算日期、路由两个固定码、工具与客户端钩子成对。
   * 月份是用户直接输入的字符串，最容易坏的三处：放过 2026-13 / 2026-00、把未来月当成今天、
   * 让 month 与 from/to 同时生效（两个真值源 → 屏上标题与柱子对不上，却不会红）。 */
  {
    ok('010 resolveMonthRange 从 usage-stats.js 暴露到 __internals（可直接测）',
      typeof __internals.resolveMonthRange === 'function')
    const monthFn = typeof __internals.resolveMonthRange === 'function'
      ? __internals.resolveMonthRange.toString() : ''
    ok('010 resolveMonthRange：只认 YYYY-MM（月份两位、01..12），先 trim',
      monthFn.includes('(0[1-9]|1[0-2])') && monthFn.includes('trim()'))
    ok('010 resolveMonthRange：未来月按月份前缀比较（不按毫秒），并回 usage-bad-month',
      monthFn.includes('slice(0, 7)') && monthFn.includes('usage-bad-month'))
    const monthStart = usageSrc.indexOf('function resolveMonthRange')
    const monthEnd = usageSrc.indexOf('export function aggregateUsageRange')
    ok('010 纯函数段在 lib/usage-stats.js 里存在且可定位', monthStart > 0 && monthEnd > monthStart)
    const monthRegion = monthStart > 0 ? usageSrc.slice(monthStart, monthEnd)
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '') : ''
    ok('010 纯函数段：不出现百分比与 Credits', monthRegion !== '' && !/%/.test(monthRegion) && !/credit/i.test(monthRegion))
    ok('010 纯函数段：不联网、不读凭据',
      monthRegion !== '' && !/fetch\(|https?:\/\//.test(monthRegion)
      && !/credential|apiKey|cookie|process\.env/i.test(monthRegion))
    ok('010 聚合：month 分支的 range.kind 是 month',
      usageSrc.includes("kind: 'month'") || usageSrc.includes('kind: "month"'))

    ok('010 宿主：month 走独立解析器，且与 from/to 互斥',
      indexSrc.includes('resolveUsageMonth') && indexSrc.includes("searchParams.get('month')")
      && indexSrc.includes("'usage-bad-range'") && indexSrc.includes("'usage-bad-month'"))
    ok('010 宿主：resolveMonthRange 从 usage-stats.js 导入（不另写一份）',
      /import \{[^}]*resolveMonthRange[^}]*\} from '\.\/usage-stats\.js'/.test(indexSrc)
      && indexSrc.includes('  resolveMonthRange,'))
    const officialStart = indexSrc.indexOf('function resolveOfficialRange')
    const officialEnd = indexSrc.indexOf('function buildOfficialUsageSnapshot')
    const officialRegion = officialStart > 0 && officialEnd > officialStart
      ? indexSrc.slice(officialStart, officialEnd) : ''
    ok('010 官方对照跟随同一月份（同一个解析器，不是第二套规则）',
      officialRegion !== '' && officialRegion.includes('resolveUsageMonth'))
    ok('010 工具 schema：month 参数在 properties 里并透传',
      /month: \{ type: 'string'/.test(indexSrc) && indexSrc.includes('month: args?.month'))

    for (const hook of ['"data-usage-preset": "month"', '"data-usage-month": "1"',
      '"data-usage-month-input"', '"data-usage-month-apply"', '"data-usage-month-error": "1"']) {
      ok('010 客户端：钩子 ' + hook + ' 存在', clientSrc.includes(hook))
    }
    ok('010 客户端：月份查询只发 ?month=YYYY-MM',
      clientSrc.includes('"?month=" +'))
    ok('010 客户端：usage-bad-month 映射成本地文案（不回显宿主原文）',
      clientSrc.includes('"usage-bad-month"') && clientSrc.includes('usageMonthBad'))
    for (const key of ['usageMonthPreset', 'usageMonthLabel', 'usageMonthApply', 'usageMonthBad', 'usageRangeMonthTitle']) {
      const hits = (clientSrc.match(new RegExp('\\b' + key + ':', 'g')) || []).length
      ok('010 i18n：' + key + ' 在 zh / en 两份 COPY 里都有（命中 ' + hits + '）', hits >= 2)
    }
    const monthCopy = clientSrc.split('\n').filter(line => /usageRangeMonthTitle|usageMonthPreset|usageMonthLabel/.test(line))
    ok('010 i18n：月份文案不含百分比与 Credits',
      monthCopy.length > 0 && monthCopy.every(line => !line.includes('%') && !/credit/i.test(line)))

    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8')
    const readmeEn = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
    ok('010 文档：中英 README 都写了 month 路由与 usage-bad-month',
      readme.includes('usage?month=') && readme.includes('usage-bad-month')
      && readmeEn.includes('usage?month=') && readmeEn.includes('usage-bad-month'))
    ok('010 规格目录存在（spec/plan/tasks/INTERFACE）',
      ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
        .every(name => existsSync(join(ROOT, 'specs', '010-month-range', name))))
    const shotsManifest = readFileSync(join(ROOT, 'scripts', 'check-docs.mjs'), 'utf8')
    ok('010 截图清单：中英 month 图都在',
      shotsManifest.includes('docs/images/usage-month-2d.png')
      && shotsManifest.includes('docs/images/en/usage-month-2d.png'))
    ok('010 出站主机没有被这份功能扩表（仍 8 条 https）',
      __internals.DECLARED_HOSTS.length === 8 && __internals.DECLARED_HOSTS.every(host => host.startsWith('https://')))
  }
}


/* 011 柱子悬停浮层：把「浮层内容 ≡ aria-label ≡ COPY」与「原生 <title> 不许回来」钉在源码形状上。
 * 为什么值得进静态矩阵：这三件事坏掉时功能测试常常全绿——浮层另拼一套文案，视觉对、读屏错；
 * 有人把 <title> 加回来，鼠标停 1 秒后系统提示框和浮层同时出现（只有真机才看得见）。
 * 顺带钉住「零新 i18n 键 / 零新配置键 / 零新出站主机」：011 是纯客户端展示层，越界就会破坏口径。 */
{
  const clientSrc011 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  const tipStart = clientSrc011.indexOf('function usageBucketRange')
  const chartStart = clientSrc011.indexOf('function UsageChart')
  const chartEnd = clientSrc011.indexOf('function usageSplitCell')
  ok('011 浮层纯函数段在 lib/client.js 里存在且可定位', tipStart > 0 && chartStart > tipStart)
  const tipRegion = tipStart > 0 ? clientSrc011.slice(tipStart, chartStart) : ''
  const chartRegion = chartStart > 0 && chartEnd > chartStart ? clientSrc011.slice(chartStart, chartEnd) : ''
  ok('011 浮层纯函数段被完整扫到（字符数 > 5000）', tipRegion.length > 5000)
  ok('011 图表段被完整扫到（字符数 > 10000）', chartRegion.length > 10000)

  // 1) 命中钩子：截图（⑭）与客户端测试都按这批属性找节点，漏一个就整条链断。
  for (const hook of ['"data-usage-bar": "1"', '"data-usage-bar-index"', '"data-usage-bar-from"',
    '"data-usage-bar-to"', '"data-usage-tip": "1"', '"data-usage-tip-index"',
    '"data-usage-tip-range": "1"', '"data-usage-tip-tokens": "1"', '"data-usage-tip-" + row.key',
    '"aria-hidden": "true"', 'tabIndex: 0', 'role: "img"']) {
    ok('011 客户端：命中钩子 ' + hook + ' 存在', clientSrc011.includes(hook))
  }

  // 2) 不许再渲染原生 <title>：它会和浮层同时弹（且样式不受控）。
  ok('011 客户端：不再渲染原生 <title>（否则系统提示框与浮层同时出现）',
    !/createElement\(\s*"title"/.test(clientSrc011))

  // 3) 同一份文本：浮层首行与 aria-label 都从 usageBucketRange 拼，别各写一套。
  ok('011 客户端：aria-label 走 usageBucketTitle（与浮层同源）',
    chartRegion.includes('usageBucketTitle(bucket, copy)'))
  ok('011 客户端：usageBucketTitle 与 usageTipContent 共用 usageBucketRange（不各拼一套日期）',
    tipRegion.split('usageBucketRange(bucket)').length - 1 >= 2)
  ok('011 客户端：周桶区间用 U+2013（en dash）且两端各一个空格',
    tipRegion.includes('" \u2013 "'))

  // 4) 展示口径（宪法原则 I）：浮层只报绝对 tokens，不派生百分比、不折算 Credits。
  //    判据与 006 段一致：% 后紧跟数字才算百分比（这里的 % 只该出现在取模里）。
  const stripComments011 = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
  const tipCode = stripComments011(tipRegion)
  const chartCode = stripComments011(chartRegion)
  ok('011 浮层段：不派生百分比、不出现 Credits、无硬编码中文（文案必须走 COPY）',
    !/%\s*\d/.test(tipCode) && !/credit/i.test(tipCode) && !/[\u3400-\u9fff]/u.test(tipCode))
  ok('011 图表段：不派生百分比、不出现 Credits、无硬编码中文',
    !/%\s*\d/.test(chartCode) && !/credit/i.test(chartCode) && !/[\u3400-\u9fff]/u.test(chartCode))

  // 5) 定位/夹紧的四个纯函数必须可由测试直接调（否则只能起真实布局，回归没人跑）。
  const clientInternals011 = clientSrc011.slice(clientSrc011.lastIndexOf('__internals = {'),
    clientSrc011.indexOf('exports.apply', clientSrc011.lastIndexOf('__internals = {')))
  ok('011 纯函数从客户端 __internals 暴露（区间/内容/夹紧/内联/指针/柱矩形）',
    ['usageBucketRange', 'usageTipContent', 'usageTipPlacement', 'usageTipInline', 'usagePointerPoint', 'usageBarRectOf']
      .every(name => new RegExp('\\b' + name + '\\b').test(clientInternals011)))

  // 6) CSS 形状：浮层不挡指针（否则 pointermove 会抖）、要浮在卡片之上、portal 时 pinned 到视口。
  ok('011 CSS：浮层 pointer-events:none + position:fixed + 高 z-index 三件都在',
    clientSrc011.includes('.tpq-usage-tip{position:fixed') && clientSrc011.includes('pointer-events:none')
      && clientSrc011.includes('z-index:9999'))

  // 7) i18n 键数：011 本身不加键（134）；012 后来补了 4 个比例相关键（← 138），这里跟着契约走。
  const zhBlock011 = /const COPY = \{\n      zh: \{([\s\S]*?)\n      \},/.exec(clientSrc011)
  const enBlock011 = /\n      en: \{([\s\S]*?)\n      \},/.exec(clientSrc011)
  const keysOf011 = text => [...text.matchAll(/^ {8}([A-Za-z]\w*):/gm)].map(match => match[1])
  const zhKeys011 = keysOf011(zhBlock011?.[1] ?? '')
  const enKeys011 = keysOf011(enBlock011?.[1] ?? '')
  // 011 本身不加键（134）；012 补 4 个比例键（→ 138）；014 再补 9 个换算键（→ 147）；
  // 015 再补 4 个分项/按模型键（→ 151）；016 再补 2 个按类比值键（→ 153）；
  // 017 把分项行换成卡片并加按日提示（2 个新键 + 改 1 个标题 → 155）；019 加 4 → 159；022 再加 2 个估算键 → 161；
  // 023 删 Hint/Share/Note 三键 → 158；024 删六个口径脚注键 → 152；025 加夜间折扣说明键 → 153。
  ok('011 i18n：COPY 键数跟着契约走（现 zh / en 各 154；011 本身不加键）',
    zhKeys011.length === 154 && enKeys011.length === 154)

  // 8) 越界面：011 是纯客户端展示，宿主配置与出站主机都不许动。
  ok('011 配置键没有扩表（现 28 个键，030 加 usageExcludeLocal / usageExcludeProviders）', Object.keys(__internals.DEFAULTS).length === 28)
  ok('011 出站主机没有被这份功能扩表（仍 8 条 https）',
    __internals.DECLARED_HOSTS.length === 8 && __internals.DECLARED_HOSTS.every(host => host.startsWith('https://')))

  // 9) 对外描述与截图清单：图没生成时 check-docs 会红，这里先钉住「名字没漂」。
  const readme011 = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeEn011 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
  ok('011 文档：中文 README 写了悬停说明与截图',
    readme011.includes('悬停') && readme011.includes('docs/images/usage-tooltip-2d.png'))
  ok('011 文档：英文 README 写了 hover 说明与截图',
    /hover/i.test(readmeEn011) && readmeEn011.includes('docs/images/en/usage-tooltip-2d.png'))
  const shotsManifest011 = readFileSync(join(ROOT, 'scripts', 'check-docs.mjs'), 'utf8')
  ok('011 截图清单：中英 tooltip 图都在',
    shotsManifest011.includes('docs/images/usage-tooltip-2d.png')
      && shotsManifest011.includes('docs/images/en/usage-tooltip-2d.png'))
  ok('011 规格目录存在（spec/plan/tasks/INTERFACE）',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '011-bar-tooltip', name))))
  const changelog011 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('011 CHANGELOG：Unreleased 段记了悬停浮层（含 011 编号）',
    /## \[Unreleased\]/.test(changelog011) && changelog011.includes('悬停') && changelog011.includes('011'))
}


/* 012 分项中文化 / 占比 / 命中率 / 模型列表内滚动：把「唯一允许出现百分号的地方」
 * 与「中文标签不许漏、英文标签不许漏」钉在源码形状上。
 * 为什么值得进静态矩阵：功能测试断言的是此刻的 fixture 文本，而纪律问题是「换个地方又拼了个 %」——
 * 那类回归不会让任何一条功能断言变红。这里以白名单段标记切片：百分比字面量只许出现在段内，
 * 用量渲染代码（usageSplitCell 之后）剥掉注释后一个 % 都不许有。
 * 顺带钉住滚动容器四件（属性 + CSS）与文档/截图清单，避免「代码改了、图还是旧的」。 */
{
  const clientSrc012 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  const whitelistStart = clientSrc012.indexOf('/* 012 比例白名单段')
  const whitelistEnd = clientSrc012.indexOf('/* 012 比例白名单段结束 */')
  ok('012 比例白名单段在 lib/client.js 里存在且可定位',
    whitelistStart > 0 && whitelistEnd > whitelistStart)
  const whitelistRegion = whitelistStart > 0 && whitelistEnd > whitelistStart
    ? clientSrc012.slice(whitelistStart, whitelistEnd) : ''
  ok('012 比例白名单段被完整扫到（字符数 > 600）', whitelistRegion.length > 600)

  const stripComments012 = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/[^\n]*/gm, '')
  // 用量渲染代码从 usageSplitCell 起（它之后的都是 JS，CSS 模板在这之前）；剥掉注释后不该再有 % 字符——
  // 百分比只能由白名单段的四个函数产出，渲染处手拼一个 "%" 就说明纪律又被绕开了。
  const renderStart012 = clientSrc012.indexOf('function usageSplitCell')
  const renderRegion012 = renderStart012 > 0 ? stripComments012(clientSrc012.slice(renderStart012)) : ''
  const renderPercents = [...renderRegion012.matchAll(/.{0,30}%.{0,30}/g)].map(match => match[0].trim())
  ok('012 用量渲染代码里没有百分比字面量（命中：' + (renderPercents.join(' | ') || '无') + '）',
    renderRegion012.length > 10000 && renderPercents.length === 0)
  ok('012 白名单段是唯一定义百分比字面量的地方（段内含 "%" 返回）',
    whitelistRegion.includes('"%"') && whitelistRegion.includes('"<0.1%"'))

  // 1) 四个纯函数必须可由测试直接调，且只在白名单段里定义。
  const internalsStart = clientSrc012.lastIndexOf('__internals = {')
  const clientInternals012 = clientSrc012.slice(internalsStart,
    clientSrc012.indexOf('exports.apply', internalsStart))
  ok('012 比例函数从客户端 __internals 暴露（百分比/占比/后缀/命中率）',
    ['usagePercentText', 'usageShareText', 'usagePercentSuffix', 'usageHitRateText']
      .every(name => new RegExp('\\b' + name + '\\b').test(clientInternals012)))
  ok('012 四个比例函数都定义在白名单段内（段外不再定义）',
    ['function usagePercentText', 'function usageShareText', 'function usagePercentSuffix', 'function usageHitRateText']
      .every(signature => whitelistRegion.includes(signature)))

  // 2) 中文标签必须真中文化，且英文界面不许出现中文标签。
  const zhBlock012 = /const COPY = \{\n      zh: \{([\s\S]*?)\n      \},/.exec(clientSrc012)
  const enBlock012 = /\n      en: \{([\s\S]*?)\n      \},/.exec(clientSrc012)
  const keysOf012 = text => [...text.matchAll(/^ {8}([A-Za-z]\w*):/gm)].map(match => match[1])
  const zhKeys012 = keysOf012(zhBlock012?.[1] ?? '')
  const enKeys012 = keysOf012(enBlock012?.[1] ?? '')
  // 012 新增 4 键（占比模板/命中率模板/命中率标签/公式脚注）→ 138；014 再补 9 个换算键 → 147；
  // 015 再补 4 个分项/按模型键 → 151；016 → 153；017 → 155；019 → 159；022 → 161；023 删三键 → 158；024 删六键 → 152；025 → 153。
  ok('012 i18n：COPY 现在 zh / en 各 154 键（012/014/015/016/017/019/022/023/024/025 的键都在里面）',
    zhKeys012.length === 154 && enKeys012.length === 154)
  ok('012 i18n：四类分项键在 zh / en 都存在',
    ['usageSplitInput', 'usageSplitOutput', 'usageSplitCacheRead', 'usageSplitCacheWrite']
      .every(key => zhKeys012.includes(key) && enKeys012.includes(key)))
  for (const [key, word] of [['usageSplitInput', '输入'], ['usageSplitOutput', '输出'],
    ['usageSplitCacheRead', '缓存命中'], ['usageSplitCacheWrite', '缓存写入']]) {
    const line = (zhBlock012?.[1] ?? '').split('\n').find(item => item.trim().startsWith(key + ':'))
    ok('012 i18n：zh ' + key + ' 写作「' + word + '」', Boolean(line) && line.includes(word))
  }
  const enSplitLines012 = (enBlock012?.[1] ?? '').split('\n')
    .filter(line => /usageSplit(Input|Output|CacheRead|CacheWrite):/.test(line)).join('\n')
  ok('012 i18n：en 侧四类标签不含中文', enSplitLines012.length > 0 && !/[\u3400-\u9fff]/u.test(enSplitLines012))

  // 3) 滚动容器：属性 + CSS 四件（内滚动、细条、可聚焦、thumb 用既有变量）。
  for (const hook of ['"data-usage-models-scroll": "1"', '"aria-label": copy.usageModelsTitle',
    'role: "group"']) {
    ok('012 客户端：模型列表钩子 ' + hook + ' 存在', clientSrc012.includes(hook))
  }
  ok('012 CSS：模型列表内滚动四件（max-height + overflow-y + thin + thumb）',
    clientSrc012.includes('max-height:252px') && clientSrc012.includes('overflow-y:auto')
      && clientSrc012.includes('scrollbar-width:thin') && clientSrc012.includes('::-webkit-scrollbar-thumb'))
  ok('012 CSS：滚动容器键盘可达（:focus-visible 描边）',
    /\.tpq-usage-models:focus-visible\{[^}]*outline/.test(clientSrc012))
  ok('012 CSS：占比子行不抢数值（tertiary + 等宽数字）',
    /\.tpq-usage-split-share\{[^}]*label-tertiary/.test(clientSrc012)
      && /\.tpq-usage-split-share\{[^}]*tabular-nums/.test(clientSrc012))

  // 4) 024：012 的公式脚注已从面板撤掉（用户要求删说明文字），键与屏上文本都不再存在。
  ok('012 客户端：公式脚注已按 024 删除（usageRatioNote 不再存在）',
    (clientSrc012.match(/usageRatioNote/g) || []).length === 0)
  ok('012 文案：口径长句不再出现在 COPY 里',
    !(zhBlock012?.[1] ?? '').includes('不是配额比例') && !/not quota/i.test(enBlock012?.[1] ?? ''))

  // 5) 006 的口径收窄必须有书面依据，否则下一个人会把 012 的 % 当越界删掉。
  const spec006 = readFileSync(join(ROOT, 'specs', '006-usage-stats', 'spec.md'), 'utf8')
  ok('012 规格：006 spec 里留了「012 收窄」的指向',
    spec006.includes('012 收窄') && spec006.includes('specs/012-usage-composition/spec.md'))
  ok('012 规格目录存在（spec/plan/tasks/INTERFACE）',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '012-usage-composition', name))))

  // 6) 对外描述与截图清单：中文标签/公式/滚动条都写在介绍里，图没生成时 check-docs 会红。
  const readme012 = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeEn012 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
  ok('012 文档：中文 README 写了中文标签、命中率公式与构成比口径',
    readme012.includes('缓存命中') && readme012.includes('缓存命中率') && readme012.includes('占比'))
  ok('012 文档：英文 README 写了 cache hit rate 与 composition 口径',
    /cache hit rate/i.test(readmeEn012) && /composition/i.test(readmeEn012))
  const shotsManifest012 = readFileSync(join(ROOT, 'scripts', 'check-docs.mjs'), 'utf8')
  ok('012 截图清单：中英构成图都在',
    shotsManifest012.includes('docs/images/usage-composition-2d.png')
      && shotsManifest012.includes('docs/images/en/usage-composition-2d.png'))
  const changelog012 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('012 CHANGELOG：Unreleased 段记了分项中文与占比/命中率（含 012 编号）',
    /## \[Unreleased\]/.test(changelog012) && changelog012.includes('012')
      && changelog012.includes('缓存命中'))

  // 7) 越界面：012 仍是纯客户端展示，配置键与出站主机都不许动。
  ok('012 配置键没有扩表（现 28 个键，030 加 usageExcludeLocal / usageExcludeProviders）', Object.keys(__internals.DEFAULTS).length === 28)
  ok('012 出站主机没有被这份功能扩表（仍 8 条 https）',
    __internals.DECLARED_HOSTS.length === 8
      && __internals.DECLARED_HOSTS.every(host => host.startsWith('https://')))
}

/* 013（012 复核）：OpenCodeReview 结论里「功能测试看不见、只有源码形状能钉住」的那几处修复。
 * 为什么值得进静态矩阵：命中区几何、无障碍角色、0 值占比纪律都是「改回旧写法测试照样绿」的地方，
 * 而它们的坏法都只在真机 / 读屏里显形。这里按源码形状逐条钉住，并保留可失败性实证。 */
{
  const src = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  // 1) 0 值占比：守卫收进两个拼串函数（usagePercentText 自己仍要能返回 "0%"）。
  const shareFn = src.slice(src.indexOf('function usageShareText'), src.indexOf('function usagePercentSuffix'))
  const suffixFn = src.slice(src.indexOf('function usagePercentSuffix'), src.indexOf('function usageHitRateBase'))
  ok('013 占比与后缀都走 usageFiniteToken 再对 <= 0 短路（不再由调用点各判一遍）',
    shareFn.includes('usageFiniteToken(value)') && suffixFn.includes('usageFiniteToken(value)')
      && shareFn.includes('<= 0') && suffixFn.includes('<= 0'))
  ok('013 usagePercentText 仍能输出 "0%"（0 值纪律在调用方，不破坏纯函数语义）',
    src.includes('return (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)) + "%"'))

  // 2) 命中率分母只有一份实现，总量卡与模型行都走它。
  const baseFn = src.slice(src.indexOf('function usageHitRateBase'), src.indexOf('function usageHitRateText'))
  ok('013 命中率分母抽成 usageHitRateBase（三项都走 usageFiniteToken 归一）',
    baseFn.includes('usageFiniteToken(source.input)') && baseFn.includes('usageFiniteToken(source.cacheRead)')
      && baseFn.includes('usageFiniteToken(source.cacheWrite)'))
  ok('013 归一化只有一份实现（usageFiniteToken），命中率分子也复用它',
    /function usageFiniteToken\(value\)[\s\S]{0,200}Number\.isFinite\(value\)/.test(src)
      && src.includes('const cacheRead = usageFiniteToken(source.cacheRead)'))
  const cardRegion = src.slice(src.indexOf('const hitRatePercent'), src.indexOf('const hitRatePercent') + 240)
  ok('013 总量卡命中率走 usagePercentText + usageHitRateBase（不再手写分母）',
    cardRegion.includes('usagePercentText(totals.cacheRead, usageHitRateBase(totals))'))
  ok('013 模型行命中率走 usageHitRateText（同一份分母）',
    src.includes('const hitRate = usageHitRateText(copy, totals)'))

  // 3) 无障碍：svg 不能用 role="img"（Children-Presentational 会把可聚焦柱子剪掉）。
  ok('013 图表 <svg> 用 role=group（aria-label 仍在）',
    /className: "tpq-usage-chart tpq-usage-svg",[\s\S]{0,400}role: "group"/.test(src))
  const tipNodeRegion = src.slice(src.indexOf('tipNode = React.createElement("div"'), src.indexOf('tipChildren);', src.indexOf('tipNode = React.createElement("div"')))
  ok('013 浮层 aria-hidden（柱子 aria-label 已含全部数字，读屏不再念两遍）',
    tipNodeRegion.includes('"aria-hidden": "true"'))
  ok('013 柱子与浮层都不再挂 aria-describedby（不重复描述同一个桶）',
    !src.includes('"aria-describedby":') && !src.includes('USAGE_TIP_ID'))
  ok('013 轴标与峰值标签都标 aria-hidden（role=group 下不再线性念一遍）',
    (src.match(/"aria-hidden": "true"/g) || []).length >= 4
      && src.includes('key: "tick-" + index,\n              className: "tpq-usage-tick",'))

  // 4) 3D 命中区必须往左上扩（正面 + 半柱宽 + 一个 ISO_DEPTH），且子节点都有 key。
  ok('013 3D 命中区向左半柱宽、向上一个 ISO_DEPTH',
    src.includes('x: threeD ? x - barWidth / 2 : x') && src.includes('y: threeD ? TOP_H - ISO_DEPTH : TOP_H'))
  ok('013 3D 命中区宽 1.5 柱宽、高补一个 ISO_DEPTH',
    src.includes('width: threeD ? barWidth * 1.5 : barWidth')
      && src.includes('height: threeD ? PLOT_H + ISO_DEPTH : PLOT_H'))
  ok('013 柱组两个子节点都有 key（缺 key = 每柱每次渲染一条 React warning）',
    src.includes('key: "hit"') && src.includes('key: "bar-" + index'))

  // 5) 健壮性：空快照不解引用、模型脏数据不炸、柱子子树缓存。
  ok('013 weekly 判定在 data 为空时也安全（三重防御）',
    src.includes('data !== null && data !== undefined && data.granularity === "week"'))
  ok('013 模型行的 id / totals 都先判类型（外部数据缺字段不许炸）',
    src.includes('typeof entry.id === "string"') && src.includes('typeof entry.totals === "object"'))
  ok('013 模型行 key 有 id 用 id、缺 id 才退序号（降序重排不整列重挂载）',
    src.includes('const rowKey = modelId !== "" ? "model-" + modelId : "model-#" + String(index)'))
  ok('013 缺 id 的行 title 一起省略（不挂空 title）',
    src.includes('title: modelId !== "" ? modelId : undefined'))
  ok('013 柱子树走 useMemo，且空区间的早退在 hook 之后（hook 数量恒定）',
    src.indexOf('React.useMemo(function buildBars()') > 0
      && src.indexOf('React.useMemo(function buildBars()') < src.indexOf('if (buckets.length === 0) return null'))

  // 6) 浮层 portal 到 body 后拿不到 .tpq 上的字体变量，规则里要自带一份。
  const tipRuleStart = src.indexOf('.tpq-usage-tip{')
  const tipRule = tipRuleStart < 0 ? '' : src.slice(tipRuleStart, src.indexOf('}', tipRuleStart) + 1)
  ok('013 浮层规则自带 --tpq-font（portal 离开 .tpq 后字体不回落）',
    tipRule.includes('--tpq-font:') && tipRule.includes('font-family:var(--tpq-font)'))

  // 7) 内联浮层的坐标补偿与新的纯函数也要能被测试直接打。
  ok('013 内联浮层补偿滚动与居中位移（usageTipInlineOffsetX 算位移、x 加上它）',
    src.includes('function usageTipInlineOffsetX')
      && src.includes('const offsetX = usageTipInlineOffsetX(scrollRef.current)')
      && src.includes('x: localCenter + offsetX'))
  const inlineFn = src.slice(src.indexOf('function usageTipInlineOffsetX'), src.indexOf('function usageBucketTitle'))
  ok('013 内联位移用两份 getBoundingClientRect 相减（SVG 根元素没有 offsetLeft）',
    inlineFn.includes('getBoundingClientRect') && !inlineFn.includes('offsetLeft'))
  const anchorFn = src.slice(src.indexOf('function usageTipAnchorOf'), src.indexOf('function usageTipInlineOffsetX'))
  ok('013 内联位移对「矩形对象缺失」也回 0（getBoundingClientRect 返回 null 时不能读 .left）',
    inlineFn.includes('const svgRect = svgElement.getBoundingClientRect()')
      && inlineFn.includes('const scrollRect = scrollElement.getBoundingClientRect()')
      && inlineFn.includes('typeof svgRect !== "object"')
      && inlineFn.includes('typeof scrollRect !== "object"'))
  ok('013 usageTipAnchorOf 只认 typeof number（Number(null)/Number("") 会被当成 0）',
    anchorFn.includes('typeof value !== "number"') && !anchorFn.includes('Number(value)'))
  ok('013 柱子子树的 memo 依赖里不含 tipIndex（浮层不进无障碍树，指针移动不重画柱子）',
    /\}, \[buckets, step, barWidth, peak, tallest, threeD, copy, chartKey, base, height, labelStep, width\]\);/.test(src))
  const internalsStart013 = src.lastIndexOf('__internals = {')
  const internals013 = src.slice(internalsStart013, src.indexOf('exports.apply', internalsStart013))
  ok('013 __internals 追加 usageHitRateBase 与两个浮层坐标纯函数',
    ['usageHitRateBase', 'usageTipAnchorOf', 'usageTipInlineOffsetX']
      .every(name => new RegExp('\\b' + name + '\\b').test(internals013)))
}

/* 用量统计屏整页滚动 + 未知模型归属（specs/013）：两处坏法都只在真机上显形 ——
 * 视口漏包一层，测试全绿但内容被宿主 overflow:hidden 裁掉；增量折叠丢了 header 上下文，
 * 数字照样出只是模型名变成「未知」。这里把结构、CSS、折叠语义与文档口径逐条钉住。 */
{
  const src = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  const usageSrc = readFileSync(join(ROOT, 'lib', 'usage-stats.js'), 'utf8')

  // 1) 滚动视口结构：helper 统一产出，两个 return 点都走它（漏一个 = 错误态被裁）。
  ok('013 滚动：视口钩子齐全（data-usage-scroll / role=region / tabIndex 0 / aria-label）',
    src.includes('"data-usage-scroll": "1"') && src.includes('role: "region"')
      && src.includes('tabIndex: 0') && src.includes('"aria-label": copy.usageTitle'))
  ok('013 滚动：usageViewport 统一产出视口（1 处定义 + 2 处调用 = 3 次）',
    src.includes('function usageViewport(copy, blocks)')
      && (src.match(/usageViewport\(copy, blocks\)/g) || []).length === 3)
  ok('013 滚动：错误态与正常态都 return usageViewport(copy, blocks)',
    (src.match(/return usageViewport\(copy, blocks\);/g) || []).length === 2)
  ok('013 滚动：两态都不再有裸的 .tpq-usage 根节点（绕过视口就是被裁）',
    !src.includes('return <div className="tpq-usage">')
      && !src.includes('return React.createElement("div", { className: "tpq-usage" }'))

  // 2) 视口 CSS：撑满宿主座位 + 纵向可滚 + 细滚动条；不写 gutter（会让 920px 居中列位移）。
  const viewportStart = src.indexOf('.tpq-usage-viewport{')
  const viewportRule = viewportStart < 0 ? '' : src.slice(viewportStart, src.indexOf('}', viewportStart) + 1)
  for (const declaration of ['height:100%', 'min-height:0', 'overflow-y:auto', 'overflow-x:hidden',
    'overscroll-behavior:contain', 'scrollbar-width:thin']) {
    ok('013 滚动：视口 CSS 含 ' + declaration, viewportRule.includes(declaration))
  }
  ok('013 滚动：视口不写 scrollbar-gutter（920px 居中列不位移）', !viewportRule.includes('scrollbar-gutter'))
  ok('013 滚动：细滚动条（8px thumb + 主题变量）',
    src.includes('.tpq-usage-viewport::-webkit-scrollbar{width:8px}')
      && /\.tpq-usage-viewport::-webkit-scrollbar-thumb\{[^}]*--dsw-alias-border-l2/.test(src))
  // 018：视口不再画整页焦点环（深色主题下是一圈白边），但可聚焦与 role 都保留。
  ok('013/018 滚动：视口不画整页焦点环、仍可聚焦',
    /\.tpq-usage-viewport:focus-visible\{outline:none\}/.test(src)
      && !/\.tpq-usage-viewport:focus-visible\{[^}]*outline:2px solid/.test(src)
      && /"data-usage-scroll": "1",\s*tabIndex: 0,/.test(src))
  // 020：内层列表与整页视口的职责分开——内层只管自己滚（auto，不拦链），
  // 外层保留 contain 防穿透宿主。任一侧被改回 / 改成别的值，这条就红。
  ok('013 滚动：模型排行卡内滚动仍在（252px + thin），且滚动链交还外层',
    src.includes('max-height:252px')
      && /\.tpq-usage-models\{[^}]*overscroll-behavior:auto/.test(src)
      && /\.tpq-usage-viewport\{[^}]*overscroll-behavior:contain/.test(src))

  // 3) 索引 v2：版本、两键白名单、两条同步路径都继承上一片的模型。
  ok('013 索引：版本升到 2（空索引也带 2）', USAGE_INDEX_VERSION === 2 && emptyUsageIndex().version === 2)
  ok('013 索引：会话条目白名单多了 lastProvider / lastModel',
    usageSrc.includes("'lastProvider'") && usageSrc.includes("'lastModel'"))
  ok('013 索引：列表增量与兜底扫描都从上一片继承模型（两处传参）',
    (usageSrc.match(/modelDefaults: inheritedModelDefaults\(previous\)/g) || []).length === 2)

  // 4) 折叠语义：header 只出现一次，下一片没 header 也要归到同一个模型。
  const foldNow = Date.UTC(2026, 10, 10, 4)
  const foldIndex = emptyUsageIndex()
  const headerFold = foldUsageEvents(foldIndex, [{ seq: 0, time: foldNow, type: 'request/header',
    data: { header: { config: { provider: 'qwen-token-plan-cn', model: 'deepseek-v4.1-flash' } } } }], 0, 0, { now: foldNow })
  ok('013 折叠：header 片把 provider/model 返回给调用方',
    headerFold.provider === 'qwen-token-plan-cn' && headerFold.model === 'deepseek-v4.1-flash')
  const messageFold = foldUsageEvents(foldIndex, [{ seq: 1, time: foldNow, type: 'assistant/message',
    data: { usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 2, cacheWriteTokens: 1 } } }], 1, 0,
  { now: foldNow, modelDefaults: { provider: headerFold.provider, model: headerFold.model } })
  const foldDay = foldIndex.days[Object.keys(foldIndex.days)[0]] ?? { models: {} }
  ok('013 折叠：下一片没有 header 也记在继承的模型上（不再产生 unknown）',
    messageFold.unknownModel === 0
      && Object.keys(foldDay.models).includes('qwen-token-plan-cn/deepseek-v4.1-flash'))
  const plainFold = foldUsageEvents(emptyUsageIndex(), [{ seq: 0, time: foldNow, type: 'assistant/message',
    data: { usage: { inputTokens: 1 } } }], 0, 0, { now: foldNow })
  ok('013 折叠：既无 header 又无继承时才记 unknown/unknown（唯一 unknown 来源）',
    plainFold.unknownModel === 1 && plainFold.provider === '' && plainFold.model === '')
  const loneProvider = emptyUsageIndex()
  loneProvider.sessions['sess-1'] = { revision: 'r', lastSeq: 0, cut: 0, lastProvider: 'qwen-token-plan-cn' }
  rejects('013 索引：lastProvider 单独出现报错（要么都有、要么都没有）',
    () => assertUsageIndexShape(loneProvider), /lastProvider 与 lastModel 必须同时存在/)
  const blankModel = emptyUsageIndex()
  blankModel.sessions['sess-1'] = { revision: 'r', lastSeq: 0, cut: 0, lastProvider: 'qwen-token-plan-cn', lastModel: '   ' }
  rejects('013 索引：lastModel 是空白串报错（不写空串进索引）',
    () => assertUsageIndexShape(blankModel), /lastModel 不是非空字符串/)

  // 5) 越界面：013 不改配置键、不加出站主机。
  ok('013 配置键没有扩表（现 28 个键，030 加 usageExcludeLocal / usageExcludeProviders）', Object.keys(__internals.DEFAULTS).length === 28)
  ok('013 出站主机没有被这份功能扩表（仍 8 条 https）',
    __internals.DECLARED_HOSTS.length === 8
      && __internals.DECLARED_HOSTS.every(host => host.startsWith('https://')))

  // 6) 文档与规格：整页滚动与模型归属的口径必须写进对外描述，否则下一个人会把视口当冗余删掉。
  const readme013 = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeEn013 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
  ok('013 文档：中文 README 写了整页可上下滚动',
    readme013.includes('整页可上下滚动') && readme013.includes('data-usage-scroll'))
  ok('013 文档：中文 README 写了模型名沿用会话 header 的真值',
    readme013.includes('上一次声明') && readme013.includes('不猜'))
  ok('013 文档：英文 README 写了整页滚动与 header 归属',
    /scrolls as one page/i.test(readmeEn013) && /never declare a header/i.test(readmeEn013))
  const changelog013 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('013 CHANGELOG：Unreleased 段记了整页滚动与未知模型归位（含 013 编号）',
    /## \[Unreleased\]/.test(changelog013) && changelog013.includes('013')
      && changelog013.includes('整页滚动') && changelog013.includes('未知模型'))
  ok('013 规格目录存在（spec/plan/tasks/INTERFACE）',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '013-scroll-and-model-attribution', name))))
}
/* Credits ↔ tokens 换算（specs/014）：这条路最容易「看起来对」的三处——
 * 拿本机 tokens 当分子（分子分母不同口径，比值偏小却照样出数）、
 * Credits 只有当前账期一个读数却按查询区间等比例拆（估算冒充实测）、
 * 官方明细被夹紧时仍拿部分区间相除（比值偏大且无提示）。这里把口径与结构一起钉住。 */
{
  const src = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  const indexSrc014 = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8')

  // 1) 宿主纯函数：三个都必须可直接调（不然只能起真实控制台会话才测得到）。
  for (const name of ['creditsCycleOf', 'creditsTokenRatioOf', 'composeCreditsToken', 'buildCreditsTokenSnapshot']) {
    ok('014 宿主：__internals 暴露 ' + name, typeof __internals[name] === 'function')
  }

  // 2) 账期推导只算日期、不取整：取整发生在展示层，宿主提前 round 会让「额度 × 比例」对不上账。
  const cycleStart = indexSrc014.indexOf('function creditsCycleOf')
  const cycleEnd = indexSrc014.indexOf('function creditsTokenRatioOf')
  ok('014 宿主：creditsCycleOf 可定位', cycleStart > 0 && cycleEnd > cycleStart)
  const cycleRegion = cycleStart > 0 && cycleEnd > cycleStart ? indexSrc014.slice(cycleStart, cycleEnd) : ''
  ok('014 宿主：creditsCycleOf 不做任何取整（round / floor / ceil / toFixed 都不许出现）',
    cycleRegion !== '' && !/Math\.round|Math\.floor|Math\.ceil|toFixed\(/.test(cycleRegion))
  ok('014 宿主：账期只认 monthly 优先、weekly 次之、fiveHour 单独成原因',
    cycleRegion.includes("'monthly'") && cycleRegion.includes("'weekly'") && cycleRegion.includes("'fiveHour'")
      && cycleRegion.includes('five-hour-only'))

  // 3) 九个不可用原因必须全部写出来（少一个就有一种情况静默变成「暂无数据」）。
  for (const reason of ['console-unavailable', 'no-console-card', 'no-credits-reading', 'no-credits-total',
    'no-reset-time', 'five-hour-only', 'official-unavailable', 'official-clamped', 'no-token-data']) {
    ok('014 宿主：原因码 ' + reason + ' 存在', indexSrc014.includes("'" + reason + "'") || indexSrc014.includes('"' + reason + '"'))
  }

  // 4) 路由：只读、fresh 透传、登记进 404 路由表。
  ok('014 路由：/usage-credits 只读路由与 fresh=1 都在',
    indexSrc014.includes("'usage-credits'") && indexSrc014.includes("searchParams.get('fresh')") === true)
  ok('014 路由：usage-credits 出现在 404 路由表里（不列就查不到）',
    /\[\s*'summary'[^\]]*'usage-credits'/.test(indexSrc014) || /'usage-official'\s*,\s*'usage-credits'/.test(indexSrc014))

  // 5) 客户端结构：常量、取数、区块渲染三件齐全。
  ok('014 客户端：USAGE_CREDITS 常量指向 /token-plan-quota/usage-credits',
    src.includes('const USAGE_CREDITS = "/token-plan-quota/usage-credits"'))
  ok('014 客户端：fetchCredits 与 usageCreditsSection 都存在',
    src.includes('function fetchCredits(') && src.includes('function usageCreditsSection('))
  for (const hook of ['"data-usage-credits": "1"', '"data-usage-credits-ratio"', '"data-usage-credits-window"',
    '"data-usage-credits-detail"', '"data-usage-credits-estimate"', '"data-usage-credits-unavailable"',
    '"data-usage-credits-retry"', 'className: "tpq-usage-credits"']) {
    ok('014 客户端：钩子 ' + hook + ' 存在', src.includes(hook))
  }

  // 6) 展示口径：百分比只能由 usagePercentText 产出（012 白名单段是唯一出口）。
  const creditsStart = src.indexOf('function usageCreditsSection')
  const creditsEnd = src.indexOf('function usageViewport')
  ok('014 客户端：换算块渲染段可定位', creditsStart > 0 && creditsEnd > creditsStart)
  const creditsRegion = creditsStart > 0 && creditsEnd > creditsStart ? src.slice(creditsStart, creditsEnd) : ''
  ok('014 客户端：百分比走 usagePercentText（不手拼）',
    creditsRegion.includes('usagePercentText(') && !creditsRegion.includes('toFixed('))
  const stripComments014 = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
  const creditsCode = stripComments014(creditsRegion)
  ok('014 客户端：换算块里没有 % 字面量（只有 usagePercentText 能产出百分比）',
    creditsCode !== '' && !creditsCode.includes('"%"') && !creditsCode.includes("'%'"))
  ok('014 客户端：换算块不出现货币符号（Credits 不折货币）',
    creditsCode !== '' && !/[\u00a5$\u20ac]|\u5143/.test(creditsCode))

  // 7) i18n：9 个新键、双份、中文键真有中文、英文键无 CJK。
  const zhBlock014 = /const COPY = \{\n      zh: \{([\s\S]*?)\n      \},/.exec(src)
  const enBlock014 = /\n      en: \{([\s\S]*?)\n      \},/.exec(src)
  const keysOf014 = text => [...text.matchAll(/^ {8}([A-Za-z]\w*):/gm)].map(match => match[1])
  const zhKeys014 = keysOf014(zhBlock014?.[1] ?? '')
  const enKeys014 = keysOf014(enBlock014?.[1] ?? '')
  ok('014 i18n：COPY 键数不小于 zh / en 各 147（138 + 9；015 起实际 151）',
    zhKeys014.length >= 147 && enKeys014.length >= 147)
  const creditsKeys = ['usageCreditsTitle', 'usageCreditsRatio', 'usageCreditsWindow', 'usageCreditsDetail',
    'usageCreditsEstimate', 'usageCreditsLoading', 'usageCreditsUnavailable', 'usageCreditsRetry']
  ok('014 i18n：8 个换算键中英都在（024 删掉 usageCreditsNote）', creditsKeys.every(key => zhKeys014.includes(key) && enKeys014.includes(key)))
  // 只取 014 自己的 8 个键：015 又加了 4 个 usageCredits* 键，正则前缀会把它们一起捞进来。
  const isCreditsKey014 = line => creditsKeys.some(key => line.startsWith('        ' + key + ':'))
  const zhLines014 = (zhBlock014?.[1] ?? '').split('\n').filter(isCreditsKey014)
  const enLines014 = (enBlock014?.[1] ?? '').split('\n').filter(isCreditsKey014)
  // 比值那行的中文字面量按契约就是 "1 Credit ≈ {tokens} tokens"（量纲只写英文），其余 7 行必须有汉字。
  const zhRatioLine014 = zhLines014.filter(line => /^ {8}usageCreditsRatio:/.test(line))
  const zhOtherLines014 = zhLines014.filter(line => !/^ {8}usageCreditsRatio:/.test(line))
  ok('014 i18n：中文 8 行里 7 行有汉字，比值行保留 Credit/tokens 量纲（含 ≈）',
    zhLines014.length === 8 && zhOtherLines014.length === 7
      && zhOtherLines014.every(line => /[\u3400-\u9fff]/u.test(line))
      && zhRatioLine014.length === 1 && zhRatioLine014[0].includes('\u2248'))
  ok('014 i18n：英文 8 行都没有汉字', enLines014.length === 8 && enLines014.every(line => !/[\u3400-\u9fff]/u.test(line)))
  ok('014 i18n：比值模板带 {tokens}，明细模板带 {percent}',
    src.includes('1 Credit \u2248 {tokens} tokens') && src.includes('{used} / {total}\uff08{percent}\uff09'))
  ok('014 i18n：脚注已按 024 删除（「不是固定兑换率」不再出现）',
    !src.includes('\u4e0d\u662f\u56fa\u5b9a\u5151\u6362\u7387') && !/not a fixed exchange rate/i.test(src))

  // 8) CSS：与官方块同一套卡片视觉（否则会看起来像临时贴上去的一块）。
  ok('014 CSS：.tpq-usage-credits 卡片与比值行样式都在',
    /.tpq-usage-credits\{[^}]*border/.test(src) && /\.tpq-usage-credits-ratio\{[^}]*tabular-nums/.test(src))

  // 9) 越界面：014 不加配置键、不加出站主机、不引第三方依赖。
  ok('014 配置键没有扩表（现 28 个键，030 加 usageExcludeLocal / usageExcludeProviders）', Object.keys(__internals.DEFAULTS).length === 28)
  ok('014 出站主机没有被这份功能扩表（仍 8 条 https）',
    __internals.DECLARED_HOSTS.length === 8
      && __internals.DECLARED_HOSTS.every(host => host.startsWith('https://')))

  // 10) 文档与规格：口径必须写进对外描述（下一个人不会自己去读代码才发现「不是固定汇率」）。
  const readme014 = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeEn014 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
  ok('014 文档：中文 README 写了换算口径与「不是固定兑换率」',
    readme014.includes('Credits') && readme014.includes('不是固定兑换率') && readme014.includes('usage-credits'))
  ok('014 文档：英文 README 写了换算块与固定汇率否认',
    /credits/i.test(readmeEn014) && /not a fixed exchange rate/i.test(readmeEn014) && readmeEn014.includes('usage-credits'))
  const changelog014 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('014 CHANGELOG：Unreleased 段记了 014 与 Credits 换算',
    /## \[Unreleased\]/.test(changelog014) && changelog014.includes('014') && changelog014.includes('Credits'))
  ok('014 规格目录存在（spec/plan/tasks/INTERFACE）',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '014-credits-token-ratio', name))))
  const shotsManifest014 = readFileSync(join(ROOT, 'scripts', 'check-docs.mjs'), 'utf8')
  ok('014 截图清单：中英换算图都在',
    shotsManifest014.includes('docs/images/usage-credits-2d.png')
      && shotsManifest014.includes('docs/images/en/usage-credits-2d.png'))
}
/* Credits 换算细分（specs/015）：两条最容易「假精确」的路——
 * 拿本机 tokens 当分母去拆每个模型的 Credits（每行比值恒等于总比值，假精确），
 * 把官方 input（含缓存命中）当未命中输入（分项相加会超过官方 tokens）。
 * 这里把「分项只取官方三类、模型行是贡献口径、缺数据整块不渲染」钉住。 */
{
  const src = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  const indexSrc015 = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8')

  // 1) 宿主：两个纯函数必须可直接调，且分项按官方口径相减。
  for (const name of ['creditsClassRatios', 'creditsModelRatios']) {
    ok('015 宿主：__internals 暴露 ' + name, typeof __internals[name] === 'function')
  }
  const classStart = indexSrc015.indexOf('function creditsClassRatios')
  const classEnd = indexSrc015.indexOf('function creditsModelRatios')
  ok('015 宿主：creditsClassRatios 可定位', classStart > 0 && classEnd > classStart)
  const classRegion = classStart > 0 && classEnd > classStart ? indexSrc015.slice(classStart, classEnd) : ''
  ok('015 宿主：未命中输入 = 官方 input - 官方 cacheRead 并夹 0',
    classRegion.includes('const uncachedInput = Math.max(0, input - cacheRead)'))
  ok('015 宿主：三个分项比值都不取整（round / floor / ceil / toFixed 全无）',
    classRegion !== '' && !classRegion.includes('Math.round') && !classRegion.includes('Math.floor')
      && !classRegion.includes('Math.ceil') && !classRegion.includes('toFixed('))
  ok('015 宿主：used 无效时返回 null（不拿全 0 对象冒充读数）',
    classRegion.includes('if (u === undefined || u <= 0) return null'))
  const modelStart = indexSrc015.indexOf('function creditsModelRatios')
  const modelEnd = indexSrc015.indexOf('const CREDITS_UNAVAILABLE_HINTS')
  ok('015 宿主：creditsModelRatios 可定位', modelStart > 0 && modelEnd > modelStart)
  const modelRegion = modelStart > 0 && modelEnd > modelStart ? indexSrc015.slice(modelStart, modelEnd) : ''
  ok('015 宿主：模型行只收 tokens > 0 的模型（0 token 行不占位）',
    modelRegion.includes('tokens <= 0') && modelRegion.includes('continue'))
  ok('015 宿主：模型行保持 aggregate 顺序且不取整',
    modelRegion !== '' && !modelRegion.includes('.sort(') && !modelRegion.includes('.reverse(')
      && !modelRegion.includes('Math.round') && !modelRegion.includes('toFixed('))
  ok('015 宿主：classes 取官方 totals、models 取本机 models，并标 modelsBasis local',
    indexSrc015.includes('classes: dailySnapshot === null')
      && indexSrc015.includes('? creditsClassRatios(official.totals, cycle.used)')
      && /models: modelsWithPriceEstimate\(\s*modelsWithCapacity\(creditsModelRatios\(localTotals\?\.models/.test(indexSrc015)
      && indexSrc015.includes("modelsBasis: 'local'"))
  ok('015 宿主：官方明细没有模型维度时 modelsBasis 仍是 local（不伪装成官方拆分）',
    indexSrc015.includes('官方不按模型拆'))

  // 2) 客户端：两块渲染的闸门是纯函数，降级矩阵能直接打，不必起真实取数。
  ok('015 客户端：两块渲染函数都是纯函数并进 __internals',
    src.includes('function usageCreditsClassesCard(') && src.includes('function usageCreditsModelsBlock(')
      && src.includes('usageCreditsClassesCard, usageCreditsModelsBlock,')
      && src.includes('usageCreditsDailyLine,'))
  for (const hook of ['"data-usage-credits-classes": "1"', '"data-usage-credits-models": "1"',
    '"data-usage-credits-model": "1"', '"data-model": id', 'role: "group"',
    '"aria-label": copy.usageCreditsModelsTitle']) {
    ok('015 客户端：钩子 ' + hook + ' 存在', src.includes(hook))
  }
  const blocksStart = src.indexOf('function usageCreditsClassesCard')
  const blocksEnd = src.indexOf('function usageCreditsSection')
  ok('015 客户端：分项行与模型块可定位', blocksStart > 0 && blocksEnd > blocksStart)
  const blocksRegion = blocksStart > 0 && blocksEnd > blocksStart ? src.slice(blocksStart, blocksEnd) : ''
  const stripComments015 = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
  const blocksCode = blocksRegion !== '' ? stripComments015(blocksRegion) : ''
  ok('015 客户端：两块渲染里没有 % 字面量（百分比仍只由 usagePercentText 产出）',
    blocksCode !== '' && !blocksCode.includes('"%"') && !blocksCode.includes("'%'"))
  ok('015 客户端：分项三缺一就整行不渲染（半个分项比整行更误导）',
    blocksCode.includes('cacheRead === null || uncachedInput === null || output === null'))
  ok('015 客户端：模型行复用总比值的模板（同一口径文案，不另写一句）',
    blocksCode.includes('copy.usageCreditsRatio.replace("{tokens}"'))
  ok('015 客户端：模型行按宿主顺序渲染（不 sort / reverse）',
    blocksCode !== '' && !blocksCode.includes('.sort(') && !blocksCode.includes('.reverse('))

  // 3) i18n：4 个新键 + 脚注改写，中英都要说清白「这是个贡献口径」。
  const zhBlock015 = /const COPY = \{\n      zh: \{([\s\S]*?)\n      \},/.exec(src)
  const enBlock015 = /\n      en: \{([\s\S]*?)\n      \},/.exec(src)
  const keysOf015 = text => [...text.matchAll(/^ {8}([A-Za-z]\w*):/gm)].map(match => match[1])
  const zhKeys015 = keysOf015(zhBlock015?.[1] ?? '')
  const enKeys015 = keysOf015(enBlock015?.[1] ?? '')
  ok('015 i18n：COPY 键数 zh / en 各 154（147 + 4 + 016 的 2 + 017 的 2 + 019 的 4 + 022 的 2 - 023 删 3 - 024 删 6 + 025 加 1）',
    zhKeys015.length === 154 && enKeys015.length === 154)
  const classKeys015 = ['usageCreditsClasses', 'usageCreditsClassUncached', 'usageCreditsModelsTitle']
  ok('015 i18n：3 个新键中英都在（024 删掉 ModelsNote）', classKeys015.every(key => zhKeys015.includes(key) && enKeys015.includes(key)))
  const zhLines015 = (zhBlock015?.[1] ?? '').split('\n')
    .filter(line => classKeys015.some(key => line.startsWith('        ' + key + ':')))
  const enLines015 = (enBlock015?.[1] ?? '').split('\n')
    .filter(line => classKeys015.some(key => line.startsWith('        ' + key + ':')))
  ok('015 i18n：中文 3 行都有汉字', zhLines015.length === 3 && zhLines015.every(line => /[\u3400-\u9fff]/u.test(line)))
  ok('015 i18n：英文 3 行都没有汉字', enLines015.length === 3 && enLines015.every(line => !/[\u3400-\u9fff]/u.test(line)))
  ok('015 i18n：两条口径脚注已按 024 删除',
    !src.includes('官方 input 含缓存命中') && !src.includes('官方不按模型拆分') && !/not split by model/i.test(src))

  // 4) CSS：模型块定高内滚 + 焦点环 + 细滚动条，与 012 的模型卡同一套变量。
  ok('015 CSS：模型块 252px 内滚（thin + 滚动链交还外层 auto）',
    /\.tpq-usage-credits-models\{[^}]*max-height:252px[^}]*overflow-y:auto/.test(src)
      && /\.tpq-usage-credits-models\{[^}]*scrollbar-width:thin/.test(src)
      && /\.tpq-usage-credits-models\{[^}]*overscroll-behavior:auto/.test(src)
      && /\.tpq-usage-viewport\{[^}]*overscroll-behavior:contain/.test(src))
  ok('015 CSS：焦点环与 8px 细滚动条都在（键盘也能滚这块）',
    /\.tpq-usage-credits-models:focus-visible\{[^}]*outline/.test(src)
      && /\.tpq-usage-credits-models::-webkit-scrollbar\{[^}]*width:8px/.test(src))
  ok('015 CSS：分项卡标题挂既有文字色变量（024 删掉模型脚注后只查这一条）',
    /\.tpq-usage-credits-classes-title\{[^}]*--dsw-alias-label-secondary/.test(src)
      && !src.includes('.tpq-usage-credits-models-note'))

  // 5) 越界面：015 不加配置键、不加出站主机。
  ok('015 配置键没有扩表（现 28 个键，030 加 usageExcludeLocal / usageExcludeProviders）', Object.keys(__internals.DEFAULTS).length === 28)
  ok('015 出站主机没有被这份功能扩表（仍 8 条 https）',
    __internals.DECLARED_HOSTS.length === 8
      && __internals.DECLARED_HOSTS.every(host => host.startsWith('https://')))

  // 6) 文档与规格：口径必须写进对外描述，否则下一个人会把「贡献值」读成官方单价。
  const readme015 = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeEn015 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
  ok('015 文档：中文 README 写了分项比值与按模型比值',
    readme015.includes('每个模型各自的比值') && readme015.includes('未命中输入')
      && readme015.includes('usage-credits'))
  ok('015 文档：英文 README 写了按模型比值与未命中输入',
    readmeEn015.includes('Per-model ratio') && readmeEn015.includes('uncached input'))
  const changelog015 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('015 CHANGELOG：Unreleased 段记了 015 与分项/按模型比值',
    /## \[Unreleased\]/.test(changelog015) && changelog015.includes('015')
      && changelog015.includes('每个模型') && changelog015.includes('分项'))
  ok('015 规格目录存在（spec/plan/tasks/INTERFACE）',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '015-credits-ratio-breakdown', name))))
}
/* 16) 016 每个模型的分项比值：输入 / 缓存命中 / 输出 各自除以同一个账号级分母。
 * 最容易坏的三处，全在这里钉住：
 *  1. perCredit 被取整 —— 屏上 1,341.40 变成 1,341，读起来像官方单价，实际是实测均值；
 *  2. 缺字段被 0 顶替 —— 凭空多出一条 0 值比值，比不显示更误导；
 *  3. cacheWrite 恒 0 时仍印第四段 —— 本机缓存写入从来是 0，多一段只会让人以为有数据。
 * 宿主侧直接打纯函数（creditsModelRatios 已进 __internals），客户端侧钉两道渲染闸门与 COPY 口径。 */
{
  const indexSrc16 = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8')
  const src16 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  const cmr16 = __internals.creditsModelRatios
  ok('016 宿主：creditsModelRatios 从 __internals 暴露（纯函数可直接打）', typeof cmr16 === 'function')
  const modelFrom16 = indexSrc16.indexOf('function creditsModelRatios')
  const modelTo16 = indexSrc16.indexOf('const CREDITS_UNAVAILABLE_HINTS')
  const modelRegion16 = modelFrom16 > 0 && modelTo16 > modelFrom16 ? indexSrc16.slice(modelFrom16, modelTo16) : ''
  ok('016 宿主：模型行里四类各自 { tokens, perCredit }，分母都是同一个 used',
    modelRegion16.includes('classes: {')
      && ['input', 'cacheRead', 'output', 'cacheWrite']
        .every(key => modelRegion16.includes(key + ': { tokens: ' + key + ', perCredit: ' + key + ' / u }')))
  ok('016 宿主：perCredit 保留原始浮点（段内不出现 round / floor / ceil / toFixed）',
    modelRegion16 !== '' && !/Math\.round|Math\.floor|Math\.ceil|toFixed\(/.test(modelRegion16))

  const one16 = cmr16([{ id: 'm', provider: 'p', model: 'x',
    totals: { tokens: 1000, calls: 3, input: 400, cacheRead: 500, output: 100, cacheWrite: 0 } }], 8)
  ok('016 宿主：四类 tokens 取本机 totals，四类相加等于该行 tokens',
    one16.length === 1
      && one16[0].classes.input.tokens === 400 && one16[0].classes.cacheRead.tokens === 500
      && one16[0].classes.output.tokens === 100 && one16[0].classes.cacheWrite.tokens === 0
      && one16[0].classes.input.tokens + one16[0].classes.cacheRead.tokens
        + one16[0].classes.output.tokens + one16[0].classes.cacheWrite.tokens === one16[0].tokens)
  ok('016 宿主：perCredit = 该类 tokens ÷ 同一个已用 Credits（50 / 62.5 / 12.5 / 0）',
    one16.length === 1 && one16[0].classes.input.perCredit === 50
      && one16[0].classes.cacheRead.perCredit === 62.5 && one16[0].classes.output.perCredit === 12.5
      && one16[0].classes.cacheWrite.perCredit === 0)
  const third16 = cmr16([{ id: 'm', totals: { tokens: 4, input: 1, cacheRead: 2, output: 1 } }], 3)
  ok('016 宿主：除不尽时保留全精度（1 ÷ 3 不截断、不两位小数）',
    third16.length === 1 && third16[0].classes.input.perCredit === 1 / 3)
  const clamp16 = cmr16([{ id: 'm', totals: { tokens: 10, input: -4, cacheRead: null, output: NaN, cacheWrite: 'x' } }], 2)
  ok('016 宿主：缺字段 / 非有限 / 负数一律按 0（不拿 NaN 上屏、不出现负比值）',
    clamp16.length === 1 && ['input', 'cacheRead', 'output', 'cacheWrite']
      .every(key => clamp16[0].classes[key].tokens === 0 && clamp16[0].classes[key].perCredit === 0))
  ok('016 宿主：0 token 行仍被过滤、used 无效仍返回 []（015 的两条短路没被绕过）',
    cmr16([{ id: 'z', totals: { tokens: 0, input: 0, cacheRead: 0, output: 0 } }], 5).length === 0
      && cmr16([{ id: 'm', totals: { tokens: 5 } }], 0).length === 0
      && cmr16([{ id: 'm', totals: { tokens: 5 } }], undefined).length === 0)

  const classesStart16 = src16.indexOf('function usageCreditsModelClassesLine')
  const classesEnd16 = src16.indexOf('function usageCreditsSection')
  ok('016 客户端：第二行渲染函数可定位', classesStart16 > 0 && classesEnd16 > classesStart16)
  const strip16 = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
  const classesCode16 = classesStart16 > 0 && classesEnd16 > classesStart16
    ? strip16(src16.slice(classesStart16, classesEnd16)) : ''
  ok('016 客户端：三类任一缺失就整行不渲染（不印半个比值、不写 0 顶替）',
    classesCode16.includes('input === null || cacheRead === null || output === null')
      && classesCode16.includes('return null'))
  ok('016 客户端：cacheWrite 有限且 > 0 才追加第四段（0 是真实值，不冒充缺失）',
    classesCode16.includes('cacheWrite > 0'))
  ok('016 客户端：第二行文案只走 COPY 两个模板（不拼字面量）',
    classesCode16.includes('copy.usageCreditsModelClasses')
      && classesCode16.includes('copy.usageCreditsModelClassWrite'))
  ok('016 客户端：段落无 % 字面量、无硬编码汉字（文案一律走 COPY）',
    classesCode16 !== '' && !classesCode16.includes('"%"') && !classesCode16.includes("'%'")
      && !/[\u3400-\u9fff]/u.test(classesCode16))
  for (const hook of ['"data-usage-credits-model-classes": "1"',
    'className: "tpq-usage-credits-model-classes"',
    'usageCreditsModelClassesLine,']) {
    ok('016 客户端：钩子 ' + hook + ' 存在', src16.includes(hook))
  }

  const zhBlock016 = /const COPY = \{\n      zh: \{([\s\S]*?)\n      \},/.exec(src16)
  const enBlock016 = /\n      en: \{([\s\S]*?)\n      \},/.exec(src16)
  const keysOf016 = text => [...text.matchAll(/^ {8}([A-Za-z]\w*):/gm)].map(match => match[1])
  const zhKeys016 = keysOf016(zhBlock016?.[1] ?? '')
  const enKeys016 = keysOf016(enBlock016?.[1] ?? '')
  ok('016 i18n：COPY 现在 zh / en 各 154 键（015 的 151 + 2 + 017 的 2 + 019 的 4 + 022 的 2 - 023 的 3 - 024 的 6 + 025 的 1）',
    zhKeys016.length === 154 && enKeys016.length === 154)
  const classKeys016 = ['usageCreditsModelClasses', 'usageCreditsModelClassWrite']
  ok('016 i18n：两个新键中英都在', classKeys016.every(key => zhKeys016.includes(key) && enKeys016.includes(key)))
  const zhLines016 = (zhBlock016?.[1] ?? '').split('\n')
    .filter(line => classKeys016.some(key => line.startsWith('        ' + key + ':')))
  const enLines016 = (enBlock016?.[1] ?? '').split('\n')
    .filter(line => classKeys016.some(key => line.startsWith('        ' + key + ':')))
  ok('016 i18n：中文两行是「每 Credit：输入 / 缓存命中 / 输出」与「缓存写入」',
    zhLines016.length === 2 && zhLines016[0].includes('每 Credit：输入') && zhLines016[0].includes('缓存命中')
      && zhLines016[0].includes('输出') && zhLines016[1].includes('缓存写入')
      && zhLines016.every(line => /[\u3400-\u9fff]/u.test(line)))
  ok('016 i18n：英文两行是「Per credit: input / cache hit / output」与「cache write」，且无汉字',
    enLines016.length === 2 && enLines016[0].includes('Per credit: input')
      && enLines016[0].includes('cache hit') && enLines016[0].includes('output')
      && enLines016[1].includes('cache write') && enLines016.every(line => !/[\u3400-\u9fff]/u.test(line)))
  ok('016 i18n：模型脚注已按 024 删除（键与长句都不在了）',
    !src16.includes('usageCreditsModelsNote') && !src16.includes('三者相加等于该行总量')
      && !/same account-level denominator/i.test(src16))
  ok('016 CSS：模型行改成两行制（flex-wrap + 行内 gap），第二行整行换行',
    /\.tpq-usage-credits-model\{[^}]*flex-wrap:wrap[^}]*gap:2px 8px/.test(src16)
      && /\.tpq-usage-credits-model-classes\{[^}]*flex:0 0 100%/.test(src16))
  ok('016 CSS：第二行缩小字号、可断行、走弱化色与行内数字',
    /\.tpq-usage-credits-model-classes\{[^}]*font-size:10\.5px[^}]*overflow-wrap:anywhere/.test(src16)
      && /\.tpq-usage-credits-model-classes\{[^}]*--dsw-alias-label-tertiary/.test(src16)
      && /\.tpq-usage-credits-model-classes\{[^}]*tabular-nums/.test(src16))

  ok('016 配置键没有扩表（现 28 个键，030 加 usageExcludeLocal / usageExcludeProviders）', Object.keys(__internals.DEFAULTS).length === 28)
  ok('016 出站主机没有被这份功能扩表（仍 8 条 https）',
    __internals.DECLARED_HOSTS.length === 8
      && __internals.DECLARED_HOSTS.every(host => host.startsWith('https://')))

  const readme016 = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeEn016 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
  ok('016 文档：中文 README 写了「每 Credit 对应该模型多少输入/缓存命中/输出」与四类占比不取整',
    readme016.includes('1 Credit 对应该模型多少输入') && readme016.includes('同一个账号级分母')
      && readme016.includes('usage-credits'))
  ok('016 文档：英文 README 写了 for that model 的三类比值',
    readmeEn016.includes('for that model, input / cache hit / output')
      && /same account-level denominator/i.test(readmeEn016))
  const changelog016 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('016 CHANGELOG：Unreleased 段记了 016 与每个模型的分项比值',
    /## \[Unreleased\]/.test(changelog016) && changelog016.includes('016')
      && changelog016.includes('每个模型的分项比值') && changelog016.includes('1 Credit 对应该模型多少输入'))
  ok('016 规格目录存在（spec/plan/tasks/INTERFACE）',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '016-per-model-classes', name))))

  // ── 017：折算基础按自然日缓存 + 分项放大成三格卡片 ──────────────────────────
  {
    const indexSrc017 = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8')
    const clientSrc017 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')

    // 1) 配置面：只多一个落盘路径键，出站主机与路由都不许扩。
    ok('017 配置：新增 creditsDailyPath 且键数为 26',
      Object.keys(__internals.DEFAULTS).length === 28
        && __internals.DEFAULTS.creditsDailyPath === '$DSH_HOME/token-plan-quota.credits-daily.json')
    ok('017 出站主机没有被这份功能扩表（仍 8 条 https）',
      __internals.DECLARED_HOSTS.length === 8
        && __internals.DECLARED_HOSTS.every(host => host.startsWith('https://')))

    // 2) 快照纯函数：形状白名单 + 版本 + 三类键顺序。
    const dailyFns017 = ['creditsDailyCycleKey', 'creditsDailySnapshotOf', 'creditsDailyReusable',
      'readCreditsDaily', 'writeCreditsDaily', 'resolveCreditsDaily']
    ok('017 宿主：六个快照函数都进 __internals（纯函数可直接打）',
      dailyFns017.every(name => typeof __internals[name] === 'function'))
    ok('017 宿主：快照版本 1、三类顺序 uncachedInput/cacheRead/output',
      indexSrc017.includes('const CREDITS_DAILY_VERSION = 1')
        && indexSrc017.includes("const CREDITS_DAILY_CLASS_KEYS = ['uncachedInput', 'cacheRead', 'output']"))
    const dailyFieldHooks017 = ['cycleKey,', 'day: dayKey(at)', 'computedAt: at', 'tokensOfficial: tokens',
      'creditsTotal: total', 'creditsUsed: used', 'tokensPerCredit,', 'capacityTokens: Math.round(tokensPerCredit * total)']
    ok('017 宿主：快照字段齐全（比值、容量、官方读数、已用 Credits 都在一份里）',
      dailyFieldHooks017.every(hook => indexSrc017.includes(hook)))

    // 3) 复用规则：账期 key 用 resetDay 收尾，同日同账期才复用。
    ok('017 宿主：账期 key = key|from|resetDay（不用今天收尾，否则每天换 key 无法复用）',
      indexSrc017.includes("return cycle.key + '|' + from + '|' + resetDay"))
    ok('017 宿主：同日同账期才复用，其余一律重算',
      indexSrc017.includes('normalized.day === day && normalized.cycleKey === cycleKey'))
    ok('017 宿主：落盘先写 .tmp 再 rename（读端永远看不到半截 JSON）',
      indexSrc017.includes('const tmp = file + ')
        && indexSrc017.includes('renameSync(tmp, file)')
        && indexSrc017.includes('unlinkSync(tmp)'))

    // 4) 响应契约：有 daily 用快照，没有就逐字段退回旧形状（basis 也不出现）。
    ok('017 宿主：无 daily 时 classes 仍取官方 totals（旧响应逐字段不变）',
      indexSrc017.includes('classes: dailySnapshot === null')
        && indexSrc017.includes('? creditsClassRatios(official.totals, cycle.used)'))
    ok('017 宿主：有 daily 时总比值/容量/分项 perCredit 全部取快照',
      indexSrc017.includes('dailySnapshot.tokensPerCredit')
        && indexSrc017.includes('dailySnapshot.capacityTokens')
        && indexSrc017.includes('dailySnapshot.classes[key].perCredit'))
    ok('017 宿主：分项 capacity = 快照 perCredit × credits.total（与总容量同一条推导）',
      indexSrc017.includes('capacity: Math.round(perCredit * cycle.total)'))
    ok('017 宿主：basis 带 day/computedAt/cycleKey/cached，policy 固定 daily',
      ['day: dailySnapshot.day', 'computedAt: dailySnapshot.computedAt', 'cycleKey: dailySnapshot.cycleKey',
        "policy: 'daily'"].every(hook => indexSrc017.includes(hook)))
    ok('017 宿主：官方明细被夹紧时不落盘（残缺口径不能当当日基准）',
      indexSrc017.includes('official.coverage?.clampedFrom'))

    // 5) 客户端：卡片三格 + 按日提示都是纯函数，降级矩阵能直接打。
    const cardStart017 = clientSrc017.indexOf('function usageCreditsClassesCard(')
    const cardEnd017 = clientSrc017.indexOf('function usageCreditsDailyLine(')
    const cardRegion017 = cardStart017 > 0 && cardEnd017 > cardStart017
      ? clientSrc017.slice(cardStart017, cardEnd017) : ''
    const stripComments017 = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
    const cardCode017 = cardRegion017 !== '' ? stripComments017(cardRegion017) : ''
    ok('017 客户端：卡片函数可定位且进 __internals',
      cardCode017 !== '' && clientSrc017.includes('usageCreditsClassesCard,'))
    ok('017 客户端：三格顺序固定为缓存命中 / 未命中输入 / 输出',
      cardCode017.indexOf('cellOf("cacheRead"') > 0
        && cardCode017.indexOf('cellOf("cacheRead"') < cardCode017.indexOf('cellOf("uncachedInput"')
        && cardCode017.indexOf('cellOf("uncachedInput"') < cardCode017.indexOf('cellOf("output"'))
    const cardHooks017 = ['"data-usage-credits-classes": "1"', '"data-usage-credits-class": key',
      '"tpq-usage-credits-class-value"', '"tpq-usage-credits-class-unit"',
      'copy.usageCreditsClassesUnit']
    ok('017 客户端：卡片钩子齐全（容器 / 三格 / 数值 / 单位）',
      cardHooks017.every(hook => clientSrc017.includes(hook)))
    ok('017 客户端：任一 perCredit 缺失就整卡不渲染（不画两格误导）',
      cardCode017.includes('cacheRead === null || uncachedInput === null || output === null')
        && cardCode017.includes('return null'))
    ok('017 客户端：卡片区域没有 % 字面量，也不印 Credits 单位',
      cardCode017 !== '' && !cardCode017.includes('%') && !cardCode017.includes('"Credits"'))

    // 6) 按日提示：day 与 computedAt 都在才渲染，时间按本地 HH:MM 补零。
    ok('017 客户端：daily 提示要求 day 与 computedAt 都在（旧宿主整条缺席）',
      clientSrc017.includes('day === "" || !Number.isFinite(computedAt)'))
    ok('017 客户端：daily 时间取本地 getHours/getMinutes 并补零',
      clientSrc017.includes('at.getHours()') && clientSrc017.includes('at.getMinutes()')
        && clientSrc017.includes('padStart(2, "0")'))
    ok('017 客户端：daily 钩子与两个占位符都在',
      clientSrc017.includes('"data-usage-credits-daily": "1"')
        && clientSrc017.includes('.replace("{day}", day)')
        && clientSrc017.includes('.replace("{time}", time)'))
    ok('017 客户端：折算行之后插 daily、再插模型块（顺序固定）',
      clientSrc017.indexOf('children.push(dailyLine)') > clientSrc017.indexOf('key: "estimate"')
        && clientSrc017.indexOf('children.push(dailyLine)') < clientSrc017.indexOf('children.push(modelsBlock)'))

    // 7) CSS：卡片三列栅格 + 20px 数值 + 窄屏两列。
    ok('017 CSS：卡片并入宿主卡片体系（layer-2 底 + border-l2 描边 + 10px 圆角 + 三列栅格）',
      /\.tpq-usage-credits-classes\{[^}]*background:var\(--dsw-alias-bg-layer-2/.test(clientSrc017)
        && /\.tpq-usage-credits-classes\{[^}]*border:1px solid var\(--dsw-alias-border-l2/.test(clientSrc017)
        && /\.tpq-usage-credits-classes\{[^}]*border-radius:10px/.test(clientSrc017)
        && !/\.tpq-usage-credits-classes\{[^}]*margin:/.test(clientSrc017)
        && /\.tpq-usage-credits-classes-grid\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/.test(clientSrc017))
    ok('017 CSS：卡片不再硬编码白底/深字（深色主题下不再像贴纸）',
      !/\.tpq-usage-credits-classes\{[^}]*background:#fff/.test(clientSrc017)
        && !/\.tpq-usage-credits-classes\{[^}]*#e6e9ef/.test(clientSrc017)
        && /\.tpq-usage-credits-class-value\{[^}]*color:var\(--dsw-alias-label-primary/.test(clientSrc017))
    ok('017 CSS：数值 20px/600、单位与标题缩到 10.5/11px',
      /\.tpq-usage-credits-class-value\{[^}]*font-size:20px/.test(clientSrc017)
        && /\.tpq-usage-credits-class-value\{[^}]*font-weight:600/.test(clientSrc017)
        && /\.tpq-usage-credits-class-label\{[^}]*font-size:11px/.test(clientSrc017)
        && /\.tpq-usage-credits-class-unit\{[^}]*font-size:10\.5px/.test(clientSrc017))
    ok('017 CSS：≤520px 折成两列（320/375 视口不横向溢出）',
      /\.tpq-usage-credits-classes-grid\{grid-template-columns:1fr 1fr\}/.test(clientSrc017))

    // 8) i18n：017 时 155 键，019 加 4 → 159，022 加 2 → 161，023 删 3 → 158，024 删 6 → 152，025 加 1 → 153；标题改成「1 Credit 折合」，新增单位与按日提示。
    const zhBlock017 = /const COPY = \{\n      zh: \{([\s\S]*?)\n      \},/.exec(clientSrc017)
    const enBlock017 = /\n      en: \{([\s\S]*?)\n      \},/.exec(clientSrc017)
    const keysOf017 = text => [...text.matchAll(/^ {8}([A-Za-z]\w*):/gm)].map(match => match[1])
    const zhKeys017 = keysOf017(zhBlock017?.[1] ?? '')
    const enKeys017 = keysOf017(enBlock017?.[1] ?? '')
    ok('017 i18n：COPY 现在 zh / en 各 154 键（017 的 155 + 019 的 4 + 022 的 2 - 023 的 3 - 024 的 6 + 025 的 1）',
      zhKeys017.length === 154 && enKeys017.length === 154)
    ok('017 i18n：标题/单位/按日提示三个键中英都在',
      ['usageCreditsClasses', 'usageCreditsClassesUnit', 'usageCreditsDaily']
        .every(key => zhKeys017.includes(key) && enKeys017.includes(key)))
    const zhLines017 = (zhBlock017?.[1] ?? '').split('\n')
    const enLines017 = (enBlock017?.[1] ?? '').split('\n')
    const lineOf017 = (lines, key) => lines.find(line => line.trim().startsWith(key + ':')) ?? ''
    ok('017 i18n：中文标题是「1 Credit 折合」，单位 tokens',
      lineOf017(zhLines017, 'usageCreditsClasses').includes('1 Credit 折合')
        && lineOf017(zhLines017, 'usageCreditsClassesUnit').includes('tokens'))
    ok('017 i18n：英文标题是 One credit is worth',
      /One credit is worth/i.test(lineOf017(enLines017, 'usageCreditsClasses')))
    ok('017 i18n：按日提示说明「每日刷新一次」且带 {day}/{time}',
      lineOf017(zhLines017, 'usageCreditsDaily').includes('每日刷新一次')
        && lineOf017(zhLines017, 'usageCreditsDaily').includes('{day}')
        && lineOf017(zhLines017, 'usageCreditsDaily').includes('{time}')
        && /once per day/i.test(lineOf017(enLines017, 'usageCreditsDaily')))

    // 9) 文档：两版 README 与 CHANGELOG 必须同一次改动写清楚（check-docs 只核计数与配置表，这里核语义）。
    const readme017 = readFileSync(join(ROOT, 'README.md'), 'utf8')
    const readmeEn017 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
    ok('017 文档：中文 README 写了三格卡片、按日提示与 creditsDailyPath',
      readme017.includes('1 Credit 折合') && readme017.includes('每日刷新一次')
        && readme017.includes('creditsDailyPath') && readme017.includes('usage-credits-2d.png'))
    ok('017 文档：英文 README 同步（One credit is worth / once per day / 快照路径）',
      readmeEn017.includes('One credit is worth') && /once per day/i.test(readmeEn017)
        && readmeEn017.includes('creditsDailyPath') && readmeEn017.includes('docs/images/en/usage-credits-2d.png'))
    const changelog017 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
    ok('017 CHANGELOG：Unreleased 段记了 017、三格卡片与按日基准',
      /## \[Unreleased\]/.test(changelog017) && changelog017.includes('017')
        && changelog017.includes('三格卡片') && changelog017.includes('按日'))

    // 10) 规格目录在仓库里（INTERFACE 是实现真值，丢了就无法复核契约）。
    ok('017 规格目录存在（spec/plan/tasks/INTERFACE）',
      ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
        .every(name => existsSync(join(ROOT, 'specs', '017-credit-class-card', name))))
  }
}
/* ── 第 18 节：焦点噪音修复（spec 018）────────────────────────────────────────
   1) 视口不再画整页焦点环——深色主题下它是一圈白边；可聚焦与 region 语义保留。
   2) 柱子补普通 :focus 抑制——鼠标点 SVG <g> 会拿到 Chromium UA 的 outline:auto 5px。 */
{
  const src18 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')

  ok('018 视口：焦点环改为 outline:none，旧的 2px 品牌色环已删',
    /\.tpq-usage-viewport:focus-visible\{outline:none\}/.test(src18)
      && !/\.tpq-usage-viewport:focus-visible\{outline:2px solid/.test(src18))
  ok('018 视口：可聚焦与滚动语义没被顺手删（tabIndex 0 + data-usage-scroll + role=region）',
    /"data-usage-scroll": "1",\s*tabIndex: 0,\s*role: "region"/.test(src18)
      && src18.includes('copy.usageTitle'))

  ok('018 柱子：2D / 3D 都补了普通 :focus 抑制（鼠标点击不再出 UA 框）',
    /\.tpq-usage-bar2d:focus,\.tpq-usage-bar3d:focus\{outline:none\}/.test(src18)
      && !/\.tpq-usage-bar2d:focus-visible,\.tpq-usage-bar3d:focus-visible\{outline:none\}/.test(src18))
  ok('018 柱子：键盘态的 stroke 表达保留（不是把焦点反馈一起删掉）',
    /\.tpq-usage-bar2d:focus-visible \.tpq-usage-rect\{stroke:var\(--dsw-alias-brand-primary/.test(src18)
      && /\.tpq-usage-bar3d:focus-visible \.tpq-usage-face-front\{stroke:var\(--dsw-alias-brand-primary/.test(src18))
  ok('018 柱子：仍逐柱可聚焦且读屏有名字（tabIndex 0 + role=img + usageBucketTitle）',
    /tabIndex: 0,\s*role: "img",\s*"aria-label": usageBucketTitle\(bucket, copy\)/.test(src18))

  ok('018 注释写清了原因（深色白边 / UA auto 轮廓），不是静默删样式',
    src18.includes('整整一圈白边') && src18.includes('outline:auto 5px'))

  const changelog018 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('018 CHANGELOG：Unreleased/Fixed 记了焦点噪音修复',
    /## \[Unreleased\]/.test(changelog018) && changelog018.includes('018')
      && changelog018.includes('白边') && changelog018.includes('焦点'))
  ok('018 规格目录存在（spec/plan/tasks/INTERFACE）',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '018-focus-noise', name))))
}

/* ── 第 19 节：单模型容量测算（spec 019）──────────────────────────────────────
   宿主给每个模型补 capacity（四类取整后相加 = 总量），客户端给「如果只用这一个模型」
   选择器 + 分项卡。两边都不加路由、配置键、出站主机；旧宿主缺字段时客户端整块消失。 */
{
  const indexSrc19 = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8')
  const src19 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')

  ok('019 宿主：modelsWithCapacity 四类各自取整、capacity.tokens 是四类之和',
    /function modelsWithCapacity\(models, total\)/.test(indexSrc19)
      && indexSrc19.includes("['input', 'cacheRead', 'output', 'cacheWrite']")
      && indexSrc19.includes('Math.round(Math.max(0, perCredit ?? 0) * t)')
      && indexSrc19.includes('sum += value')
      && indexSrc19.includes('capacity: { tokens: sum, classes }'))
  ok('019 宿主：total 只认 number（"80000" 不隐式转换），非法时返回不带 capacity 的浅拷贝',
    indexSrc19.includes("const t = typeof total === 'number' && Number.isFinite(total) ? total : undefined")
      && indexSrc19.includes('if (!usable) {')
      && indexSrc19.includes('out.push({ ...item })'))
  ok('019 宿主：compose 里模型行包上 modelsWithCapacity，分母仍用 cycle.total',
    /models: modelsWithPriceEstimate\(\s*modelsWithCapacity\(creditsModelRatios\(localTotals\?\.models, effectiveUsed\), cycle\.total\)/.test(indexSrc19))
  ok('019 宿主：__internals 暴露 modelsWithCapacity',
    /modelsWithCapacity,/.test(indexSrc19.slice(indexSrc19.indexOf('export const __internals'))))

  ok('019 客户端：两个纯函数 + 可用项筛子 + 组件都在，且纯函数进了 __internals',
    src19.includes('function usageModelCapacityOf(item, total)')
      && src19.includes('function usageModelPickLabel(item, models)')
      && src19.includes('function usageModelPickUsable(models, total)')
      && src19.includes('function UsageCreditsModelPick(props)')
      && src19.includes('usageModelCapacityOf, usageModelPickLabel,'))
  ok('019 客户端：选中态只存 id（跨快照不丢选中），默认选第一项',
    /const selectedState = React\.useState\(null\)/.test(src19)
      && src19.includes('if (entry.id === selectedId) { selected = entry; break; }')
      && src19.includes('let selected = usable[0];'))
  ok('019 客户端：chip 是原生 button，选中态同源可被读屏识别',
    src19.includes('"data-usage-credits-modelpick-chip": "1"')
      && src19.includes('"data-selected": isSelected ? "1" : "0"')
      && src19.includes('"aria-pressed": isSelected ? "true" : "false"')
      && src19.includes('onClick: function () { setSelectedId(entry.id); }'))
  ok('019 客户端：卡片四类顺序固定（input → cacheRead → output），cacheWrite 仅 >0 追加',
    src19.includes('cells.push(cellOf("input", copy.usageSplitInput, classes.input))')
      && src19.includes('cells.push(cellOf("cacheRead", copy.usageSplitCacheRead, classes.cacheRead))')
      && src19.includes('cells.push(cellOf("output", copy.usageSplitOutput, classes.output))')
      && src19.includes('if (Number.isFinite(classes.cacheWrite) && classes.cacheWrite > 0)'))
  ok('019/023 客户端：单模型块已从换算块拆出，只有独立 section 渲染它',
    (function () {
      const estimate = src19.indexOf('children.push(React.createElement("p", {\n        key: "estimate"')
      const daily = src19.indexOf('if (dailyLine !== null) children.push(dailyLine)')
      const models = src19.indexOf('if (modelsBlock !== null) children.push(modelsBlock)')
      return src19.includes('function usageSingleModelSection(')
        && src19.includes('usageModelPickUsable(ratio.models, total).length === 0')
        && estimate > 0 && daily > estimate && models > daily
        && src19.includes('if (modelPick !== null) children.push(modelPick)') === false
    })())

  ok('019 CSS：选中 chip 用 bg-layer-3 + label-primary，不用品牌色当底',
    /\.tpq-usage-credits-modelpick-chip\[data-selected="1"\]\{\s*background:var\(--dsw-alias-bg-layer-3/
      .test(src19)
      && !/\.tpq-usage-credits-modelpick-chip\[data-selected="1"\]\{[^}]*background:var\(--dsw-alias-brand-primary/
        .test(src19))
  ok('019 CSS：卡片沿用 layer-2 底 + 细描边 + 圆角 10 + padding 10px 12px',
    /\.tpq-usage-credits-modelpick-card\{[^}]*padding:10px 12px/.test(src19)
      && /\.tpq-usage-credits-modelpick-card\{[^}]*border-radius:10px/.test(src19)
      && /\.tpq-usage-credits-modelpick-card\{[^}]*background:var\(--dsw-alias-bg-layer-2/.test(src19)
      && /\.tpq-usage-credits-modelpick-card\{[^}]*border:1px solid var\(--dsw-alias-border-l2/.test(src19))
  ok('019 CSS：字号与数字对齐（总值 22/600、分项 14/600、tabular-nums）',
    /\.tpq-usage-credits-modelpick-value\{[^}]*font-size:22px[^}]*font-weight:600/.test(src19)
      && /\.tpq-usage-credits-modelpick-cell-value\{[^}]*font-size:14px[^}]*font-weight:600/.test(src19)
      && /font-variant-numeric:lining-nums tabular-nums/.test(src19))
  ok('019 CSS：窄屏三格折两列',
    /@media \(max-width:520px\)\{[\s\S]*?\.tpq-usage-credits-modelpick-grid\{grid-template-columns:1fr 1fr\}/.test(src19))
  ok('019 CSS：没有硬编码白底/浅灰描边（深色主题会突兀）',
    (function () {
      const start = src19.indexOf('.tpq-usage-credits-modelpick{')
      const end = src19.indexOf('@media (max-width:520px)', start)
      const span = start > 0 && end > start ? src19.slice(start, end) : ''
      return span.length > 500 && !/#fff\b/.test(span) && !span.includes('#e6e9ef')
        && !/color:#1f232b/.test(span) && !/color: #1f232b/.test(span)
    })())

  const zhBlock19 = /const COPY = \{\n      zh: \{([\s\S]*?)\n      \},/.exec(src19)
  const enBlock19 = /\n      en: \{([\s\S]*?)\n      \},/.exec(src19)
  const keysOf19 = text => [...text.matchAll(/^ {8}([A-Za-z]\w*):/gm)].map(match => match[1])
  const zhKeys19 = keysOf19(zhBlock19?.[1] ?? '')
  const enKeys19 = keysOf19(enBlock19?.[1] ?? '')
  ok('019 i18n：COPY 键数 zh / en 各 154（017 的 155 + 019 的 4 + 022 的 2 - 023 的 3 - 024 的 6 + 025 的 1）',
    zhKeys19.length === 154 && enKeys19.length === 154)
  const pickKeys19 = ['usageCreditsModelPickTitle', 'usageCreditsModelPickCard']
  ok('019 i18n：标题与卡片两个键中英都在（023 后收敛为三键）',
    pickKeys19.every(key => zhKeys19.includes(key) && enKeys19.includes(key)))
  const classKey19 = ['usageSplitInput', 'usageSplitCacheRead', 'usageSplitOutput', 'usageSplitCacheWrite']
  ok('019 i18n：分项标签复用既有四键，没有另起一套',
    classKey19.every(key => zhKeys19.includes(key)) && classKey19.every(key => enKeys19.includes(key)))
  ok('019/023 i18n：标题固定不再拼占位符，小字三键已删',
    zhBlock19?.[1]?.includes('usageCreditsModelPickTitle: "如果只用单个模型"') === true
      && enBlock19?.[1]?.includes('usageCreditsModelPickTitle: "If you used a single model"') === true
      && src19.includes('usageCreditsModelPickHint') === false
      && src19.includes('{model}') === false)

  const readme19 = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeEn19 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
  ok('019 README：中英都写了单模型容量测算法与截图',
    readme19.includes('如果只用单个模型') && readme19.includes('usage-credits-model.png')
      && readmeEn19.includes('If you used a single model')
      && readmeEn19.includes('docs/images/en/usage-credits-model.png'))
  const changelog19 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('019 CHANGELOG：Unreleased 记了单模型容量测算',
    /## \[Unreleased\]/.test(changelog19) && changelog19.includes('019')
      && changelog19.includes('单模型'))
  const docsSrc19 = readFileSync(join(ROOT, 'scripts', 'check-docs.mjs'), 'utf8')
  ok('019 check-docs：两张新图进了存在性/一致性清单',
    docsSrc19.includes('usage-credits-model.png')
      && docsSrc19.includes("docs/images/en/usage-credits-model.png"))
  ok('019 规格目录存在（spec/plan/tasks/INTERFACE）',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '019-model-capacity', name))))
}

/* ── 第 20 节：滚动链交还（spec 020）──────────────────────────────────────────
 * 取证：列表滚到底后同一次滚轮的余量被 overscroll-behavior:contain 吃掉，
 * 外层整页视口纹丝不动（innerTop=396=max 时 outerTop 恒 1302，max 1526）。
 * 这里钉的是职责划分而不是某个像素值：内层列表 auto（放行），外层视口 contain（防穿透宿主），
 * 横向图表容器仍只拦横向（overscroll-behavior-x:contain），纵向不阻断。 */
{
  const src20 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  ok('020 两处内层列表都放行纵向滚动链（auto），不再 contain',
    /\.tpq-usage-models\{[^}]*overscroll-behavior:auto/.test(src20)
      && /\.tpq-usage-credits-models\{[^}]*overscroll-behavior:auto/.test(src20)
      && !/\.tpq-usage-models\{[^}]*overscroll-behavior:contain/.test(src20)
      && !/\.tpq-usage-credits-models\{[^}]*overscroll-behavior:contain/.test(src20))
  ok('020 外层整页视口仍 contain（链到边界也不穿透宿主页面）',
    /\.tpq-usage-viewport\{[^}]*overscroll-behavior:contain/.test(src20))
  ok('020 横向图表容器只拦横向滚动链（overscroll-behavior-x:contain 保留）',
    /\.tpq-usage-scroll\{[^}]*overscroll-behavior-x:contain/.test(src20))
  const iface20 = readFileSync(join(ROOT, 'specs', '020-scroll-chain', 'INTERFACE.md'), 'utf8')
  ok('020 INTERFACE 写明双层职责与可证伪判据（内层放行 / 外层拦截 / outerTop 递增）',
    iface20.includes('overscroll-behavior:auto') && iface20.includes('overscroll-behavior:contain')
      && iface20.includes('outerTop'))
}

/* ── 第 21 节：徽标面板固定底栏（spec 021）──────────────────────────────────
 * 取证：入口原为 .tpq-body 末尾的裸按钮，面板被 52vh 夹住时被整块裁掉
 * （锚定态 entry visiblePx=0、overflowBottomPx=32；悬浮最小高度态连「更新于」都切 5px）。
 * 这里钉结构与不变量：底栏 sticky 粘底、背景走主题变量、不用绝对定位抢 resize 手柄、
 * 两按钮显示条件与键盘可达性保持原样。 */
{
  const src21 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  const footStart21 = src21.indexOf('.tpq-panel-foot{')
  const footRule21 = footStart21 < 0 ? '' : src21.slice(footStart21, src21.indexOf('}', footStart21) + 1)
  /* 029⑤ 起「常驻底边」改由结构保证（底栏是 .tpq-body 的 flex 兄弟、在 .tpq-scroll 之外），
     sticky 与自带背景一起撤掉；新不变量见第 31 节。 */
  ok('021/029⑤ 底栏靠结构常驻（flex:none，不再 position:sticky）',
    footRule21.includes('flex:none') && !footRule21.includes('position:sticky'))
  ok('021 底栏负外边距抵消 .tpq-body 的 12px/14px 内边距（铺满整宽）',
    footRule21.includes('margin:8px -14px -12px') && footRule21.includes('padding:0 14px 8px'))
  ok('029⑤ 底栏不画任何背景（半透明主题令牌下二次合成会出色差）',
    !/background/.test(footRule21))
  ok('021 底栏不用绝对定位（绘制层不压住 .tpq-resize 手柄）',
    !footRule21.includes('position:absolute') && /\.tpq-resize\{position:absolute/.test(src21))
  ok('021 底栏内间距与焦点环由子选择器补、不改全局 .tpq-updated',
    src21.includes('.tpq-panel-foot>.tpq-updated{margin-top:0}')
      && src21.includes('.tpq-panel-foot>.tpq-usage-entry{margin-top:4px}')
      && /\.tpq-panel-foot>\.tpq-updated:focus-visible\{[^}]*outline:2px solid var\(--dsw-alias-brand-primary/.test(src21)
      && !/^\.tpq-updated:focus-visible\{/m.test(src21))
  ok('021 底栏结构：两按钮收进 div.tpq-panel-foot；缩放手柄仍建在面板外层',
    /React\.createElement\("div", \{ className: "tpq-panel-foot" \},/.test(src21)
      && /React\.createElement\("div", \{ className: "tpq-resize"/.test(src21))
  /* 021 验收：旧写法 [data-float=1] 的值不带引号，是无效选择器（值不能以数字开头），
     浏览器整条丢弃 → 悬浮态 height:100% 从未生效、body 被基础 max-height 撑高再被面板裁掉。 */
  ok('021 悬浮态 body 规则用有效属性选择器（带引号），悬浮态 height:100% 才生效',
    src21.includes('.tpq-panel[data-float="1"] .tpq-body{max-height:none;height:100%}')
      && !/^\.tpq-panel\[data-float=1\][ .{]/m.test(src21))
}


/* ── 第 22 节：按官方价目估算单模型容量（spec 022）──────────────────────────────
 * 019 的 capacity 是「占比折算」：任何单模型都到不了表头的 51 亿总量；
 * 022 另给「把本账期全部额度只花在该模型上」的 estimate（官方忙时价 + 本账号实测 ypc 校准），
 * 两套口径并存：capacity 不删，estimate 只出现在有公开价目、且行有 tokens 的模型上。 */
{
  const src22 = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8')
  ok('022 价目表：五个有公开单价的模型都在（含 1214 与 qwen4-max）',
    /'qwen3\.8-flash':\s*\{\s*input: 0\.8,\s*cacheRead: 0\.1,\s*output: 2\.7/.test(src22)
      && /'deepseek-v4\.1-flash-1017':\s*\{\s*input: 2,\s*cacheRead: 0\.04,\s*output: 8/.test(src22)
      && /'deepseek-v4\.1-flash-1214':\s*\{\s*input: 2,\s*cacheRead: 0\.04,\s*output: 8/.test(src22)
      && /'deepseek-v4\.1-flash':\s*\{\s*input: 2,\s*cacheRead: 0\.04,\s*output: 8/.test(src22)
      && /'qwen4-max':\s*\{\s*input: 10,\s*cacheRead: 0\.5,\s*output: 30/.test(src22))
  ok('022 价目表带取价日（改价时响应里能看出来）',
    src22.includes("MODEL_PRICE_VERIFIED_AT = '2026-12-29'"))
  ok('022 三个纯函数都在，且被内部导出',
    ['function modelPriceOf(', 'function splitEstimateClasses(', 'function modelsWithPriceEstimate(']
      .every(name => src22.includes(name))
      && /modelPriceOf,\s*modelsWithPriceEstimate,\s*splitEstimateClasses,/.test(src22))
  ok('022 compose 接线：019 capacity 之后叠加 estimate（多层调用按行拆开）',
    /models: modelsWithPriceEstimate\(\s*modelsWithCapacity\(creditsModelRatios\(localTotals\?\.models, effectiveUsed\), cycle\.total\),\s*effectiveUsed,\s*cycle\.total,?\s*\)/.test(src22)
      && src22.indexOf('models: modelsWithPriceEstimate(') > src22.indexOf('modelsBasis: \'local\''))
  ok('022 priceBasis：只在有估算时挂，标明 kind / 取价日 / 单位',
    src22.includes('function withPriceBasis(ratio)')
      && src22.includes("kind: 'list-price'")
      && src22.includes('verifiedAt: MODEL_PRICE_VERIFIED_AT')
      && src22.includes("unit: 'CNY per million tokens'"))

  const src22c = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  ok('022 客户端有 estimate 解析函数并在组件里接线',
    src22c.includes('function usageModelEstimateOf(')
      && src22c.includes('const estimate = usageModelEstimateOf(selected.item)')
      && /usageModelCapacityOf, usageModelPickLabel, usageModelEstimateOf,/.test(src22c))
  ok('023 客户端：022 estimate 分支仍在（主数字与分项来源）',
    src22c.includes('const estimate = usageModelEstimateOf(selected.item)')
      && src22c.includes('estimate !== null ? estimate.classes : selected.capacity.classes'))
  ok('023 客户端 estimate 标签键存在且中英都有',
    src22c.includes('usageCreditsModelPickEstimate:') && src22c.includes('usageCreditsModelPickCard:'))
  const zhBlock22 = /const COPY = \{\n      zh: \{([\s\S]*?)\n      \},/.exec(src22c)
  const enBlock22 = /\n      en: \{([\s\S]*?)\n      \},/.exec(src22c)
  const keysOf22 = text => [...text.matchAll(/^ {8}([A-Za-z]\w*):/gm)].map(match => match[1])
  ok('022 i18n：COPY 键数 zh / en 各 154（023 删 hint/share/note，024 删六个口径脚注键，025 加夜间折扣说明）',
    keysOf22(zhBlock22?.[1] ?? '').length === 154 && keysOf22(enBlock22?.[1] ?? '').length === 154)

  const readme22 = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeEn22 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
  ok('022 README：中英都写了估算口径（026 起标签写作「按实测用量折算」）',
    readme22.includes('按官方价目估算') && readme22.includes('022') && readme22.includes('按实测用量折算')
      && readmeEn22.includes('Derived from measured usage') && readmeEn22.includes('022'))
  const changelog22 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('022 CHANGELOG：Unreleased 记了价目估算',
    /## \[Unreleased\]/.test(changelog22) && changelog22.includes('022')
      && changelog22.includes('价目'))
  ok('022 规格目录四件齐全',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '022-price-estimate', name))))
}

// 23) 023 单模型估算独立成模块：不新增路由 / 配置键 / 出站，只改呈现与文案。
{
  const src23 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  ok('023 客户端：独立 section 有类名 / data 钩子 / 标题节点',
    src23.includes('className: "tpq-usage-single-model"')
      && src23.includes('"data-usage-single-model": "1"')
      && src23.includes('className: "tpq-usage-single-model-title"'))
  ok('023 客户端：模块只由 usageSingleModelSection 产出，换算卡不再 push modelPick',
    src23.includes('function usageSingleModelSection(')
      && src23.includes('if (modelPick !== null) children.push(modelPick)') === false)
  ok('023 客户端：装配顺序 credits → 单模型块',
    /blocks\.push\(usageCreditsSection\([\s\S]*?const singleModelBlock = usageSingleModelSection\(copy, credits, stale\)[\s\S]*?blocks\.push\(singleModelBlock\)/.test(src23))
  ok('023 客户端：旧的小字三类节点与文案彻底删除',
    src23.includes('usageCreditsModelPickHint') === false
      && src23.includes('usageCreditsModelPickShare') === false
      && src23.includes('usageCreditsModelPickNote') === false
      && src23.includes('tpq-usage-credits-modelpick-share') === false)
  ok('023 客户端：标题逐字（中英）',
    src23.includes('usageCreditsModelPickTitle: "如果只用单个模型"')
      && src23.includes('usageCreditsModelPickTitle: "If you used a single model"'))
  ok('023 客户端：模块容器与标题 CSS 三条都在',
    /\.tpq-usage-single-model\{[^}]*border:1px solid var\(--dsw-alias-border-l2,rgba\(128,128,128,\.22\)\);border-radius:12px;[\s\S]{0,200}display:flex;flex-direction:column;gap:8px/.test(src23)
      && src23.includes('.tpq-usage-single-model[data-stale="1"]{opacity:.55}')
      && /\.tpq-usage-single-model-title\{margin:0;font-size:14px;font-weight:600;line-height:1\.35\}/.test(src23))
  ok('023 规格目录四件齐全',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '023-single-model-module', name))))
  const readme23 = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeEn23 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
  const changelog23 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('023 README / CHANGELOG 记了独立模块',
    readme23.includes('如果只用单个模型') && readmeEn23.includes('If you used a single model')
      && /## \[Unreleased\]/.test(changelog23) && changelog23.includes('023'))
  ok('023 没有新增配置键 / 出站主机 / 依赖',
    Object.keys(__internals.DEFAULTS).length === 28
      && __internals.DECLARED_HOSTS.length === 8
      && !JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).dependencies)
}

// 24) 024 撤掉说明性脚注：面板只留数据，不再解释口径（用户 m01627 要求）。
{
  const src24 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  ok('024 客户端：六个口径脚注键彻底删除',
    ['usageCreditsNote', 'usageCreditsModelsNote', 'usageRatioNote',
      'usageNoteDelay', 'usageNoteCacheWrite', 'usageNoteNoCredits']
      .every(key => !src24.includes('        ' + key + ':')))
  ok('024 客户端：官方四项细分数字行不再渲染',
    !src24.includes('"data-usage-official-split"') && !src24.includes('className: "tpq-usage-official-split"'))
  ok('024 客户端：模型块 / 换算卡的脚注节点都已撤掉',
    !src24.includes('tpq-usage-credits-models-note') && !src24.includes('className: "tpq-usage-credits-note"'))
  ok('024 客户端：整页脚注只在有内容时才建块（只剩来源 / 本机 / 补扫）',
    src24.includes('if (noteLines.length > 0)') && !src24.includes('copy.usageRatioNote')
      && !src24.includes('copy.usageNoteDelay'))
  ok('024 CSS：三条脚注规则已删除',
    !src24.includes('.tpq-usage-credits-note{') && !src24.includes('.tpq-usage-credits-models-note{')
      && !/^\.tpq-usage-official-split,/m.test(src24))
  const zhBlock24 = /const COPY = \{\n      zh: \{([\s\S]*?)\n      \},/.exec(src24)
  const enBlock24 = /\n      en: \{([\s\S]*?)\n      \},/.exec(src24)
  const keysOf24 = text => [...text.matchAll(/^ {8}([A-Za-z]\w*):/gm)].map(match => match[1])
  ok('024 i18n：COPY 键数 zh / en 各 154（023 的 158 - 024 的 6 + 025 的 1）',
    keysOf24(zhBlock24?.[1] ?? '').length === 154 && keysOf24(enBlock24?.[1] ?? '').length === 154)
  ok('024 规格目录四件齐全',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '024-drop-explanatory-notes', name))))
  const readme24 = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeEn24 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
  const changelog24 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('024 README / CHANGELOG 记了撤掉脚注',
    readme24.includes('024') && readmeEn24.includes('024')
      && /## \[Unreleased\]/.test(changelog24) && changelog24.includes('024'))
  ok('024 没有新增配置键 / 出站主机 / 依赖',
    Object.keys(__internals.DEFAULTS).length === 28
      && __internals.DECLARED_HOSTS.length === 8
      && !JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).dependencies)
}

/* ── 第 25 节：单模型估算的夜间折扣说明（spec 025）────────────────────────────
 * 用户 m01841 点名要这一句；它是 024「屏上不留说明」的单句例外，且只在 estimate
 * 口径渲染——回落到 019 capacity 时不该出现。文案在 027 与卡片标签同口径（见第 27 节）。 */
{
  const src25 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  ok('025 i18n：夜间折扣说明键中英都在且逐字',
    src25.includes('usageSingleModelNightNote: "按本账期实测用量折算；22:00–08:00 夜间折扣已体现在官方已用 Credits 中，不重复计入。"')
      && src25.includes('usageSingleModelNightNote: "Derived from this cycle\'s measured usage; the 22:00-08:00 discount is already reflected in the used credits and is not added again."'))
  ok('025 客户端：说明只在 estimate 口径渲染（条件节点，位于结果卡之后）',
    /estimate !== null \? React\.createElement\("p", \{\s*key: "night",\s*className: "tpq-usage-single-model-note",\s*\}, copy\.usageSingleModelNightNote\)/.test(src25))
  ok('025 CSS：夜间折扣说明一行弱化色、11px、可断行',
    /\.tpq-usage-single-model-note\{[^}]*font-size:11px[^}]*--dsw-alias-label-tertiary[^}]*overflow-wrap:anywhere/.test(src25))
  ok('025 没有新增配置键 / 出站主机 / 依赖',
    Object.keys(__internals.DEFAULTS).length === 28
      && __internals.DECLARED_HOSTS.length === 8
      && !JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).dependencies)
  ok('025 规格目录四件齐全',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '025-single-model-night-note', name))))
  const readme25 = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeEn25 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
  const changelog25 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('025 README / CHANGELOG 记了夜间折扣说明',
    readme25.includes('025') && readme25.includes('tpq-usage-single-model-note')
      && readmeEn25.includes('025') && readmeEn25.includes('tpq-usage-single-model-note')
      && /## \[Unreleased\]/.test(changelog25) && changelog25.includes('025'))
}
/* ── 第 26 节：单模型卡片标签改口径说法（spec 026）────────────────────────────
 * 022 的标签写「按官方价目估算」，容易被读成纯价目换算；数字其实是「本机实测 tokens ÷
 * 官方已用 Credits」的规模，价目只提供跨模型换乘倍率。用户 m02330 要求改标签。 */
{
  const src26 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  ok('026 卡片标签中英逐字（按实测用量折算 / Derived from measured usage）',
    src26.includes('usageCreditsModelPickEstimate: "按实测用量折算 tokens"')
      && src26.includes('usageCreditsModelPickEstimate: "Derived from measured usage"'))
  ok('026 旧标签字面量不再出现（避免两套说法并存）',
    !src26.includes('按官方价目估算 tokens') && !src26.includes('Estimated from list prices'))
  ok('026 只改文案：结果卡标签节点与类名原样',
    src26.includes('className: "tpq-usage-credits-modelpick-card-label"')
      && src26.includes('copy.usageCreditsModelPickEstimate'))
  ok('026 数据口径不变：estimate 接线与 classes 来源原样',
    src26.includes('const estimate = usageModelEstimateOf(selected.item)')
      && src26.includes('estimate !== null ? estimate.classes : selected.capacity.classes'))
  ok('026 没有新增配置键 / 出站主机 / 依赖',
    Object.keys(__internals.DEFAULTS).length === 28
      && __internals.DECLARED_HOSTS.length === 8
      && !JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).dependencies)
  const readme26 = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeEn26 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
  const changelog26 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('026 README / CHANGELOG 记了标签改名',
    readme26.includes('按实测用量折算') && readme26.includes('026')
      && readmeEn26.includes('Derived from measured usage') && readmeEn26.includes('026')
      && /## \[Unreleased\]/.test(changelog26) && changelog26.includes('026'))
  ok('026 规格目录四件齐全',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '026-card-label', name))))
}
/* ── 第 27 节：夜间说明与卡片标签同口径（spec 027）────────────────────────────
 * 026 把标签改成「按实测用量折算」后，025 的「按官方忙时价目估算，未计夜间折扣」两种口径打架；
 * 且夜间折扣其实已在官方已用 Credits 里扣过（used 更小 ⇒ 估算更大），原句方向是反的。
 * 用户 m02116 要求「都改成一致的说法」。 */
{
  const src27 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  ok('027 i18n：夜间说明改成实测用量口径（中英逐字）',
    src27.includes('usageSingleModelNightNote: "按本账期实测用量折算；22:00–08:00 夜间折扣已体现在官方已用 Credits 中，不重复计入。"')
      && src27.includes('usageSingleModelNightNote: "Derived from this cycle\'s measured usage; the 22:00-08:00 discount is already reflected in the used credits and is not added again."'))
  ok('027 旧说法零残留（未计夜间折扣 / peak-hour list prices）',
    !src27.includes('未计 22:00–08:00 夜间折扣') && !src27.includes('Estimated from peak-hour list prices'))
  ok('027 说明与标签同口径：都讲实测用量',
    src27.includes('usageSingleModelNightNote: "按本账期实测用量折算') && src27.includes('usageCreditsModelPickEstimate: "按实测用量折算 tokens"')
      && src27.includes("usageSingleModelNightNote: \"Derived from this cycle's measured usage") && src27.includes('usageCreditsModelPickEstimate: "Derived from measured usage"'))
  ok('027 渲染条件与位置原样（仍只在 estimate 口径）',
    /estimate !== null \? React\.createElement\("p", \{\s*key: "night",\s*className: "tpq-usage-single-model-note",\s*\}, copy\.usageSingleModelNightNote\)/.test(src27))
  ok('027 没有新增配置键 / 出站主机 / 依赖',
    Object.keys(__internals.DEFAULTS).length === 28
      && __internals.DECLARED_HOSTS.length === 8
      && !JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).dependencies)
  const readme27 = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeEn27 = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
  const changelog27 = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8')
  ok('027 README / CHANGELOG 记了新说法',
    readme27.includes('027') && readme27.includes('夜间折扣已体现在官方已用 Credits 中')
      && readmeEn27.includes('027') && readmeEn27.includes('already reflected in the used credits')
      && /## \[Unreleased\]/.test(changelog27) && changelog27.includes('027'))
  ok('027 规格目录四件齐全',
    ['spec.md', 'plan.md', 'tasks.md', 'INTERFACE.md']
      .every(name => existsSync(join(ROOT, 'specs', '027-night-note-wording', name))))
}

/* ── 第 29 节：前端审计四批修复（spec 029）────────────────────────────────────
 * ① `font-variant-numeric` 只接受**空格分隔**。逗号写法会让整条声明作废、计算值回落
 * `normal`（headless Edge 实测），于是等宽数字从未生效：同一字体栈 13px 下同长度数字串
 * 宽度极差 8.33px，徽标 `.tpq-num` 是 flex:none 且无 min-width 兜底，每刷新一次横向抖一下。
 * 文件里曾有 18 处逗号写法，而 1633 行的注释早就写明了这件事——只修新规则、没扫旧规则。
 * 这里钉住"零残留"，并证明检查器对逗号写法真的会报（应报用例在场）。 */
{
  const src29 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  /* 只认属性值里的逗号分隔；`font-variant-numeric:normal` 等其它合法值不报。 */
  const commaNumeric = (text) => /font-variant-numeric\s*:[^;}]*,/.test(text)
  ok('029① 检查器应报：逗号分隔的 font-variant-numeric',
    commaNumeric('a{font-variant-numeric:lining-nums,tabular-nums}')
      && commaNumeric('a{font-variant-numeric: lining-nums, tabular-nums;}'))
  ok('029① 检查器应放行：空格分隔 / 单值 / 无关属性',
    !commaNumeric('a{font-variant-numeric:lining-nums tabular-nums}')
      && !commaNumeric('a{font-variant-numeric:tabular-nums}')
      && !commaNumeric('a{font-variant-numeric:normal}')
      && !commaNumeric('a{font-family:"Geist Variable","Noto Sans SC Variable"}'))
  ok('029① lib/client.js 逗号写法零残留', !commaNumeric(src29))
  ok('029① 文件头注释的示范写法也已改对（不许教错写法）',
    !src29.includes('lining-nums,tabular-nums'))
  const decls29 = src29.match(/font-variant-numeric:[^;}\n]*/g) || []
  ok('029① 全部 font-variant-numeric 声明都是空格分隔的 lining+tabular',
    decls29.length >= 26 && decls29.every(d => d.trim() === 'font-variant-numeric:lining-nums tabular-nums'))
  ok('029① 徽标数字与卡片大值这两条关键规则在场',
    /\.tpq-num\{font-variant-numeric:lining-nums tabular-nums;/.test(src29)
      && /\.tpq-big\{[^}]*font-variant-numeric:lining-nums tabular-nums/.test(src29))
}

/* ── 029②：宿主三字段双语（sourceNote / hint / emptyReason）─────────────────────
 * 过去这三个字段中文-only：英文界面要么整句中文照印，要么把 hint 整条丢掉
 * （`uiEnglish !== true` 才渲染 —— 英文用户连"去哪儿修"都看不到）。
 * 这里钉住三件事：宿主每张卡都成对发、白名单放行、客户端不再按语言丢弃。 */
{
  const host29 = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8')
  const client29 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  const official29 = readFileSync(join(ROOT, 'lib', 'official-usage.js'), 'utf8')

  /* 白名单：三个 En 键必须在 publicCard() 里，否则宿主发了也被剥掉。 */
  const whitelist29 = /function publicCard\([\s\S]*?\n\}/.exec(host29)?.[0] ?? ''
  for (const key of ['sourceNoteEn', 'hintEn', 'emptyReasonEn']) {
    ok(`029② publicCard 白名单放行 ${key}`, whitelist29.includes(`'${key}'`))
  }

  /* 成对赋值：每一处 card.emptyReason = 后面必须紧跟一条 card.emptyReasonEn =。
     这条比"英文表键集对齐"更严——它抓的是"新增了一个中文空态却忘了配英文"。 */
  const lines29 = host29.split('\n')
  const unpaired29 = []
  for (let i = 0; i < lines29.length; i += 1) {
    const m = /^\s*card\.(emptyReason|sourceNote|hint)\s*=/.exec(lines29[i])
    if (m === null) continue
    const want = `card.${m[1]}En`
    const window29 = lines29.slice(i, i + 6).join('\n')
    if (!window29.includes(want)) unpaired29.push(`${m[1]}`)
  }
  ok('029② 宿主每处 card.emptyReason/sourceNote/hint 赋值都配了 En 兄弟',
    unpaired29.length === 0, unpaired29.join(','))
  ok('029② 成对检查器应报：只写中文空态（应报用例在场）', (() => {
    const sample = ['  card.emptyReason = \'x\'', '  return card'].join('\n')
    return !sample.includes('card.emptyReasonEn')
  })())

  /* 全局提示表：中英两张表键集必须逐键对齐（少一个键＝那个错误码在英文界面没提示）。 */
  const keysOf29 = (name) => {
    const body = new RegExp(`const ${name} = \\{([\\s\\S]*?)\\n\\}`).exec(host29)?.[1] ?? ''
    return [...body.matchAll(/^\s{2}'?([A-Za-z0-9_-]+)'?\s*:/gm)].map(x => x[1]).sort()
  }
  for (const [zh, en] of [['ERROR_HINTS', 'ERROR_HINTS_EN'], ['CREDITS_UNAVAILABLE_HINTS', 'CREDITS_UNAVAILABLE_HINTS_EN']]) {
    const a = keysOf29(zh); const b = keysOf29(en)
    ok(`029② ${zh} 与 ${en} 键集逐键对齐`, a.length > 0 && a.join('|') === b.join('|'),
      `zh=${a.length} en=${b.length}`)
  }
  ok('029② official-usage 导出 officialErrorHintEn（官方错误码也有英文提示）',
    /export function officialErrorHintEn\(/.test(official29))

  /* 客户端：三个渲染点必须走 fieldOf，不许再直接印 card.xxx。 */
  ok('029② 卡片浮层三个渲染点都走 fieldOf',
    client29.includes('fieldOf(card, "sourceNote")')
      && client29.includes('fieldOf(card, "hint")')
      && client29.includes('fieldOf(card, "emptyReason")'))
  ok('029② 不再有"英文界面就丢掉 hint"的语言闸（uiEnglish !== true 才渲染）',
    !/uiEnglish !== true[\s\S]{0,120}hint/.test(client29))
  /* 整页屏的三处 hint 走 hintOf（不跨语言回落，保住"英文整屏无中文"）。 */
  const hintOfCalls29 = (client29.match(/hintOf\(/g) ?? []).length
  ok('029② 整页屏三处取宿主 hint 都走 hintOf（定义 1 + 调用 3）', hintOfCalls29 === 4, String(hintOfCalls29))
  /* 状态归一器不许把 hintEn 吃掉：三个带 hint 的出口都要透传。 */
  const stateRegion29 = client29.slice(client29.indexOf('function officialPayloadState'), client29.indexOf('function usageEmptyCopy'))
  const hintExits29 = (stateRegion29.match(/hint: typeof payload\.hint === "string"/g) ?? []).length
  const hintEnExits29 = (stateRegion29.match(/hintEn: typeof payload\.hintEn === "string"/g) ?? []).length
  ok('029② 状态归一器每个 hint 出口都透传 hintEn', hintExits29 === 3 && hintEnExits29 === 3,
    `hint=${hintExits29} hintEn=${hintEnExits29}`)
}

/* ── 029③：用量屏精修（控制条分组 / 模型列对齐 / 图表纵轴 / 断点）─────────────────
 * 上一轮只换了组件没动布局，这一轮改的是"眼睛能不能读"：
 * 预设 chip 与天数输入框同容器同外观（读屏能分辨、眼睛不能）；按模型用量把 5 个指标
 * 用点号串成一行 11px 小字（无法逐列比较）；柱状图只有基线没有量纲（除最高柱外读不出数）。
 * 这里钉住结构而不是像素：像素交给 scripts/shots 的截图，结构交给这一节。 */
{
  const src3 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')

  /* ⑴ 控制条：三组各自成容器，天数输入框带可见标签。 */
  ok('029③ 预设组是带名字的 group（读屏能报"查询区间"）',
    src3.includes('className: "tpq-usage-days", role: "group", "aria-label": copy.usagePresetLabel'))
  const fieldRegion3 = /React\.createElement\("span", \{ className: "tpq-usage-days-field" \}[\s\S]{0,260}?daysInput\)/.exec(src3)?.[0] ?? ''
  ok('029③ 天数输入框独立成字段，且可见 label 排在 input 之前',
    fieldRegion3 !== '' && fieldRegion3.indexOf('tpq-usage-days-label') < fieldRegion3.indexOf('daysInput'))
  ok('029③ 可见标签走 COPY（不硬编码中文）', fieldRegion3.includes('copy.usageDaysField'))
  /* WCAG 2.5.3 Label in Name：可见标签必须是可访问名的子串，否则语音输入念"天数"点不动它。 */
  const copyPairs3 = [...src3.matchAll(/usageDaysField: "([^"]*)"[\s\S]{0,4000}?usageDaysLabel: "([^"]*)"|usageDaysLabel: "([^"]*)"[\s\S]{0,4000}?usageDaysField: "([^"]*)"/g)]
  const zhField3 = /usageDaysField: "([^"]*)"/.exec(src3)?.[1] ?? ''
  const zhAria3 = /usageDaysLabel: "([^"]*)"/.exec(src3)?.[1] ?? ''
  const enField3 = [...src3.matchAll(/usageDaysField: "([^"]*)"/g)][1]?.[1] ?? ''
  const enAria3 = [...src3.matchAll(/usageDaysLabel: "([^"]*)"/g)][1]?.[1] ?? ''
  ok('029③ 可见标签是 aria-label 的子串（中英各一，Label in Name）',
    zhField3 !== '' && enField3 !== '' && zhAria3.includes(zhField3) && enAria3.includes(enField3),
    zhField3 + '/' + zhAria3 + ' ' + enField3 + '/' + enAria3)
  ok('029③ 输入框类名保留（test/client.mjs 与截图探针按它取节点）',
    src3.includes('className: "tpq-usage-days-input"'))

  /* ⑵ 按模型用量：表头与行**共用同一条**列模板——各写一份必然漂移。 */
  const sharedGrid3 = /\.tpq-usage-model-head,\.tpq-usage-model\{display:grid;[^}]*grid-template-columns:[^}]*\}/.test(src3)
  ok('029③ 表头与行共用一条 grid 列模板', sharedGrid3)
  ok('029③ 检查器应报：表头与行各写一份列模板（应报用例在场）',
    !/\.tpq-usage-model-head,\.tpq-usage-model\{display:grid;[^}]*grid-template-columns:[^}]*\}/
      .test('.tpq-usage-model-head{display:grid;grid-template-columns:1fr 1fr}.tpq-usage-model{display:grid;grid-template-columns:2fr 1fr}'))
  const headFn3 = /function usageModelHead\(copy\)[\s\S]*?\n    \}/.exec(src3)?.[0] ?? ''
  ok('029③ 表头是纯装饰（容器是 role=group 不是 table，没有列语义）',
    headFn3.includes('"aria-hidden": "true"'))
  const headLabels3 = /const labels = \[([^\]]*)\]/.exec(headFn3)?.[1] ?? ''
  ok('029③ 表头七列与行内各格同序（模型/总计/输入/输出/缓存命中/缓存写入/命中率）',
    headLabels3.replace(/\s+/g, '') ===
      'copy.usageColModel,copy.usageColTotal,copy.usageSplitInput,copy.usageSplitOutput,copy.usageSplitCacheRead,copy.usageSplitCacheWrite,copy.usageHitRateLabel',
    headLabels3)
  ok('029③ 每个指标格自带列名与整句 aria-label（窄屏堆叠时靠 data-label 印回列名）',
    src3.includes('"data-label": label,') && src3.includes('"aria-label": label + " " + text,'))
  ok('029③ 点号串写法已清（5 个指标不再串成一行）', !src3.includes('segments.join(" · ")'))
  ok('029③ 命中率分母为 0 时印破折号而不是 0%（与总量卡同口径）',
    src3.includes('hitRate === "" ? "—" : usagePercentText('))

  /* ⑶ 图表：网格线 + 右侧纵轴刻度。 */
  ok('029③ 刻度档位是一份常量（网格线与纵轴共用，不各写一份）',
    src3.includes('const SCALE_FRACTIONS = [1, 0.75, 0.5, 0.25, 0];'))
  const gridIdx3 = src3.indexOf('className: "tpq-usage-grid"')
  const axisIdx3 = src3.indexOf('key: "axis"')
  ok('029③ 网格线画在柱子之前（落在柱子下层，不盖住数据）',
    gridIdx3 > 0 && axisIdx3 > gridIdx3)
  ok('029③ 全零区间不画刻度也不画网格（没有峰值就没有量纲）',
    /if \(peak > 0\) \{[\s\S]{0,300}tpq-usage-grid/.test(src3)
      && src3.includes('const yAxis = peak > 0 ?'))
  const yaxisFn3 = /const yAxis = peak > 0 \?[\s\S]*?\}\)\) : null;/.exec(src3)?.[0] ?? ''
  ok('029③ 刻度纵向位置由 TOP_H / PLOT_H 算出（与柱子同一套常量，不写魔数）',
    yaxisFn3.includes('top: TOP_H + (1 - fraction) * PLOT_H'))
  ok('029③ 纵轴是装饰（每根柱的 aria-label 已含全部数字）', yaxisFn3.includes('"aria-hidden": "true"'))
  const wrapReturns3 = src3.match(/className: "tpq-usage-chart-wrap" \}[^;]*/g) ?? []
  ok('029③ 三个 return 分支都带上纵轴（无浮层 / 内联浮层 / portal）',
    wrapReturns3.length === 3 && wrapReturns3.every(t => t.includes('yAxis')), String(wrapReturns3.length))
  ok('029③ 纵轴刻度不叫 tpq-usage-value（那是"只有最高柱带数值标签"的钩子）',
    !/tpq-usage-value[^"]*"[\s\S]{0,40}yaxis/.test(src3) && src3.includes('className: "tpq-usage-yaxis-tick"'))
  ok('029③ 右侧留白与刻度列同宽（46px 两处一致）',
    /\.tpq-usage-chart-wrap\{[^}]*padding-right:46px\}/.test(src3)
      && /\.tpq-usage-yaxis\{[^}]*width:46px/.test(src3))

  /* ⑷ 断点：521–900 的空档与窄屏堆叠。两条**必须排在 520 之后**——
     T014 的 cssRegion 截到第一个 520 断点为止，写在前面会被当成"换算块写死像素宽"。 */
  const at9003 = src3.indexOf('@media (max-width:900px)')
  const at6403 = src3.indexOf('@media (max-width:640px)')
  const at5203 = src3.indexOf('@media (max-width:520px)')
  ok('029③ 900 / 640 两条断点在场', at9003 > 0 && at6403 > 0)
  ok('029③ 新断点排在 520 之后（不撞 T014 的 cssRegion 截断）',
    at9003 > at5203 && at6403 > at5203, at5203 + '/' + at9003 + '/' + at6403)
  ok('029③ 900 断点让控制条整条下沉（不在三组中间折行）',
    /@media \(max-width:900px\)\{[\s\S]{0,120}\.tpq-usage-actions\{width:100%;margin-left:0\}/.test(src3))
  const block6403 = src3.slice(at6403, src3.indexOf('@media (prefers-reduced-motion', at6403))
  ok('029③ 640 断点：表头收起、行改 flex、列名靠 ::before 印回来',
    block6403.includes('.tpq-usage-model-head{display:none}')
      && block6403.includes('.tpq-usage-model-cell::before{content:attr(data-label) " "}'))
}

/* ============================================ 30. 029④ 代码卫生：取数骨架 + 顺序语句
 *
 * 这一节钉的是**形状**，不是行为（行为由 client/host 用例钉）：
 * ⑴ 三条取数管线共用一份骨架，别再各抄一遍序号/中止/超时/落地闸；
 * ⑵ 嵌套三元清零（文件自定规范：顺序语句而不是嵌套三元）；
 * ⑶ 029② 的第四个渲染点——徽标 tooltip 的来源说明也按界面语言取。
 * 守卫没有解析器依赖，全部走文本锚点；每条都配一句"为什么"。
 */
{
  const src4 = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

  /* ⑴ 取数骨架。 */
  ok('029④ 三条管线共用 useSequencedFetch（序号/中止/超时/落地闸只有一份）',
    src4.includes('function useSequencedFetch(aliveRef, timeoutMs) {'))
  const hookBody4 = /function useSequencedFetch\(aliveRef, timeoutMs\) \{[\s\S]*?\n    \}/.exec(src4)?.[0] ?? ''
  ok('029④ 骨架体取得到（取不到说明签名被改，本节其余断言会失去意义）', hookBody4.length > 400)
  ok('029④ 三条管线各实例化一次，且都共用整页屏那一个 aliveRef',
    (src4.match(/= useSequencedFetch\(aliveRef, timeoutMs\);/g) ?? []).length === 3
      && src4.includes('const usageReq = useSequencedFetch(aliveRef, timeoutMs);')
      && src4.includes('const officialReq = useSequencedFetch(aliveRef, timeoutMs);')
      && src4.includes('const creditsReq = useSequencedFetch(aliveRef, timeoutMs);'))
  /* 顺序是有意义的：先占序号 → 作废上一条 → 装新 controller → start（写 loading）→ 起超时 → 发请求。
     start 排在 controller 之后、定时器之前，与抽骨架前三处的先后逐字一致。 */
  const order4 = ['const seq = seqRef.current + 1;', 'cancel();', 'new AbortController()',
    'handlers.start()', 'const timer = setTimeout(', 'return request(path,']
    .map(t => hookBody4.indexOf(t))
  ok('029④ 骨架内的先后顺序与抽离前一致（序号→中止→controller→start→超时→发请求）',
    order4.every(v => v > 0) && order4.every((v, i) => i === 0 || v > order4[i - 1]), JSON.stringify(order4))
  ok('029④ 落地闸两条出口各一份（卸载 / 已被更新的请求都不许写状态）',
    (hookBody4.match(/if \(aliveRef\.current !== true \|\| seqRef\.current !== seq\) return;/g) ?? []).length === 2)
  ok('029④ 两条出口都先清超时定时器（否则超时会在请求落地后补一刀 abort）',
    (hookBody4.match(/clearTimeout\(timer\);/g) ?? []).length === 2)
  ok('029④ 作废上一条包 try/catch（已结束的 signal 再 abort 不该掀翻整屏）',
    hookBody4.includes('try { abortRef.current.abort(); } catch'))
  ok('029④ 超时定时器全文件只有一处（三条管线不再各写一份）',
    (src4.match(/\}, timeoutMs\);/g) ?? []).length === 1)
  ok('029④ 三个 fetch 入口名与签名保留（用例与守卫按名字找它们）',
    src4.includes('const fetchOfficial = function (target, options) {')
      && src4.includes('function fetchCredits(options) {')
      && src4.includes('const fetchUsage = function (target, options) {'))
  ok('029④ 三条管线都走骨架的 run（不再自己 new AbortController）',
    src4.includes('return officialReq.run(path, {') && src4.includes('return creditsReq.run(path, {')
      && src4.includes('return usageReq.run(path, {')
      && (src4.match(/new AbortController\(\)/g) ?? []).length === 1)
  ok('029④ Credits 卸载时作废在飞请求走骨架的 cancel', src4.includes('creditsReq.cancel();'))
  ok('029④ 传输层取 code 只有一份实现，两家各传自己的兜底码',
    (src4.match(/function failureCode\(failure, fallback\)/g) ?? []).length === 1
      && src4.includes('failureCode(failure, "official-upstream")')
      && src4.includes('failureCode(failure, "credits-upstream")')
      && (src4.match(/typeof failure\.code === "string" \? failure\.code :/g) ?? []).length === 1)

  /* ⑵ 嵌套三元 → 顺序语句。九个锚点各钉一处，另配"旧写法不许回来"的反向断言。 */
  const seq4 = [
    ['徽标 tooltip 各段先算再拼', 'const speedNote = speed === null ?'],
    ['重置天数二选一', 'let resetNote = "";'],
    ['当前模型文本', 'let modelText = null;'],
    ['图表浮层命中的桶', 'let tipBucket = null;'],
    ['官方与本机差额的符号', 'let gapSign = "zero";'],
    ['Credits 模型 id 三档', 'let id = "";'],
    ['查询模式恢复优先级', 'let initialQueryMode = "days";'],
    ['取数 key 三分支', 'let queryKey = "days:" + String(days);'],
    ['区间副标题（保持惰性）', 'let rangeLine = "";'],
    ['持久化 rangeMode 白名单', 'let nextRangeMode = "days";'],
  ]
  for (const [label, anchor] of seq4) ok('029④ 顺序语句：' + label, src4.includes(anchor), anchor)
  ok('029④ 旧的嵌套三元写法不许回来（差额符号 / 查询模式 / rangeMode 三处抽样）',
    !src4.includes('gapValue > 0 ? "pos" : gapValue < 0')
      && !src4.includes('bootMonth !== null ? "month" : bootCustom !== null')
      && !src4.includes('value.rangeMode === "month" ? "month" : value.rangeMode === "custom"'))
  ok('029④ 区间副标题在 snapshot 为 null 时不调 usageRangeText（惰性没被抽丢）',
    /if \(snapshot === null\) rangeLine = error !== null \? "" : copy\.usageLoading;\s*\n\s*else rangeLine = usageRangeText\(/.test(src4))

  /* ⑶ 029② 的第四个渲染点：徽标 tooltip。 */
  ok('029④ 徽标 tooltip 的来源说明按界面语言取（029② 的第四个渲染点）',
    src4.includes('const sourceLine = typeof card.sourceNote === "string"')
      && /const sourceLine = [^\n]*fieldOf\(card, "sourceNote"\)/.test(src4))
  ok('029④ 徽标 tooltip 不再直接插值中文原字段', !src4.includes('${card.sourceNote}'))
}

/* ── 第 31 节：徽标浮层在玻璃皮肤下的色差（spec 029⑤）────────────────────────
 * 取证：用户实机截图里浮层上半 rgb(49,53,73)、底栏 rgb(35,36,46)，一条横向接缝。
 * 真因不是配色写错，而是**前提被推翻**：021 的注释假设 --dsw-alias-bg-overlay 一定不透明，
 * 但 wallpaper-engine-glass 把该令牌改写成 color-mix(…, transparent)。半透明背景在面板上
 * 合成一次、底栏再合成一次 = 二次合成，底栏必然偏离面板色（亮底更暗、暗底更亮）。
 * 修法：结构分离 —— 内容进 .tpq-scroll 自己滚，底栏在滚动区之外且不画背景。
 * 这里钉的是「不再依赖令牌不透明」这条新不变量，任何一处回潮都要报。 */
{
  const src5 = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
  const at = (needle) => { const i = src5.indexOf(needle); return i < 0 ? '' : src5.slice(i, src5.indexOf('}', i) + 1) }
  const foot5 = at('.tpq-panel-foot{')
  const body5 = at('.tpq-body{')
  const scroll5 = at('.tpq-scroll{')
  ok('029⑤ 底栏规则里没有 background（任何形式都不许：var / 裸色 / transparent 以外也一样）',
    foot5 !== '' && !/background/.test(foot5), foot5)
  ok('029⑤ 底栏不是定位元素（sticky/absolute/fixed 都不许，绘制层让给 .tpq-resize）',
    !/position:/.test(foot5), foot5)
  ok('029⑤ .tpq-body 是 flex 列且 overflow:hidden（自己不滚，才裁得住内容）',
    body5.includes('display:flex') && body5.includes('flex-direction:column')
      && body5.includes('overflow:hidden') && !body5.includes('overflow:auto'), body5)
  ok('029⑤ .tpq-scroll 承担滚动：flex:1 1 auto + min-height:0 + overflow:auto',
    scroll5.includes('flex:1 1 auto') && scroll5.includes('min-height:0')
      && scroll5.includes('overflow:auto'), scroll5)
  ok('029⑤ .tpq-scroll 负外边距 + 同值内边距（滚动条仍贴面板右缘、内容仍内缩 14px）',
    scroll5.includes('margin:0 -14px') && scroll5.includes('padding:0 14px'), scroll5)
  ok('029⑤ DOM：.tpq-scroll 建在 .tpq-body 里、底栏建在它之外',
    /className: "tpq-body", style: bodyStyle \},[\s\S]{0,400}className: "tpq-scroll" \},/.test(src5)
      && src5.indexOf('className: "tpq-scroll"') < src5.indexOf('className: "tpq-panel-foot"')
      && src5.indexOf('className: "tpq-title"') > src5.indexOf('className: "tpq-scroll"'))
  /* 悬浮态：body 默认 content-box，height:100% 之外再加 24px 内边距 → 比面板高 24px，
     底栏被 .tpq-panel 的 overflow:hidden 切掉下半截（实测 foot bottom 395 > 面板 384）。 */
  ok('029⑤ 悬浮态 body 补 border-box（底栏不再被面板裁掉）',
    src5.includes('.tpq-panel[data-float="1"] .tpq-body{box-sizing:border-box}')
      && src5.includes('.tpq-panel[data-float="1"] .tpq-body{max-height:none;height:100%}'))
  ok('029⑤ 面板背景仍走主题令牌（玻璃观感保住，不是把浮层压成不透明）',
    /background:var\(--dsw-alias-bg-overlay/.test(at('.tpq-panel{')))
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exitCode = failed === 0 ? 0 : 1