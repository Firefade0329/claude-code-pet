import { test, expect, mock } from 'claude-code/testing'

const PROPS = { hasSurvey: false, isWorking: false, maxRows: 20, bodyColumns: 120, scroll: { offset: 0, bodyRows: 20 }, view: {} } as any
const mount = ($: any, surface: 'desktop' | 'terminal') => $.ui.mount({ plugin: 'pet', surface, component: 'AbovePrompt', props: PROPS })

let toastSink: string[] | null = null
let toolGate: Promise<void> | null = null
let releaseGate: () => void = () => {}      // a test sets it to keep a call to the Agent tool open until it opens the gate
// everything beneath the plugin that a real session would answer
async function engine($: any, on: any, entries?: Record<string, unknown>, shared?: boolean) {
  const clock = mock.clock(on)
  if (shared && entries) {      // a store the test can write to as well, as another conversation does
    on('store.get', (_: any, e: any) => ({ value: entries[e.key] } as any))
    on('store.set', (_: any, e: any) => { entries[e.key] = e.value; return { value: undefined } as any })
  } else mock.store(on, entries)
  on('ui.toast', (_: any, e: any) => { toastSink?.push(e.text); return { value: undefined } as any })
  on('fs.read', () => ({ value: { base64: 'AAAA' } } as any))
  on('session.start', () => ({ cwd: '/test' } as any))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId } as any))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text } as any))
  on('turn.complete', () => ({ text: '' } as any))
  on('tool.call', async (_: any, e: any) => {
    if (toolGate && e.tool === 'Agent') await toolGate
    return { result: 'ok' } as any
  })
  on('classic.PermissionRequest', () => ({}))
  await clock.set(1_700_000_000_000)      // a realistic time of day (the mock clock would start at 0)
  return clock
}
const count = async (m: any, text: RegExp | string) => (await m.findAll({ type: 'Text', text })).length
const countBtn = async (m: any, text: RegExp | string) => (await m.findAll({ type: 'Button', text })).length

for (const surface of ['desktop', 'terminal'] as const) {
  test(`band draws on ${surface}`, async ($, on) => {
    engine($, on)
    expect(await mount($, surface)).toBeDefined()
  })
}

test('pat: reacts, adds affection (capped per day), then clears by itself', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  const patLine = /这、这样不太合规矩|谢、谢谢主人|请不要这样，主人|主人的手好温暖/
  await $.ui.press({ plugin: 'pet', key: 'pat' })
  expect(await count(m, patLine)).toBe(1)
  await clock.advance(3000)
  expect(await count(m, patLine)).toBe(0)
  for (let i = 0; i < 6; i++) {
    await $.ui.press({ plugin: 'pet', key: 'pat' })
    await clock.advance(3000)
  }
  // 7 pats in total, only the first 5 add affection
  expect(await count(m, 'Lv.1 · 5')).toBe(1)
})

test('poke: shows its reaction, then returns to the normal line', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  const pokeLine = /呀！主人有何吩咐|请问有什么事吗|请不要吓我|（探头）/
  await $.ui.press({ plugin: 'pet', key: 'poke' })
  expect(await count(m, pokeLine)).toBe(1)
  await clock.advance(3000)
  expect(await count(m, pokeLine)).toBe(0)
})

test('wait: only a real permission dialog makes the pet wait; the tool call that follows ends it', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  const waitLine = /需要您确认|请您过目|等候您的指示/
  expect(await count(m, waitLine)).toBe(0)
  await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'ls' } } as any)
  expect(await count(m, waitLine)).toBe(1)
  await $.tool.call({ tool: 'Bash', tool_use_id: 't1', command: 'ls' } as any)
  expect(await count(m, waitLine)).toBe(0)
})

test('sleep: falls asleep after 5 quiet minutes, wakes up on a poke', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  const sleepLine = /轻轻打盹|稍微休息一下|Zzz/
  await clock.advance(4 * 60 * 1000)
  expect(await count(m, sleepLine)).toBe(0)
  await clock.advance(2 * 60 * 1000)
  expect(await count(m, sleepLine)).toBe(1)
  await $.ui.press({ plugin: 'pet', key: 'poke' })
  expect(await count(m, sleepLine)).toBe(0)
})

test('rest: after an hour of steady work the pet asks for a break, "知道啦" quiets it', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  const restLine = /连续工作一小时|休息一下对身体好|已工作一小时/
  for (let i = 0; i < 5; i++) {
    await $.turn.start({ text: 'hi', turnId: 't' + i } as any)
    await clock.advance(10 * 60 * 1000)
  }
  expect(await count(m, restLine)).toBe(0)
  await $.turn.start({ text: 'hi', turnId: 'tx' } as any)
  await clock.advance(10 * 60 * 1000 + 30000)
  expect(await count(m, restLine)).toBe(1)
  await $.ui.press({ plugin: 'pet', key: 'rest' })
  expect(await count(m, restLine)).toBe(0)
})

test('focus: 25 minute timer counts down, finishes by itself and counts a tomato', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.ui.press({ plugin: 'pet', key: 'focus' })
  expect(await countBtn(m, /放弃 · 剩25分/)).toBe(1)
  await clock.advance(26 * 60 * 1000)
  expect(await countBtn(m, /放弃 · 剩/)).toBe(0)
  expect(await countBtn(m, /1 番茄/)).toBe(1)
})

test('achievements: the first finished turn unlocks one', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  expect(await countBtn(m, /成就 0\/\d+/)).toBe(1)
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 't1' } as any)
  expect(await countBtn(m, /成就 1\/\d+/)).toBe(1)
})



test('greet: the pet greets right after the start, then settles to idle', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  const hello = /早上好|中午好|下午好|晚上好|夜深了|欢迎回来|主人，您来了/
  expect(await count(m, hello)).toBe(1)
  await clock.advance(9000)
  expect(await count(m, hello)).toBe(0)
})

test('streak: a session left open overnight counts the next day on its first prompt', { timeoutMs: 60000 }, async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await clock.advance(24 * 60 * 60 * 1000 + 60000)
  expect(await count(m, /连续第 2 天/)).toBe(0)
  await $.turn.start({ text: 'hi', turnId: 'n1' } as any)
  expect(await count(m, /连续第 2 天/)).toBe(1)
})



test('long task: a 3 minute turn leaves a pose and a line that stay until the next prompt', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 180000, isAborted: false, turnId: 'L1' } as any)
  await clock.advance(60000)
  expect(await count(m, /3 分钟/)).toBe(1)
  await $.turn.start({ text: 'next', turnId: 'L2' } as any)
  expect(await count(m, /3 分钟/)).toBe(0)
})

test('demo command: /pet rest shows the reminder button', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  await $.command.run({ command: 'pet', args: 'rest', origin: { kind: 'composer' }, presentation: {} } as any)
  expect(await countBtn(m, /知道啦/)).toBe(1)
})


test('shared store: points earned in another conversation are not overwritten', async ($, on) => {
  const clock = await engine($, on, { affection: 100 })      // this conversation has not loaded it (its own value is still 0)
  const m = await mount($, 'desktop')
  await $.ui.press({ plugin: 'pet', key: 'pat' })
  await counted(clock)
  expect(await count(m, /Lv\.4/)).toBe(1)      // 100 + 1 = 101 points (Lv.4 = 72..120 on the 0.4.0 curve), not 0 + 1
})

test('usage warning: shows once when 5H crosses 80%, can be dismissed, goes away by itself after 5 minutes', async ($, on) => {
  const clock = await engine($, on)
  on('session.measure', (_: any, e: any) => ({ changed: e.changed } as any))
  const m = await mount($, 'desktop')
  const warnLine = /五小时额度/
  const measure = (p: number, at = '2030-01-01T00:00:00Z') => $.session.measure({ context: { window: 1000000 }, rateLimits: [{ kind: 'five_hour', percentUsed: p, resetsAt: at }], changed: ['rateLimits'] } as any)
  await measure(70)
  expect(await count(m, warnLine)).toBe(0)
  await measure(82)
  expect(await count(m, warnLine)).toBe(1)
  await $.ui.press({ plugin: 'pet', key: 'warnok' })
  expect(await count(m, warnLine)).toBe(0)
  await measure(85)                       // still above: no second warning
  expect(await count(m, warnLine)).toBe(0)
  await measure(60)                       // clearly below: armed again
  await measure(90)                       // ...but it is the same reset cycle, already warned about
  expect(await count(m, warnLine)).toBe(0)
  await measure(60, '2030-01-01T05:00:00Z')
  await measure(90, '2030-01-01T05:00:00Z')      // a new cycle warns again
  expect(await count(m, warnLine)).toBe(1)
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await clock.advance(6 * 60 * 1000)      // not dismissed: gone after 5 minutes
  expect(await count(m, warnLine)).toBe(0)
})


test('level up: crossing a level shows its line and pose', async ($, on) => {
  const clock = await engine($, on, { affection: 9 })
  const m = await mount($, 'desktop')
  await $.ui.press({ plugin: 'pet', key: 'pat' })      // 9 + 1 = 10 points = level 2
  await counted(clock)
  expect(await count(m, /提升到 Lv\.2/)).toBe(1)
})

test('usage warning: a cycle already warned about in another conversation stays quiet', async ($, on) => {
  await engine($, on, { warned5: Date.parse('2030-01-01T00:00:00Z') })
  on('session.measure', (_: any, e: any) => ({ changed: e.changed } as any))
  const m = await mount($, 'desktop')
  await $.session.measure({ context: { window: 1000000 }, rateLimits: [{ kind: 'five_hour', percentUsed: 90, resetsAt: '2030-01-01T00:00:00Z' }], changed: ['rateLimits'] } as any)
  expect(await count(m, /五小时额度/)).toBe(0)
})

test('narrow window: the right-hand info columns are dropped', async ($, on) => {
  await engine($, on)
  const wide = await mount($, 'desktop')
  expect(await count(wide, /5H 重置/)).toBe(1)
  const narrow = await $.ui.mount({ plugin: 'pet', surface: 'desktop', component: 'AbovePrompt', props: { ...PROPS, bodyColumns: 60 } })
  expect(await count(narrow, /5H 重置/)).toBe(0)
  expect(await countBtn(narrow, /成就 \d+\/\d+/)).toBe(1)      // the achievements button moved into the button row
  expect(await countBtn(narrow, /今日 \d+ 轮/)).toBe(1)
})

test('break: a finished focus timer starts a 5 minute break; pats do not end it, a prompt does', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  const brk = /请放松一下|请稍作休息|休息中休息中|五分钟，什么都不用想|好好歇一会儿|喝口水/
  await $.ui.press({ plugin: 'pet', key: 'focus' })
  await clock.advance(26 * 60 * 1000)
  expect(await countBtn(m, /结束休息/)).toBe(1)
  await clock.advance(10000)
  expect(await count(m, brk)).toBe(1)
  await $.ui.press({ plugin: 'pet', key: 'pat' })
  await clock.advance(5000)
  expect(await countBtn(m, /结束休息/)).toBe(1)
  await $.turn.start({ text: 'hi', turnId: 'b1' } as any)
  expect(await countBtn(m, /结束休息/)).toBe(0)
})

test('break: ends by itself after 5 minutes', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.ui.press({ plugin: 'pet', key: 'focus' })
  await clock.advance(26 * 60 * 1000)
  expect(await countBtn(m, /结束休息/)).toBe(1)
  await clock.advance(5 * 60 * 1000)
  expect(await countBtn(m, /结束休息/)).toBe(0)
})

test('summary: the today button opens a panel with the numbers', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 's1' } as any)
  expect(await countBtn(m, /今日小结/)).toBe(0)
  await $.ui.press({ plugin: 'pet', key: 'sum' })
  expect(await countBtn(m, /今日小结/)).toBe(1)
  expect(await count(m, /对话 1 轮/)).toBe(1)
})

test('compact: the pet shows the compaction while it runs, and says when it is done', async ($, on) => {
  const during = /整理对话记录|压缩中，请勿打扰|整理中整理中|把记忆压一压|在帮你整理记忆|重要的我都会留着/
  let m: any
  let seen = -1
  on('session.compact', async () => {
    seen = await count(m, during)
    return { messages: [{ role: 'user', text: 'summary', toolUses: [], toolResults: [] }], tokensBefore: 100000, tokensAfter: 20000 } as any
  })
  await engine($, on)
  m = await mount($, 'desktop')
  await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'hi', toolUses: [], toolResults: [] }] } as any)
  expect(seen).toBe(1)
  expect(await count(m, /整理完毕|压缩完成|整理好啦|腾出好多空间|整理好了|轻松多啦|轻装上阵/)).toBe(1)
  expect(await count(m, during)).toBe(0)
})

test('compact button: shows from 80% context, fills /compact for the person to confirm', async ($, on) => {
  let filled = ''
  on('prompt.fill', (_: any, e: any) => { filled = e.text; return { isFilled: true } as any })
  on('session.measure', (_: any, e: any) => ({ changed: e.changed } as any))
  await engine($, on)
  const m = await mount($, 'desktop')
  const measure = (p: number) => $.session.measure({ context: { window: 1000000, percent: p }, rateLimits: [], changed: ['context'] } as any)
  await measure(60)
  expect(await countBtn(m, /压缩上下文/)).toBe(0)
  await measure(82)
  expect(await countBtn(m, /压缩上下文/)).toBe(1)
  await $.ui.press({ plugin: 'pet', key: 'compact' })
  expect(filled).toBe('/compact ')
})


// ---------- achievements ----------
const press = ($: any, key: string) => $.ui.press({ plugin: 'pet', key })
// a click on her ends when the reaction shows; what it is worth is counted right after it, in the background
const counted = (clock: any) => clock.advance(50)
const hasText = async (m: any, re: RegExp) => (await count(m, re)) > 0
// an achievement may be on a later page of its group: looks through all of them
const inAch = async ($: any, m: any, re: RegExp) => {
  for (let i = 0; i < 6; i++) {
    if (await hasText(m, re)) return true
    if ((await countBtn(m, /下一页/)) === 0) return false
    await $.ui.press({ plugin: 'pet', key: 'ach-next' })
  }
  return false
}

test('achievements: the panel is grouped; unlocked and locked ones are listed apart, locked ones show progress', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 'a1' } as any)
  await press($, 'ach')
  expect(await countBtn(m, /对话与工具 1\/13/)).toBe(1)
  expect(await countBtn(m, /隐藏 0\/5/)).toBe(1)
  await press($, 'ag-chat')
  expect(await inAch($, m, /✓ 初次见面/)).toBe(true)
  expect(await inAch($, m, /· 小有成就.*1\/100/)).toBe(true)
})

test('achievements: hidden ones are not revealed until unlocked', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  await press($, 'ach')
  await press($, 'ag-secret')
  expect(await hasText(m, /别吵醒我|戳戳戳|不听劝|贴心安慰|全部收集/)).toBe(false)
  expect(await hasText(m, /还有 5 个隐藏成就/)).toBe(true)
})

test('achievements: an unlock gives its affection reward once (first = +3)', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 'r1' } as any)
  expect(await count(m, /Lv\.1 · 4\//)).toBe(1)      // a finished turn gives 1, the "first" achievement round(2 * 1.3) = 3
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 'r2' } as any)
  expect(await count(m, /Lv\.1 · 5\//)).toBe(1)
})

test('achievements: 5 quick pokes unlock the hidden 戳戳戳, 50 pokes unlock 戳戳乐', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  for (let i = 0; i < 5; i++) await press($, 'poke')
  await counted(clock)
  await press($, 'ach')
  await press($, 'ag-secret')
  expect(await inAch($, m, /✓ 戳戳戳/)).toBe(true)
  for (let i = 0; i < 45; i++) {
    await clock.advance(11000)
    await press($, 'poke')
  }
  await counted(clock)
  await press($, 'ag-play')
  expect(await inAch($, m, /✓ 戳戳乐/)).toBe(true)
})

test('achievements: poking her awake 10 times unlocks 别吵醒我', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  for (let i = 0; i < 10; i++) {
    await clock.advance(6 * 60 * 1000)
    await press($, 'poke')
  }
  await counted(clock)
  await press($, 'ach')
  await press($, 'ag-secret')
  expect(await inAch($, m, /✓ 别吵醒我/)).toBe(true)
})

test('achievements: carrying on 5 times while a real rest reminder is on unlocks 不听劝', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await $.turn.start({ text: 'hi', turnId: 'w0' } as any)      // a stretch of work starts
  for (let i = 0; i < 7; i++) {
    await clock.advance(10 * 60 * 1000)      // an hour later the real reminder is on
    if (i === 3) await $.ui.press({ plugin: 'pet', key: 'pat' })      // (the person is there: a click after 40 minutes)
  }
  await clock.advance(30000)
  expect(await countBtn(m, /知道啦/)).toBe(1)
  for (let i = 0; i < 5; i++) await $.turn.start({ text: 'hi', turnId: 'i' + i } as any)
  await press($, 'ach')
  await press($, 'ag-secret')
  expect(await inAch($, m, /✓ 不听劝/)).toBe(true)
})

test('achievements: errors, 95% usage and a full break unlock theirs', async ($, on) => {
  const clock = await engine($, on)
  on('session.measure', (_: any, e: any) => ({ changed: e.changed } as any))
  const m = await mount($, 'desktop')
  for (let i = 0; i < 10; i++) await $.turn.complete({ reason: 'error', answer: '', durationMs: 1000, isAborted: false, turnId: 'e' + i } as any)
  await $.session.measure({ context: { window: 1000000 }, rateLimits: [{ kind: 'five_hour', percentUsed: 96, resetsAt: '2030-01-01T00:00:00Z' }], changed: ['rateLimits'] } as any)
  await press($, 'focus')
  await clock.advance(26 * 60 * 1000)
  await clock.advance(5 * 60 * 1000 + 2000)
  await press($, 'ach')
  await press($, 'ag-misc')
  expect(await inAch($, m, /✓ 屡败屡战/)).toBe(true)
  expect(await inAch($, m, /✓ 极限操作/)).toBe(true)
  await press($, 'ag-focus')
  expect(await inAch($, m, /✓ 好好休息/)).toBe(true)
})

test('achievements: old saved stats without the newer counters still load and count on', async ($, on) => {
  await engine($, on, { stats: { turns: 99, tools: 5, pats: 0, focus: 0, night: 0, longest: 0 }, achieved: ['first'] })
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 'o1' } as any)
  await press($, 'ach')
  await press($, 'ag-chat')
  expect(await inAch($, m, /✓ 小有成就/)).toBe(true)      // 99 + 1 = 100
})

test('achievements: many unlocked at once give one toast, not a flood', async ($, on) => {
  const toasts: string[] = []
  toastSink = toasts
  const clock = await engine($, on, { stats: { turns: 600, tools: 1200, pats: 60, focus: 12, night: 1, longest: 700000 }, achieved: [] })
  await mount($, 'desktop')
  await press($, 'poke')
  await counted(clock)
  expect(toasts.filter(t => /一口气解锁了/.test(t)).length).toBe(1)
  expect(toasts.filter(t => /^达成成就|^成就解锁|^新成就/.test(t)).length).toBe(0)
})

test('achievements: unlocking the last ordinary one unlocks 全部收集', async ($, on) => {
  const clock = await engine($, on, {
    stats: { turns: 10000, tools: 500000, pats: 1000, focus: 50, night: 1, longest: 181 * 60000, pokes: 50, compacts: 100, breaks: 10, errors: 10, peak: 1, wakes: 0, bursts: 0, ignored: 0, recoveries: 10, busyDays: 10, agentsMade: 1000, swarm: 15 },
    streak: { last: '2000-1-1', n: 100, max: 100 },
    affection: 1975 + 2500,
    today: { d: dayKey(new Date(1_700_000_000_000)), turns: 50, tools: 0, pats: 0, focus: 0 },
    achieved: [],
  })
  const m = await mount($, 'desktop')
  await press($, 'poke')
  await counted(clock)
  await press($, 'ach')
  await press($, 'ag-secret')
  expect(await inAch($, m, /✓ 全部收集/)).toBe(true)
})

// ---------- real time, several conversations, arithmetic ----------
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`

test('time: yesterday means the previous calendar day, whatever the length of today', async ($, on) => {
  const y = new Date(1_700_000_000_000)
  y.setDate(y.getDate() - 1)
  await engine($, on, { streak: { last: dayKey(y), n: 4, max: 4 } })
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'hi', turnId: 'd1' } as any)
  expect(await count(m, /连续第 5 天/)).toBe(1)
})

test('several conversations: pats already used up today in another conversation are not paid again', async ($, on) => {
  const clock = await engine($, on, { today: { d: dayKey(new Date(1_700_000_000_000)), turns: 0, tools: 0, pats: 5, focus: 0 }, affection: 10, streak: { last: dayKey(new Date(1_700_000_000_000)), n: 1, max: 1 } })
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await clock.advance(1000)
  expect(await count(m, /Lv\.2 · 10\//)).toBe(1)
  await press($, 'pat')
  expect(await count(m, /Lv\.2 · 10\//)).toBe(1)      // 10 stays 10: no point for a 6th pat of the day
})

test('several conversations: a day already counted by another conversation is not counted again', async ($, on) => {
  const toasts: string[] = []
  toastSink = toasts
  await engine($, on, { streak: { last: dayKey(new Date(1_700_000_000_000)), n: 3, max: 3 } })
  await mount($, 'desktop')
  await $.turn.start({ text: 'hi', turnId: 'c1' } as any)
  expect(toasts.filter(t => /连续第/.test(t)).length).toBe(0)
})

test('terminal: the same buttons work there (a reminder can be dismissed, pat and the achievements panel work)', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'terminal')
  await $.command.run({ command: 'pet', args: 'rest', origin: { kind: 'composer' }, presentation: {} } as any)
  expect(await countBtn(m, /知道啦/)).toBe(1)
  await press($, 'rest')
  expect(await countBtn(m, /知道啦/)).toBe(0)
  await press($, 'pat')
  expect(await count(m, /\(done|\(idle|♥Lv\.1/)).toBeGreaterThan(0)
  await press($, 'ach')
  expect(await countBtn(m, /对话与工具 0\/13/)).toBe(1)
})

test('focus: she does not fall asleep during a focus timer, and starting one wakes her', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  const sleepLine = /轻轻打盹|稍微休息一下|Zzz|主人不在的时候|再眯一会儿|打哈欠|睡着前最后一句|梦里也在等你|你回来了就叫我|靠着桌子睡着/
  await clock.advance(6 * 60 * 1000)
  expect(await count(m, sleepLine)).toBe(1)            // asleep after 5 quiet minutes
  await press($, 'focus')
  await clock.advance(1000)
  expect(await count(m, sleepLine)).toBe(0)            // starting the timer woke her
  await clock.advance(10 * 60 * 1000)
  expect(await count(m, sleepLine)).toBe(0)            // 10 quiet minutes later she is still awake
  expect(await countBtn(m, /放弃 · 剩/)).toBe(1)
})

test('break: the button row stays short (no focus button next to the break button)', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await press($, 'focus')
  await clock.advance(26 * 60 * 1000)
  expect(await countBtn(m, /结束休息/)).toBe(1)
  expect(await countBtn(m, /专注 25 分钟|放弃 · 剩/)).toBe(0)
  await press($, 'brk')
  expect(await countBtn(m, /专注 25 分钟/)).toBe(1)      // ending the break brings the focus button back
})

test('demo: /pet break is not counted as a real break', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.command.run({ command: 'pet', args: 'break', origin: { kind: 'composer' }, presentation: {} } as any)
  expect(await countBtn(m, /结束休息/)).toBe(1)
  await clock.advance(2 * 60 * 1000)
  expect(await countBtn(m, /结束休息/)).toBe(0)
  await press($, 'ach')
  await press($, 'ag-focus')
  expect(await inAch($, m, /✓ 好好休息/)).toBe(false)
})

test('demo: /pet version tells which build is loaded', async ($, on) => {
  await engine($, on)
  await mount($, 'desktop')
  const r: any = await $.command.run({ command: 'pet', args: 'version', origin: { kind: 'composer' }, presentation: {} } as any)
  expect(JSON.stringify(r)).toMatch(/桌宠 v\d+\.\d+\.\d+ · built \d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
})

test('rest: one very long turn (70 minutes) still counts as continuous work, so the one-hour reminder comes', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  const restLine = /连续工作一小时|休息一下对身体好|已工作一小时/
  await $.turn.start({ text: 'big task', turnId: 'long1' } as any)
  for (let i = 0; i < 7; i++) {
    await clock.advance(10 * 60 * 1000)      // no tool calls, no turn.complete: just one long turn
    if (i === 3) await $.ui.press({ plugin: 'pet', key: 'pat' })      // ... and the person is there: a click after 40 minutes
  }
  await clock.advance(30000)
  expect(await count(m, restLine)).toBe(1)
})

test('rest: a long run with nobody there (no prompt, no click for 70 minutes) brings no reminder', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  const restLine = /连续工作一小时|休息一下对身体好|已工作一小时/
  await $.turn.start({ text: 'big task', turnId: 'away1' } as any)
  for (let i = 0; i < 7; i++) await clock.advance(10 * 60 * 1000)
  await clock.advance(30000)
  expect(await count(m, restLine)).toBe(0)
})

test('rest: coming back after a long run starts a new stretch of work, with no reminder for the hours the machine worked alone', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  const restLine = /连续工作一小时|休息一下对身体好|已工作一小时/
  await $.turn.start({ text: 'big task', turnId: 'back1' } as any)
  for (let i = 0; i < 12; i++) await clock.advance(10 * 60 * 1000)      // two hours alone
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 2 * 60 * 60 * 1000, isAborted: false, turnId: 'back1' } as any)
  await clock.advance(10000)
  await $.turn.start({ text: 'thanks, next', turnId: 'back2' } as any)
  await clock.advance(90000)
  expect(await count(m, restLine)).toBe(0)
})

test('rest: waiting for a permission answer for a long time does not count as work', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  const restLine = /连续工作一小时|休息一下对身体好|已工作一小时/
  await $.turn.start({ text: 'task', turnId: 'w1' } as any)
  await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'ls' } } as any)
  for (let i = 0; i < 7; i++) await clock.advance(10 * 60 * 1000)
  await clock.advance(30000)
  expect(await count(m, restLine)).toBe(0)
})

test('demo: carrying on after /pet rest is not counted as ignoring a real reminder', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'hi', turnId: 'dr0' } as any)
  await $.command.run({ command: 'pet', args: 'rest', origin: { kind: 'composer' }, presentation: {} } as any)
  for (let i = 0; i < 6; i++) await $.turn.start({ text: 'hi', turnId: 'dr' + (i + 1) } as any)
  await press($, 'ach')
  await press($, 'ag-secret')
  expect(await inAch($, m, /✓ 不听劝/)).toBe(false)
})

// ---------- audit follow-ups (0.3.4) ----------
test('pat: ten clicks at the same moment still pay only five', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await Promise.all(Array.from({ length: 10 }, () => press($, 'pat')))
  await counted(clock)
  expect(await count(m, /Lv\.1 · 5\//)).toBe(1)
})

test('damaged saved numbers count as 0 instead of turning into null', async ($, on) => {
  await engine($, on, { affection: 'abc', streak: { last: 'x', n: 'z', max: null }, today: { d: 'x', turns: 'q', tools: null, pats: 'p', focus: {} } })
  const m = await mount($, 'desktop')
  await press($, 'pat')
  expect(await count(m, /null|NaN/)).toBe(0)
  expect(await count(m, /Lv\.\d+ · \d+\//)).toBe(1)
})

test('check-in: the reward grows with the streak (3 + days - 1, at most 8) and a broken streak starts again at 3', async ($, on) => {
  const day = (back: number) => {
    const d = new Date(1_700_000_000_000)
    d.setDate(d.getDate() - back)
    return dayKey(d)
  }
  // yesterday was day 4 of a streak: today is day 5 -> 3 + 4 = 7 points (the "three days" achievement is already counted: max 4)
  await engine($, on, { streak: { last: day(1), n: 4, max: 4 }, achieved: ['str3'] })
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'hi', turnId: 'ci1' } as any)
  expect(await count(m, /Lv\.1 · 7\//)).toBe(1)
})

test('check-in: a broken streak starts again and pays 3', async ($, on) => {
  const d = new Date(1_700_000_000_000)
  d.setDate(d.getDate() - 3)
  await engine($, on, { streak: { last: dayKey(d), n: 9, max: 9 }, achieved: ['str3', 'str7'] })
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'hi', turnId: 'ci2' } as any)
  expect(await count(m, /Lv\.1 · 3\//)).toBe(1)
})

test('focus: pressing the button again gives the timer up', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  await press($, 'focus')
  expect(await countBtn(m, /放弃 · 剩/)).toBe(1)
  await press($, 'focus')
  expect(await countBtn(m, /放弃 · 剩/)).toBe(0)
  expect(await countBtn(m, /专注 25 分钟/)).toBe(1)
})

test('context warning: once at 85%, not again while it stays high, again after it fell clearly below', async ($, on) => {
  const toasts: string[] = []
  toastSink = toasts
  await engine($, on)
  on('session.measure', (_: any, e: any) => ({ changed: e.changed } as any))
  const measure = (p: number) => $.session.measure({ context: { window: 1000000, percent: p }, rateLimits: [], changed: ['context'] } as any)
  await mount($, 'desktop')
  await measure(70)
  const base = toasts.length
  await measure(86)
  expect(toasts.length).toBe(base + 1)
  await measure(90)
  expect(toasts.length).toBe(base + 1)
  await measure(60)
  await measure(88)
  expect(toasts.length).toBe(base + 2)
})

test('compaction: when it is skipped nothing is celebrated or counted', async ($, on) => {
  let m: any
  on('session.compact', async () => ({ skip: 'nothing to do' } as any))
  await engine($, on)
  m = await mount($, 'desktop')
  await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'hi', toolUses: [], toolResults: [] }] } as any)
  expect(await count(m, /整理完毕|压缩完成|整理好啦|腾出好多空间|整理好了|轻松多啦|轻装上阵/)).toBe(0)
  await press($, 'ach')
  await press($, 'ag-misc')
  expect(await inAch($, m, /✓ 轻装上阵/)).toBe(false)
})

test('an achievement id that no longer exists is not counted in the shown total', async ($, on) => {
  await engine($, on, { achieved: ['first', 'removed-long-ago'] })
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await $.turn.start({ text: 'hi', turnId: 'x1' } as any)
  expect(await countBtn(m, /成就 1\/55/)).toBe(1)
})

// ---------- affection model v2 (0.4.0) ----------
const todayKey = () => dayKey(new Date(1_700_000_000_000))
const heartOf = (m: any, re: RegExp) => count(m, re)

test('points: the first 10 turns of a day are worth 1, the next ones 0.5 (12 turns = 11, plus the first achievement)', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  for (let i = 0; i < 12; i++) await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 'p' + i } as any)
  expect(await heartOf(m, /Lv\.2 · 14\/35/)).toBe(1)      // 10 + 0.5 + 0.5 = 11, "first" gives round(2 * 1.3) = 3
})

test('points: after the 80th turn of a day a turn is worth nothing', async ($, on) => {
  await engine($, on, { today: { d: todayKey(), turns: 80, tools: 0, pats: 0, focus: 0, rests: 0, pts: 25 }, achieved: ['first', 'day50'], stats: { turns: 80 } })
  const m = await mount($, 'desktop')
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 'cap1' } as any)
  expect(await heartOf(m, /Lv\.1 · 0\/10/)).toBe(1)
})

test('points: a focus timer is worth 2 for the first four of a day, then nothing', async ($, on) => {
  const clock = await engine($, on, { achieved: ['foc1'] })
  const m = await mount($, 'desktop')
  await press($, 'focus')
  await clock.advance(26 * 60 * 1000)
  expect(await heartOf(m, /Lv\.1 · 2\/10/)).toBe(1)
})

test('points: the fifth timer of a day pays nothing', async ($, on) => {
  const clock = await engine($, on, { achieved: ['foc1'], today: { d: todayKey(), turns: 0, tools: 0, pats: 0, focus: 4, rests: 0, pts: 8 } })
  const m = await mount($, 'desktop')
  await press($, 'focus')
  await clock.advance(26 * 60 * 1000)
  expect(await heartOf(m, /Lv\.1 · 0\/10/)).toBe(1)
})

test('points: a full 5 minute rest is worth 1', async ($, on) => {
  const clock = await engine($, on, { achieved: ['foc1', 'brk1'] })
  const m = await mount($, 'desktop')
  await press($, 'focus')
  await clock.advance(26 * 60 * 1000)
  await clock.advance(5 * 60 * 1000 + 2000)
  expect(await heartOf(m, /Lv\.1 · 3\/10/)).toBe(1)      // 2 for the timer + 1 for the rest
})

test('streak: a weekend off does not break it (Friday -> Monday), a longer gap does', async ($, on) => {
  const friday = new Date(2023, 10, 17)
  const monday = new Date(2023, 10, 20, 12, 0, 0).getTime()
  const clock = await engine($, on, { streak: { last: dayKey(friday), n: 4, max: 4 }, achieved: ['str3'] })
  const m = await mount($, 'desktop')
  await clock.set(monday)
  await $.turn.start({ text: 'hi', turnId: 'wk1' } as any)
  expect(await heartOf(m, /Lv\.1 · 7\/10/)).toBe(1)      // day 5: 3 + 4
})

test('streak: Thursday -> Monday is a real gap and starts again at 3', async ($, on) => {
  const thursday = new Date(2023, 10, 16)
  const monday = new Date(2023, 10, 20, 12, 0, 0).getTime()
  const clock = await engine($, on, { streak: { last: dayKey(thursday), n: 4, max: 4 }, achieved: ['str3'] })
  const m = await mount($, 'desktop')
  await clock.set(monday)
  await $.turn.start({ text: 'hi', turnId: 'wk2' } as any)
  expect(await heartOf(m, /Lv\.1 · 3\/10/)).toBe(1)
})

test('migration: an old save keeps its level (old Lv.6 at 153 points becomes the new Lv.6 at 180), once', async ($, on) => {
  const clock = await engine($, on, { affection: 153, streak: { last: todayKey(), n: 1, max: 1 } })
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await clock.advance(1000)
  expect(await heartOf(m, /Lv\.6 · 180\/250/)).toBe(1)
})

test('migration: a high old level is kept too (old Lv.10 at 418 becomes 517), and a migrated save is left alone', async ($, on) => {
  const clock = await engine($, on, { affection: 418, streak: { last: todayKey(), n: 1, max: 1 } })
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await clock.advance(1000)
  expect(await heartOf(m, /Lv\.10 · 517\/625/)).toBe(1)
})

test('migration: a save already on the new model is not touched', async ($, on) => {
  const clock = await engine($, on, { affection: 153, model: 2, streak: { last: todayKey(), n: 1, max: 1 } })
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await clock.advance(1000)
  expect(await heartOf(m, /Lv\.5 · 153\/180/)).toBe(1)
})

test('summary: shows today\'s points', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 'sm1' } as any)
  await press($, 'sum')
  expect(await heartOf(m, /今日心意 \+4/)).toBe(1)      // 1 for the turn + 3 for "first"
})

test('achievement rewards are scaled: the total is about a sixth of what Lv.20 needs', async ($, on) => {
  await engine($, on, { achieved: [] })
  await mount($, 'desktop')
  // the same arithmetic as the code: Math.round(rw * 1.3) over the 55 base rewards
  const base = [2, 3, 5, 8, 12, 5, 4, 4, 8, 3, 5, 6, 10, 20, 3, 4, 5, 6, 0, 3, 6, 10, 3, 2, 5, 10, 2, 6, 3, 4, 8, 2, 6, 4, 5, 4, 5, 5, 5, 4, 10, 2, 3, 5,
    3, 3, 2, 3, 3, 0, 0, 2, 2, 2, 2]      // (the second row: the high steps of 0.7.0)
  const total = base.reduce((n, r) => n + Math.round(r * 1.3), 0)
  expect(base.length).toBe(55)
  expect(total).toBeGreaterThan(250)
  expect(total / 1975).toBeLessThan(0.18)
})

// ---------- mood: the face and the line she shows while plainly idle ----------
const at = (h: number, mi = 0, d = 15) => new Date(2023, 10, d, h, mi).getTime()      // local time; the mock clock only moves forward, so always after 14 Nov 2023
const MOODS: Record<string, RegExp> = {
  happy: /今天心情很好，主人|托主人的福|能为主人效劳|请放心，我状态很好/,
  sleepy: /夜深了，主人|已经很晚了|（轻轻打了个哈欠）失礼了|熬夜对身体不好/,
  worried: /情况似乎不太理想|有些状况需要留心|我有些担心，请主人多加留意/,
  excited: /今天事务颇多|今天进展不错|主人今天格外勤勉/,
}
const moodsShown = async (m: any) => {
  const r: string[] = []
  for (const k of Object.keys(MOODS)) if ((await count(m, MOODS[k])) > 0) r.push(k)
  return r
}
const finishTurn = async ($: any, clock: any, id: string, reason: string = 'answer') => {
  await $.turn.start({ text: 'hi', turnId: id } as any)
  await clock.advance(1000)
  await $.turn.complete({ reason, answer: '', durationMs: 1000, isAborted: false, turnId: id } as any)
  await clock.advance(8000)      // the short "done" or "worry" pose is over
}

test('mood: calm by day, no mood line shows', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  expect(await moodsShown(m)).toEqual([])
})

for (const [h, mi, d, want] of [[22, 59, 15, []], [23, 0, 15, ['sleepy']], [4, 59, 16, ['sleepy']], [5, 0, 16, []]] as [number, number, number, string[]][]) {
  test(`mood: sleepy from 23:00 until 05:00 (${h}:${String(mi).padStart(2, '0')})`, async ($, on) => {
    const clock = await engine($, on)
    await clock.set(at(h, mi, d))
    const m = await mount($, 'desktop')
    expect(await moodsShown(m)).toEqual(want)
  })
}

test('mood: a head pat makes her happy for a while, and then it is over', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  await $.ui.press({ plugin: 'pet', key: 'pat' })
  await clock.advance(3000)
  expect(await moodsShown(m)).toEqual(['happy'])
  await clock.advance(16 * 60 * 1000)
  await finishTurn($, clock, 'p1')
  expect(await moodsShown(m)).toEqual([])
})

test('mood: an error worries her, and it passes after five minutes', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  await finishTurn($, clock, 'e1', 'error')
  expect(await moodsShown(m)).toEqual(['worried'])
  await clock.advance(6 * 60 * 1000)
  await finishTurn($, clock, 'e2')
  expect(await moodsShown(m)).toEqual([])
})

test('mood: worry wins over happiness, whichever came first', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  await $.ui.press({ plugin: 'pet', key: 'pat' })
  await clock.advance(3000)
  await finishTurn($, clock, 'w1', 'error')
  expect(await moodsShown(m)).toEqual(['worried'])
  await clock.advance(6 * 60 * 1000)      // the worry has passed, the pat has not (15 minutes)
  await $.ui.press({ plugin: 'pet', key: 'pat' })
  await clock.advance(3000)
  await finishTurn($, clock, 'w2', 'error')
  await $.ui.press({ plugin: 'pet', key: 'pat' })      // a good thing while worried does not cheer her up
  await clock.advance(3000)
  expect(await moodsShown(m)).toEqual(['worried'])
})

test('mood: a busy day (30 turns) makes her excited, and a good thing outranks it', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  for (let i = 0; i < 29; i++) await finishTurn($, clock, 'b' + i)
  await clock.advance(16 * 60 * 1000)      // whatever good thing happened on the way is over
  await finishTurn($, clock, 'b29')
  expect(await moodsShown(m)).toEqual(['excited'])
  await $.ui.press({ plugin: 'pet', key: 'pat' })
  await clock.advance(3000)
  expect(await moodsShown(m)).toEqual(['happy'])
})

test('mood: only plain idle takes a mood; working keeps its own line', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(23, 30))
  const m = await mount($, 'desktop')
  await finishTurn($, clock, 'k0')      // (the first turn of a day shows the greeting first)
  await clock.advance(10000)      // the first turn of a new save unlocks an achievement: its message, then a happy mood (which outranks the sleepy one)
  expect(await moodsShown(m)).toEqual(['happy'])
  await $.turn.start({ text: 'hi', turnId: 'k1' } as any)
  expect(await moodsShown(m)).toEqual([])
  const own = /正在处理，请稍候|努力工作中|马上就好，主人|正在逐项办理|请放心，我会仔细完成|正在执行，请勿担心|手头的工作正在推进|请再给我一点时间|正在思考，请稍等|让我想一想|嗯……|容我斟酌片刻|请稍候，我在整理思路|这个问题需要仔细考虑|正在权衡，请稍等|请允许我想一想/
  expect(await count(m, own)).toBe(1)
})

const faces = async (m: any) => (await m.findAll({ type: 'Svg' })).map((n: any) => n.props.alt).filter((a: string) => a.startsWith('pet: '))

test('mood: the face follows the mood (sleepy, worried, happy, excited, calm)', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(23, 30))
  const m = await mount($, 'desktop')
  expect(await faces(m)).toEqual(['pet: sleepy'])
  await finishTurn($, clock, 'f1', 'error')
  expect(await faces(m)).toEqual(['pet: worry'])
})

test('mood: the face of a happy, an excited and a calm day', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  expect(await faces(m)).toEqual(['pet: idle'])
  await $.ui.press({ plugin: 'pet', key: 'pat' })
  await clock.advance(3000)
  expect(await faces(m)).toEqual(['pet: proud'])
  await clock.advance(16 * 60 * 1000)
  for (let i = 0; i < 29; i++) await finishTurn($, clock, 'x' + i)
  await clock.advance(16 * 60 * 1000)
  await finishTurn($, clock, 'x29')
  expect(await faces(m)).toEqual(['pet: start'])
})

test('mood demo: /pet mood <name> shows that mood for two minutes; a wrong name explains the usage', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  const run = async (args: string) => (await $.command.run({ command: 'pet', args, origin: { kind: 'composer' }, presentation: {} } as any)) as any
  for (const [name, face] of [['sleepy', 'pet: sleepy'], ['worried', 'pet: worry'], ['happy', 'pet: proud'], ['excited', 'pet: start'], ['calm', 'pet: idle']] as [string, string][]) {
    await run('mood ' + name)
    expect(await faces(m)).toEqual([face])
  }
  await run('mood sleepy')
  expect(await moodsShown(m)).toEqual(['sleepy'])
  await clock.advance(3 * 60 * 1000)
  await finishTurn($, clock, 'd1')      // (the demo is over)
  await clock.advance(10000)      // the achievement message of the save's first turn goes away
  expect(await moodsShown(m)).toEqual(['happy'])      // (that turn was the first of the save: its achievement made her happy, which is the real mood)
  const bad = await run('mood nonsense')
  expect(JSON.stringify(bad)).toContain('/pet mood calm')
})

test('mood: worry as a mood shakes a few times and then keeps still; the reaction to the error itself goes on shaking, with pauses', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  const petSource = async () => ((await m.findAll({ type: 'Svg' })).find((n: any) => n.props.alt.startsWith('pet: ')) as any).props.source as string
  await $.turn.start({ text: 'hi', turnId: 'q1' } as any)
  await clock.advance(1000)
  await $.turn.complete({ reason: 'error', answer: '', durationMs: 1000, isAborted: false, turnId: 'q1' } as any)
  await clock.advance(2000)      // the pose of the error itself
  expect(await petSource()).toMatch(/<animateTransform[^>]*begin="0s;pose\.end\+[\d.]+s"/)      // (it starts again after each pause)
  await clock.advance(8000)      // it is over; what is left is the mood
  expect(await faces(m)).toEqual(['pet: worry'])
  const src = await petSource()
  expect(src).toMatch(/<animateTransform[^>]*repeatCount="8"/)
  expect(src).not.toMatch(/<animateTransform[^>]*pose\.end/)      // (it does not start again; the blink of the eyes goes on, of course)
})

// ---------- mood achievements and the recovery (0.5.0) ----------
const GROUP_NAME: Record<string, string> = { chat: '对话与工具', misc: '其他', secret: '隐藏' }
// opens the achievement panel (once: the button is a switch) and unfolds one group (once: that button is a switch too)
const openGroup = async ($: any, m: any, g: string) => {
  if ((await countBtn(m, /对话与工具 \d+\/\d+/)) === 0) await press($, 'ach')
  if ((await countBtn(m, new RegExp('▾ ' + GROUP_NAME[g] + ' '))) === 0) await press($, 'ag-' + g)
}

test('recovery: a good turn while she is worried ends the worry, makes her happy and counts', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  await finishTurn($, clock, 'a0')      // (the first turn of a save: its achievement is over after this)
  await clock.advance(20 * 60 * 1000)
  await finishTurn($, clock, 'a1', 'error')
  expect(await moodsShown(m)).toEqual(['worried'])
  await finishTurn($, clock, 'a2')
  await clock.advance(10000)
  expect(await moodsShown(m)).toEqual(['happy'])
  await openGroup($, m, 'misc')
  expect(await inAch($, m, /· 雨过天晴.*1\/10/)).toBe(true)
})

test('recovery: ten of them unlock 雨过天晴', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  for (let i = 0; i < 10; i++) {
    await finishTurn($, clock, 'e' + i, 'error')
    await finishTurn($, clock, 's' + i)
  }
  await openGroup($, m, 'misc')
  expect(await inAch($, m, /✓ 雨过天晴/)).toBe(true)
})

test('recovery: turns without a worry do not count, and neither does a worry that is over', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  for (let i = 0; i < 5; i++) await finishTurn($, clock, 'n' + i)
  await finishTurn($, clock, 'late-e', 'error')
  await clock.advance(6 * 60 * 1000)      // the worry lasts five minutes
  await finishTurn($, clock, 'late-s')
  await openGroup($, m, 'misc')
  expect(await inAch($, m, /· 雨过天晴.*0\/10/)).toBe(true)
})

test('recovery: the /pet mood worried demo does not count as a worry', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  await $.command.run({ command: 'pet', args: 'mood worried', origin: { kind: 'composer' }, presentation: {} } as any)
  await finishTurn($, clock, 'demo-s')
  await openGroup($, m, 'misc')
  expect(await inAch($, m, /· 雨过天晴.*0\/10/)).toBe(true)
})

test('comfort: five pats while she is worried unlock the hidden 贴心安慰; pats while she is fine do not count', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  for (let i = 0; i < 5; i++) {
    await $.ui.press({ plugin: 'pet', key: 'pat' })
    await clock.advance(3000)
  }
  await openGroup($, m, 'secret')
  expect(await inAch($, m, /✓ 贴心安慰/)).toBe(false)
  for (let i = 0; i < 5; i++) {
    await finishTurn($, clock, 'c' + i, 'error')
    await $.ui.press({ plugin: 'pet', key: 'pat' })
    await clock.advance(3000)
  }
  await openGroup($, m, 'secret')
  expect(await inAch($, m, /✓ 贴心安慰/)).toBe(true)
})

test('busy days: a day with 30 turns counts once, however many more follow; ten such days unlock 精力旺盛', { timeoutMs: 60000 }, async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(10))
  const m = await mount($, 'desktop')
  const day = async (turns: number, tag: string) => {
    for (let i = 0; i < turns; i++) await finishTurn($, clock, tag + i)
    await clock.advance(24 * 60 * 60 * 1000)
  }
  await day(29, 'a')      // not a busy day
  await day(35, 'b')      // a busy day, counted once
  await openGroup($, m, 'chat')
  expect(await inAch($, m, /· 精力旺盛.*1\/10/)).toBe(true)
  for (let d = 0; d < 9; d++) await day(30, 'd' + d + '-')
  await openGroup($, m, 'chat')
  expect(await inAch($, m, /✓ 精力旺盛/)).toBe(true)
})

// ---------- 0.5.1: weekend, migration done twice, clamped counters, comfort once per worry, window thresholds ----------
const streakFrom = async ($: any, on: any, last: Date, now: Date, n: number = 4) => {
  const clock = await engine($, on, { streak: { last: dayKey(last), n, max: n }, achieved: ['str3'] })
  const m = await mount($, 'desktop')
  await clock.set(now.getTime())
  await $.turn.start({ text: 'hi', turnId: 'wkx' } as any)
  return m
}
const MON = new Date(2023, 10, 20, 12, 0, 0)      // 20 Nov 2023 is a Monday

test('streak: Saturday -> Monday goes on (only the Sunday was skipped)', async ($, on) => {
  const m = await streakFrom($, on, new Date(2023, 10, 18), MON)
  expect(await heartOf(m, /Lv\.1 · 7\/10/)).toBe(1)
})

test('streak: Friday -> Sunday goes on (only the Saturday was skipped)', async ($, on) => {
  const m = await streakFrom($, on, new Date(2023, 10, 17), new Date(2023, 10, 19, 12, 0, 0))
  expect(await heartOf(m, /Lv\.1 · 7\/10/)).toBe(1)
})

test('streak: Sunday -> Tuesday is a real gap (the Monday was skipped)', async ($, on) => {
  const m = await streakFrom($, on, new Date(2023, 10, 19), new Date(2023, 10, 21, 12, 0, 0))
  expect(await heartOf(m, /Lv\.1 · 3\/10/)).toBe(1)
})

test('streak: Monday -> Wednesday is a real gap', async ($, on) => {
  const m = await streakFrom($, on, MON, new Date(2023, 10, 22, 12, 0, 0))
  expect(await heartOf(m, /Lv\.1 · 3\/10/)).toBe(1)
})

test('migration: the second run changes nothing, however it is started (old Lv.12: 599 -> 741 and it stays there)', async ($, on) => {
  const clock = await engine($, on, { affection: 599, streak: { last: todayKey(), n: 1, max: 1 } })
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await clock.advance(1000)
  expect(await heartOf(m, /Lv\.12 · 741\/866/)).toBe(1)
  await $.session.start({ source: 'clear', cwd: '/test' } as any)
  await clock.advance(1000)
  expect(await heartOf(m, /Lv\.12 · 741\/866/)).toBe(1)
})

test('migration: a conversation that arrives when another one has lifted the points already (but not set the marker yet) lifts nothing more', async ($, on) => {
  const clock = await engine($, on, { affection: 741, legacyAffection: 599, streak: { last: todayKey(), n: 1, max: 1 } })
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await clock.advance(1000)
  expect(await heartOf(m, /Lv\.12 · 741\/866/)).toBe(1)      // (not 866: that would be the second lift)
})

test('migration: points earned between the two runs are not taken away', async ($, on) => {
  const clock = await engine($, on, { affection: 750, legacyAffection: 599, streak: { last: todayKey(), n: 1, max: 1 } })
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await clock.advance(1000)
  expect(await heartOf(m, /Lv\.12 · 750\/866/)).toBe(1)
})

test('stats from the store: infinite and negative numbers count as nothing', async ($, on) => {
  await engine($, on, { achieved: ['first'], model: 2, stats: { turns: Infinity, tools: -10, pats: 'abc', focus: 1e308 * 10 } })
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await $.turn.start({ text: 'hi', turnId: 'inf' } as any)
  expect(await countBtn(m, /成就 1\/55/)).toBe(1)
})

test('comfort: pats while she is worried count once per worry; five worries comforted unlock the hidden 贴心安慰', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  for (let i = 0; i < 4; i++) {
    await finishTurn($, clock, 'w' + i, 'error')
    for (let k = 0; k < 3; k++) {
      await $.ui.press({ plugin: 'pet', key: 'pat' })
      await clock.advance(3000)
    }
  }
  await openGroup($, m, 'secret')
  expect(await inAch($, m, /✓ 贴心安慰/)).toBe(false)      // twelve pats, but four worries
  await finishTurn($, clock, 'w4', 'error')
  await $.ui.press({ plugin: 'pet', key: 'pat' })
  await clock.advance(3000)
  await openGroup($, m, 'secret')
  expect(await inAch($, m, /✓ 贴心安慰/)).toBe(true)
})

// the window: the right-hand block goes when the band is narrower than the threshold (93 cells; the 'today' button and the button row get shorter before it goes)
const mountCols = ($: any, cols: number) => $.ui.mount({ plugin: 'pet', surface: 'desktop', component: 'AbovePrompt', props: { ...PROPS, bodyColumns: cols } })
const rightBlock = (m: any) => count(m, /5H 重置/)
for (const [name, edge] of [['normal', 93], ['with the compact button', 93], ['while a focus timer runs', 94]] as [string, number][]) {
  for (const [cols, want] of [[edge - 1, 0], [edge, 1]] as [number, number][]) {
    test(`window: ${name}: ${cols} cells ${want ? 'keep' : 'drop'} the right-hand block`, async ($, on) => {
      on('session.measure', (_: any, e: any) => ({ changed: e.changed } as any))
      await engine($, on)
      const m = await mountCols($, cols)
      if (name === 'with the compact button') await $.session.measure({ context: { window: 1000000, percent: 82 }, rateLimits: [], changed: ['context'] } as any)
      if (name === 'while a focus timer runs') await $.ui.press({ plugin: 'pet', key: 'focus' })
      expect(await rightBlock(m)).toBe(want)
    })
  }
}

test('mood: a happy mood lasts the full fifteen minutes and is over after sixteen', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  await finishTurn($, clock, 'h0')
  await clock.advance(20 * 60 * 1000)      // (the happiness of the first turn is over)
  await $.ui.press({ plugin: 'pet', key: 'pat' })
  await clock.advance(3000)
  await clock.advance(14 * 60 * 1000)
  await finishTurn($, clock, 'h1')
  expect(await moodsShown(m)).toEqual(['happy'])
  await clock.advance(2 * 60 * 1000)
  await finishTurn($, clock, 'h2')
  expect(await moodsShown(m)).toEqual([])
})

test('mood: the busy day of yesterday does not make her excited today', async ($, on) => {
  const clock = await engine($, on)
  await clock.set(at(10))
  const m = await mount($, 'desktop')
  for (let i = 0; i < 30; i++) await finishTurn($, clock, 'y' + i)
  await clock.advance(24 * 60 * 60 * 1000)
  await finishTurn($, clock, 'today')
  await clock.advance(20 * 60 * 1000)
  await finishTurn($, clock, 'today2')
  expect(await moodsShown(m)).toEqual([])
})

test('comfort: two pats that arrive at the same moment count once', async ($, on) => {
  const clock = await engine($, on, { achieved: [], model: 2, stats: { comforts: 3 } })
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  await finishTurn($, clock, 'cc0', 'error')
  await Promise.all([$.ui.press({ plugin: 'pet', key: 'pat' }), $.ui.press({ plugin: 'pet', key: 'pat' })])
  await clock.advance(3000)
  await openGroup($, m, 'secret')
  expect(await inAch($, m, /✓ 贴心安慰/)).toBe(false)      // 3 + one comfort is 4, not 5
  await finishTurn($, clock, 'cc1', 'error')
  await $.ui.press({ plugin: 'pet', key: 'pat' })
  await clock.advance(3000)
  await openGroup($, m, 'secret')
  expect(await inAch($, m, /✓ 贴心安慰/)).toBe(true)      // the next worry's comfort makes 5
})

test('comfort: a pat after the worry is over does not count as comfort', async ($, on) => {
  const clock = await engine($, on, { achieved: [], model: 2, stats: { comforts: 4 } })
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  await finishTurn($, clock, 'cc0', 'error')
  await clock.advance(6 * 60 * 1000)      // the worry lasts five minutes
  await $.ui.press({ plugin: 'pet', key: 'pat' })
  await clock.advance(3000)
  await openGroup($, m, 'secret')
  expect(await inAch($, m, /✓ 贴心安慰/)).toBe(false)      // 4 comforts stay 4: this pat comforted nobody
})

test('comfort: a pat when she was never worried does not count as comfort', async ($, on) => {
  const clock = await engine($, on, { achieved: [], model: 2, stats: { comforts: 4 } })
  await clock.set(at(15))
  const m = await mount($, 'desktop')
  await $.ui.press({ plugin: 'pet', key: 'pat' })
  await clock.advance(3000)
  await openGroup($, m, 'secret')
  expect(await inAch($, m, /✓ 贴心安慰/)).toBe(false)
})

// ---------- tool awareness (0.6.0) ----------
const callTool = ($: any, tool: string, args: Record<string, unknown> = {}) => $.tool.call({ tool, tool_use_id: 'k' + Math.random(), ...args } as any)
const READ_LINE = /查阅资料|翻阅相关文件|仔细阅读|逐份过目|看明白/
const SEARCH_LINE = /正在检索|查找相关内容|各处搜寻|核对位置|检索中/
const WEB_LINE = /联网查询|网络上的资料|查阅网页|正在筛选|网上核实/
const EDIT_LINE = /修改文件|编写内容|逐处修改|整理并写入|修改进行中/
const RUN_LINE = /执行命令|正在运行，请稍等|命令执行中|运行程序|正在验证/

test('tools: the pose and the line follow what the tool call is about', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'go', turnId: 'k1' } as any)
  await clock.advance(15000)      // the greeting of a new day is over
  await callTool($, 'Read', { file_path: '/x' })
  expect(await faces(m)).toEqual(['pet: read'])
  expect(await count(m, READ_LINE)).toBe(1)
  await clock.advance(5000)
  await callTool($, 'Grep', { pattern: 'x' })
  expect(await faces(m)).toEqual(['pet: search'])
  expect(await count(m, SEARCH_LINE)).toBe(1)
  await clock.advance(5000)
  await callTool($, 'WebSearch', { query: 'x' })
  expect(await faces(m)).toEqual(['pet: web'])
  expect(await count(m, WEB_LINE)).toBe(1)
  await clock.advance(5000)
  await callTool($, 'Edit', { file_path: '/x', old_string: 'a', new_string: 'b' })
  expect(await faces(m)).toEqual(['pet: work'])      // typing: no picture of its own
  expect(await count(m, EDIT_LINE)).toBe(1)
  await clock.advance(5000)
  await callTool($, 'Bash', { command: 'ls' })
  expect(await faces(m)).toEqual(['pet: work'])
  expect(await count(m, RUN_LINE)).toBe(1)
})

test('tools: a burst of calls does not make the face flicker; the next kind is taken up after a second and a half', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'go', turnId: 'k2' } as any)
  await clock.advance(15000)
  await callTool($, 'Read', { file_path: '/x' })
  expect(await faces(m)).toEqual(['pet: read'])      // a read is shown at once, even right after another kind
  await clock.advance(500)
  await callTool($, 'Grep', { pattern: 'x' })
  await clock.advance(500)
  await callTool($, 'WebFetch', { url: 'https://example.com' })
  expect(await faces(m)).toEqual(['pet: read'])
  await clock.advance(1000)
  expect(await faces(m)).toEqual(['pet: web'])      // the newest call of the burst, taken up when the hold ended
  await clock.advance(1600)
  await callTool($, 'Grep', { pattern: 'x' })
  expect(await faces(m)).toEqual(['pet: search'])
})

test('tools: the kind is forgotten when the turn ends, and a tool the pet does not know keeps the typing pose', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'go', turnId: 'k3' } as any)
  await clock.advance(15000)
  await callTool($, 'Read', { file_path: '/x' })
  expect(await faces(m)).toEqual(['pet: read'])
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 'k3' } as any)
  await clock.advance(9000)
  await $.turn.start({ text: 'again', turnId: 'k4' } as any)
  await callTool($, 'mcp__some__thing', {})
  expect(await faces(m)).toEqual(['pet: work'])
  expect(await count(m, READ_LINE)).toBe(0)
})

test('tools: the reading, searching and web poses blink like the others (a closed-eye patch inside the picture)', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'go', turnId: 'k7' } as any)
  await clock.advance(15000)
  const sourceOf = async () => ((await m.findAll({ type: 'Svg' })).find((n: any) => n.props.alt.startsWith('pet: ')) as any).props.source as string
  const patches = async () => ((await sourceOf()).match(/<image /g) ?? []).length
  await callTool($, 'Bash', { command: 'ls' })
  expect(await patches()).toBe(2)      // the typing pose: its picture and the blink patch (the reference, to see what "has a patch" looks like)
  for (const [tool, args, face] of [['Read', { file_path: '/x' }, 'read'], ['Grep', { pattern: 'x' }, 'search'], ['WebSearch', { query: 'x' }, 'web']] as const) {
    await clock.advance(5000)
    await callTool($, tool, args)
    expect(await faces(m)).toEqual(['pet: ' + face])
    expect(await patches()).toBe(2)
  }
})

test('long run: after twenty minutes the working line also says how long it has been going, in hours when it is long', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)      // (the one-minute redraw that moves the time on screen starts with the session)
  await $.turn.start({ text: 'big', turnId: 'k5' } as any)
  await clock.advance(15000)
  await callTool($, 'Bash', { command: 'ls' })
  // The line changes every three minutes, counted from the start of the turn; from the twentieth minute every other one is the long line.
  for (let i = 0; i < 8; i++) await clock.advance(3 * 60 * 1000)      // 24 minutes in (slot 8, even): how long it has been going
  expect(await count(m, /24 分钟/)).toBe(1)
  await clock.advance(3 * 60 * 1000)      // 27 minutes in (slot 9): what she is doing
  expect(await count(m, RUN_LINE)).toBe(1)
  expect(await count(m, /分钟|小时/)).toBe(0)
  await clock.advance(3 * 60 * 1000)      // 30 minutes in (slot 10): how long again
  expect(await count(m, /30 分钟/)).toBe(1)
  for (let i = 0; i < 10; i++) await clock.advance(15 * 60 * 1000)      // 180 minutes in (slot 60, even): said in hours
  expect(await count(m, /3 小时/)).toBe(1)
  expect(await count(m, /\d+ 分钟/)).toBe(0)
})

test('long run: a finished long turn says its time in hours', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await clock.set(at(15))
  await $.turn.start({ text: 'big', turnId: 'k6' } as any)
  await clock.advance(1000)
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: (3 * 60 + 12) * 60000, isAborted: false, turnId: 'k6' } as any)
  expect(await count(m, /3 小时 12 分/)).toBe(1)
})

test('demo: /pet read shows the reading pose and one of its lines', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  await $.command.run({ command: 'pet', args: 'read', origin: { kind: 'composer' }, presentation: {} } as any)
  expect(await faces(m)).toEqual(['pet: read'])
  expect(await count(m, READ_LINE)).toBe(1)
})

// ---------- subagents and workflows (0.6.0) ----------
let agentSeq = 0
let agentDeny = false
const withAgents = (on: any) => on('agent.spawn', () => (agentDeny ? ({ deny: 'no' } as any) : ({ model: 'm', agentId: 'ag' + ++agentSeq } as any)))
const spawn = ($: any) => $.agent.spawn({ prompt: 'p', description: 'd' } as any)
const endAgent = ($: any, id: string) => $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 'x' + id, agentId: id } as any)
const imagesIn = async (m: any) => ((((await m.findAll({ type: 'Svg' })).find((n: any) => n.props.alt.startsWith('pet: ')) as any).props.source as string).match(/<image /g) ?? []).length
const sourceNow = async (m: any) => ((await m.findAll({ type: 'Svg' })).find((n: any) => n.props.alt.startsWith('pet: ')) as any).props.source as string
const SWARM_LINE = /位助手|个小助手|路并行|路任务并行|小帮手|助手们|小家伙|全员出动|他们都/

test('swarm: a helper appears beside her for each running agent, and goes when that agent\'s turn ends', async ($, on) => {
  agentSeq = 0
  const clock = await engine($, on)
  withAgents(on)
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'go', turnId: 's1' } as any)
  await clock.advance(15000)
  const base = await imagesIn(m)      // her own picture, and the blink patch
  await spawn($)
  await spawn($)
  await spawn($)
  expect(await imagesIn(m)).toBe(base + 3)
  await endAgent($, 'ag1')
  expect(await imagesIn(m)).toBe(base + 2)
  await endAgent($, 'ag2')
  await endAgent($, 'ag3')
  expect(await imagesIn(m)).toBe(base)
  await endAgent($, 'ag3')      // an end that comes twice, or one she never heard the start of, changes nothing
  await endAgent($, 'nobody')
  expect(await imagesIn(m)).toBe(base)
})

test('swarm: up to four helpers are drawn, more are a number in the corner', async ($, on) => {
  agentSeq = 0
  const clock = await engine($, on)
  withAgents(on)
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'go', turnId: 's2' } as any)
  await clock.advance(15000)
  const base = await imagesIn(m)
  for (let i = 0; i < 6; i++) await spawn($)
  expect(await imagesIn(m)).toBe(base + 4)
  expect(await sourceNow(m)).toMatch(/>6<\/text>/)
})

test('swarm: two or more agents give the working line a swarm line; a subagent\'s own tool calls do not change her pose', async ($, on) => {
  agentSeq = 0
  const clock = await engine($, on)
  withAgents(on)
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'go', turnId: 's3' } as any)
  await clock.advance(15000)
  await spawn($)
  await spawn($)
  await callTool($, 'Bash', { command: 'ls' })
  expect(await count(m, SWARM_LINE)).toBe(1)
  expect(await faces(m)).toEqual(['pet: work'])
  await clock.advance(5000)
  await callTool($, 'Read', { file_path: '/x', agentId: 'ag1' })      // a helper reads a file: she does not turn into the reader
  expect(await faces(m)).toEqual(['pet: work'])
  await clock.advance(5000)
  await callTool($, 'Read', { file_path: '/x' })      // her own call does
  expect(await faces(m)).toEqual(['pet: read'])
})

test('swarm: an agent that was killed (never ends) is struck off when the engine\'s list no longer has it', async ($, on) => {
  agentSeq = 0
  const clock = await engine($, on)
  withAgents(on)
  on('agent.list', () => ({ value: [] }) as any)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await $.turn.start({ text: 'go', turnId: 's4' } as any)
  await clock.advance(15000)
  const base = await imagesIn(m)
  await spawn($)
  expect(await imagesIn(m)).toBe(base + 1)
  await clock.advance(40000)      // inside the one-minute grace
  expect(await imagesIn(m)).toBe(base + 1)
  await clock.advance(60000)
  expect(await imagesIn(m)).toBe(base)
})

test('swarm: agents sent and agents at once are counted; 派遣官, 小队长 and 指挥官 unlock', async ($, on) => {
  agentSeq = 0
  await engine($, on, { achieved: [], model: 2, stats: { agentsMade: 9 } })
  withAgents(on)
  const m = await mount($, 'desktop')
  await spawn($)      // the tenth
  await openGroup($, m, 'misc')
  expect(await inAch($, m, /✓ 派遣官/)).toBe(true)
  expect(await inAch($, m, /✓ 小队长/)).toBe(false)
  for (let i = 0; i < 4; i++) await spawn($)      // five at once now
  await openGroup($, m, 'misc')
  expect(await inAch($, m, /✓ 小队长/)).toBe(true)
  expect(await inAch($, m, /✓ 指挥官/)).toBe(false)
  for (let i = 0; i < 10; i++) await spawn($)      // fifteen at once
  await openGroup($, m, 'misc')
  expect(await inAch($, m, /✓ 指挥官/)).toBe(true)
})

test('demo: /pet swarm 3 shows three helpers and a swarm line for thirty seconds', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  const base = await imagesIn(m)
  await $.command.run({ command: 'pet', args: 'swarm 3', origin: { kind: 'composer' }, presentation: {} } as any)
  expect(await imagesIn(m)).toBe(base + 3)
  expect(await count(m, SWARM_LINE)).toBe(1)
  await clock.advance(31000)
  expect(await imagesIn(m)).toBe(base)
})

// ---------- waiting for the helpers (0.6.0) ----------
const WATCH_LINE = /等候汇报|尚在处理|等候结果|等待助手们|仍在办理|汇报|守着|没回来|做得怎么样|等消息|等他们|一有消息|一起等/

test('watch: her own call to an agent tool is open and the helpers work on: she waits, she does not type', async ($, on) => {
  agentSeq = 0
  let release: () => void = () => {}
  const gate = new Promise<void>(r => { release = r })
  const clock = await engine($, on)
  toolGate = gate
  withAgents(on)
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'go', turnId: 'w1' } as any)
  await clock.advance(15000)
  const open = callTool($, 'Agent', { prompt: 'p', description: 'd', subagent_type: 'general-purpose' })      // stays open until the agents are done
  try {
    await clock.advance(100)
    await spawn($)
    await spawn($)
    await callTool($, 'Read', { file_path: '/x', agentId: 'ag1' })      // a helper works: that must not turn her into a typist
    expect(await faces(m)).toEqual(['pet: watch'])
    expect(await count(m, WATCH_LINE)).toBe(1)
  } finally {
    release()
    await open
    toolGate = null
  }
  await clock.advance(5000)
  await callTool($, 'Bash', { command: 'ls' })      // the call is over; her own work again
  expect(await faces(m)).toEqual(['pet: work'])
})

test('watch: the turn is over and agents go on in the background: she waits for them and does not fall asleep', async ($, on) => {
  agentSeq = 0
  const clock = await engine($, on)
  withAgents(on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await finishTurn($, clock, 'w2')
  await spawn($)
  await spawn($)
  await clock.advance(20000)
  expect(await faces(m)).toEqual(['pet: watch'])
  for (let i = 0; i < 4; i++) await clock.advance(2 * 60 * 1000)      // eight quiet minutes: she would be asleep by now
  expect(await faces(m)).toEqual(['pet: watch'])
  await endAgent($, 'ag1')
  await endAgent($, 'ag2')
  await clock.advance(1000)
  expect((await faces(m))[0]).not.toBe('pet: watch')
})

test('demo: /pet watch shows the waiting pose and one of its lines', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  await $.command.run({ command: 'pet', args: 'watch', origin: { kind: 'composer' }, presentation: {} } as any)
  expect(await faces(m)).toEqual(['pet: watch'])
  expect(await count(m, WATCH_LINE)).toBe(1)
  expect(await imagesIn(m)).toBe(2)      // her picture and the closed-eye patch: this pose blinks too
})

// ---------- round 6 (0.6.1) ----------
test('watch: background agents that use tools after her turn ended: she waits, and settles when they are done', async ($, on) => {
  agentSeq = 0
  const clock = await engine($, on)
  withAgents(on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await finishTurn($, clock, 'bg1')
  await spawn($)
  await clock.advance(20000)
  await $.turn.start({ text: 'p', turnId: 'a1', agentId: 'ag1' } as any)
  await callTool($, 'Read', { file_path: '/x', agentId: 'ag1' })
  expect(await faces(m)).toEqual(['pet: watch'])
  await endAgent($, 'ag1')
  for (let i = 0; i < 12; i++) await clock.advance(30000)
  expect(await faces(m)).toEqual(['pet: sleep'])
})

test('watch: a workflow that returns at once, then its agents work: she waits (the call is over, the turn is over)', async ($, on) => {
  agentSeq = 0
  const clock = await engine($, on)
  withAgents(on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await $.turn.start({ text: 'run it', turnId: 'wf1' } as any)
  await clock.advance(15000)
  await callTool($, 'Workflow', { script: 'x' })      // comes back at once: the workflow runs in the background
  expect(await faces(m)).toEqual(['pet: work'])
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 'wf1' } as any)
  await spawn($)
  await spawn($)
  await clock.advance(12000)
  await callTool($, 'Grep', { pattern: 'x', agentId: 'ag1' })
  expect(await faces(m)).toEqual(['pet: watch'])
})

test('subagents: their runs do not count as carrying on after a reminder (no 不听劝) and do not end a break', async ($, on) => {
  agentSeq = 0
  const clock = await engine($, on)
  withAgents(on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await $.turn.start({ text: 'hi', turnId: 'w0' } as any)
  for (let i = 0; i < 7; i++) {
    await clock.advance(10 * 60 * 1000)
    if (i === 3) await $.ui.press({ plugin: 'pet', key: 'pat' })
  }
  await clock.advance(30000)
  expect(await countBtn(m, /知道啦/)).toBe(1)      // the reminder is on
  for (let i = 0; i < 6; i++) await $.turn.start({ text: 'sub', turnId: 'sa' + i, agentId: 'ag' + i } as any)
  await press($, 'ach')
  await press($, 'ag-secret')
  expect(await inAch($, m, /✓ 不听劝/)).toBe(false)
  expect(await countBtn(m, /知道啦/)).toBe(1)      // and it stays on
})

test('tools: a long command right after a read: she is on the command, not still on the read', async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'go', turnId: 'k8' } as any)
  await clock.advance(15000)
  await callTool($, 'Read', { file_path: '/x' })
  expect(await faces(m)).toEqual(['pet: read'])
  await clock.advance(500)
  await callTool($, 'Bash', { command: 'sleep 60' })
  await clock.advance(1500)
  expect(await faces(m)).toEqual(['pet: work'])
})

test('watch: the reading pose does not cover the waiting pose', async ($, on) => {
  agentSeq = 0
  const gate = new Promise<void>(r => { releaseGate = r })
  const clock = await engine($, on)
  withAgents(on)
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'go', turnId: 'k9' } as any)
  await clock.advance(15000)
  await callTool($, 'Read', { file_path: '/x' })
  toolGate = gate
  const open = callTool($, 'Agent', { prompt: 'p', description: 'd', subagent_type: 'general-purpose' })
  try {
    await clock.advance(100)
    expect(await faces(m)).toEqual(['pet: watch'])      // (the read is still the kind on screen: the hold has not ended)
  } finally {
    releaseGate()
    await open
    toolGate = null
  }
})

test('long run: the long line and the working line alternate every three minutes even when the tool kind changes every two', { timeoutMs: 60000 }, async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await $.turn.start({ text: 'big', turnId: 'k10' } as any)
  const longNow = async () => (await count(m, /\d+ 分钟|小时/)) > 0
  let minute = 0
  const toMinute = async (to: number, tool: string, args: Record<string, unknown>) => {
    while (minute < to) { await clock.advance(60000); minute += 1 }
    await callTool($, tool, args)
  }
  await toMinute(2, 'Read', { file_path: '/x' })
  for (let m2 = 4; m2 <= 20; m2 += 2) await toMinute(m2, m2 % 4 === 0 ? 'Bash' : 'Read', m2 % 4 === 0 ? { command: 'ls' } : { file_path: '/x' })
  await clock.advance(60000)      // minute 21: the third-minute slot 7 (odd): what she is doing
  expect(await longNow()).toBe(false)
  await toMinute(24, 'Bash', { command: 'ls' })      // minute 24: slot 8 (even): how long
  expect(await longNow()).toBe(true)
  await toMinute(27, 'Read', { file_path: '/x' })      // minute 27: slot 9: what she is doing again
  expect(await longNow()).toBe(false)
})

test('swarm: several agents ending and starting at the same moment leave the right number of helpers', async ($, on) => {
  agentSeq = 0
  const clock = await engine($, on)
  withAgents(on)
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'go', turnId: 's9' } as any)
  await clock.advance(15000)
  const base = await imagesIn(m)
  for (let i = 0; i < 5; i++) await spawn($)
  for (const id of ['ag1', 'ag2', 'ag3']) await endAgent($, id)
  expect(await imagesIn(m)).toBe(base + 2)      // ag4 and ag5 are left
  await Promise.all([endAgent($, 'ag4'), spawn($), endAgent($, 'ag5')])
  expect(await imagesIn(m)).toBe(base + 1)      // only ag6
})

test('swarm: a refused spawn draws no helper and counts nothing', async ($, on) => {
  agentSeq = 0
  const clock = await engine($, on, { achieved: [], model: 2, stats: { agentsMade: 9 } })
  withAgents(on)
  const m = await mount($, 'desktop')
  await $.turn.start({ text: 'go', turnId: 's10' } as any)
  await clock.advance(15000)
  const base = await imagesIn(m)
  agentDeny = true
  try {
    await spawn($)
  } finally {
    agentDeny = false
  }
  expect(await imagesIn(m)).toBe(base)
  await openGroup($, m, 'misc')
  expect(await inAch($, m, /✓ 派遣官/)).toBe(false)      // nine and a refused one: not ten
})

const restLineRe = /连续工作一小时|休息一下对身体好|已工作一小时/
const quietHour = async ($: any, on: any, touchAtMinute: number | null, continueAtMinute: number | null) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await $.turn.start({ text: 'task', turnId: 'q0' } as any)
  for (let minute = 1; minute <= 61; minute++) {
    await clock.advance(60000)
    if (minute === touchAtMinute) await $.ui.press({ plugin: 'pet', key: 'pat' })
    if (minute === continueAtMinute) await $.turn.start({ text: '', turnId: 'q-cont' } as any)
  }
  await clock.advance(30000)
  return count(m, restLineRe)
}

test('rest: the 45 minute line, from below (a click at minute 16: 44 minutes at the hour mark, the reminder comes)', { timeoutMs: 60000 }, async ($, on) => {
  expect(await quietHour($, on, 16, null)).toBe(1)
})

test('rest: the 45 minute line, from above (a click at minute 14: 46 minutes at the hour mark, no reminder)', { timeoutMs: 60000 }, async ($, on) => {
  expect(await quietHour($, on, 14, null)).toBe(0)
})

test('rest: a turn that continues by itself (no prompt text) is not you coming back', { timeoutMs: 60000 }, async ($, on) => {
  expect(await quietHour($, on, null, 40)).toBe(0)
})

test('rest: turns that background tasks started are not "carrying on" after a reminder (no 不听劝)', { timeoutMs: 60000 }, async ($, on) => {
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await $.turn.start({ text: 'task', turnId: 'n0' } as any)
  for (let i = 0; i < 7; i++) {
    await clock.advance(10 * 60 * 1000)
    if (i === 3) await $.ui.press({ plugin: 'pet', key: 'pat' })      // the person is there
  }
  await clock.advance(30000)
  expect(await countBtn(m, /知道啦/)).toBe(1)      // the reminder is on
  for (let i = 0; i < 6; i++) {
    await $.prompt.submit({ text: 'a background task finished', origin: { kind: 'task-notification' }, wait: false } as any)
    await $.turn.start({ text: 'a background task finished', turnId: 'n' + (i + 1) } as any)
  }
  await press($, 'ach')
  await press($, 'ag-secret')
  expect(await inAch($, m, /✓ 不听劝/)).toBe(false)      // six turns the person did not start: not carrying on
})

// 0.6.2: a five-digit tool count pushed the right-hand block out, and some plans have no 5-hour window
const DAY0 = 1_700_000_000_000
const dayKeyOfStart = (() => { const d = new Date(DAY0); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` })()
const busyToday = (focus: number) => ({ model: 2, affection: 2999, today: { d: dayKeyOfStart, turns: 37, tools: 10958, pats: 5, focus, rests: 0, pts: 20 } })
const startSession = async ($: any, clock: any) => {
  await $.session.start({ source: 'startup', cwd: '/test' } as any)
  await clock.advance(1000)      // the saved data comes back in the background, 30 ms after the start
}
const bars = async (m: any) => String((await m.findAll({ type: 'Svg' })).map((x: any) => JSON.stringify(x.props ?? x)).find((x: string) => x.includes('CTX')))

test('window: 10958 tools today still fit at 93 cells; the label is short and leaves out zero timers', async ($, on) => {
  const clock = await engine($, on, busyToday(0))
  await startSession($, clock)
  const m = await mountCols($, 93)
  expect(await countBtn(m, /^今日 37 轮·1万 工具 ▸$/)).toBe(1)
  expect(await rightBlock(m)).toBe(1)
})

test('window: a finished timer is in the label again while there is room for it; then the label gets shorter, not the block', async ($, on) => {
  const clock = await engine($, on, busyToday(2))
  await startSession($, clock)
  const m = await mountCols($, 96)
  expect(await countBtn(m, /^今日 37 轮·1万 工具·2 番茄 ▸$/)).toBe(1)
  expect(await rightBlock(m)).toBe(1)
  const less = await mountCols($, 95)      // one cell less: the label gets shorter, the block stays
  expect(await countBtn(less, /^今日 37 轮 ▸$/)).toBe(1)
  expect(await rightBlock(less)).toBe(1)
  const none = await mountCols($, 92)      // too narrow for any of it: the long label is back, in the button row
  expect(await countBtn(none, /^今日 37 轮·1万 工具·2 番茄 ▸$/)).toBe(1)
  expect(await rightBlock(none)).toBe(0)
})

const WEEK = { kind: 'seven_day', percentUsed: 26, resetsAt: '2030-01-01T00:00:00Z' }
const FIVE = { kind: 'five_hour', percentUsed: 12, resetsAt: '2030-01-01T00:00:00Z' }
test('limits: a plan with only a weekly window shows no 5H bar or countdown; both return when the window is reported', async ($, on) => {
  on('session.measure', (_: any, e: any) => ({ changed: e.changed } as any))
  await engine($, on)
  const m = await mount($, 'desktop')
  expect(await bars(m)).toContain('5H')      // nothing reported yet: unknown, not absent
  const measure = (rateLimits: any[]) => $.session.measure({ context: { window: 1000000 }, rateLimits, changed: ['rateLimits'] } as any)
  await measure([WEEK])
  expect(await bars(m)).not.toContain('5H')
  expect(await bars(m)).toContain('26%')
  expect(await count(m, /5H 重置/)).toBe(0)
  expect(await count(m, /7D 重置/)).toBe(1)
  await measure([FIVE, WEEK])
  expect(await bars(m)).toContain('5H')
  expect(await count(m, /5H 重置/)).toBe(1)
  await measure([])
  expect(await bars(m)).toContain('5H')
})

test('limits: a new conversation knows from the store that there is no 5-hour window', async ($, on) => {
  const clock = await engine($, on, { limits: { seven: { p: 26, r: '2030-01-01T00:00:00Z' } } })
  await startSession($, clock)
  expect(await bars(await mount($, 'desktop'))).not.toContain('5H')
  const term = await mount($, 'terminal')
  expect(await count(term, /5H/)).toBe(0)
  expect(await count(term, /CTX -- · 7D 26%/)).toBe(1)
})

test('demo: /pet version also tells the width of the band and what the right-hand block needs', async ($, on) => {
  await engine($, on)
  await mountCols($, 88)
  const r: any = await $.command.run({ command: 'pet', args: 'version', origin: { kind: 'composer' }, presentation: {} } as any)
  expect(JSON.stringify(r)).toContain('宽 88 格（右栏需要 93 格）、高 20 行')
})

// CTX is measured against the window the person set, not the model's
const contextEngine = (on: any, live: { tokens?: number; window: number; own?: number; asks: number; broken?: boolean }) => {
  on('session.measure', (_: any, e: any) => ({ changed: e.changed } as any))
  on('session.usage', (_: any, e: any) => {
    if (live.broken) throw new Error('no usage')
    if (e.breakdown) live.asks++
    const breakdown = e.breakdown ? { rawMaxTokens: live.own ?? live.window, autocompactSource: live.own ? 'settings' : 'auto' } : undefined
    return { value: { startedAt: 0, rateLimits: [], context: { tokens: live.tokens, window: live.window, breakdown } } } as any
  })
}
const fill = ($: any, tokens: number, window = 1000000) =>
  $.session.measure({ context: { tokens, window, percent: Math.round((tokens / window) * 100) }, rateLimits: [], changed: ['context'] } as any)

test('context: the bar follows the window that is set: 700k, then 500k, then back to the model limit', async ($, on) => {
  const live = { window: 1000000, own: 700000 as number | undefined, asks: 0 }
  contextEngine(on, live)
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await fill($, 210000)
  expect(await bars(m)).toContain('>30%<')
  live.own = 500000
  await clock.advance(11000)
  await fill($, 210000)
  expect(await bars(m)).toContain('>42%<')
  live.own = undefined
  await clock.advance(11000)
  await fill($, 210000)
  expect(await bars(m)).toContain('>21%<')
})

test('context: the compact button and the warning go by the window that is set (600k of 700k)', async ($, on) => {
  contextEngine(on, { window: 1000000, own: 700000, asks: 0 })
  await engine($, on)
  const m = await mount($, 'desktop')
  await fill($, 550000)
  expect(await countBtn(m, '压缩上下文')).toBe(0)
  await fill($, 600000)
  expect(await countBtn(m, '压缩上下文')).toBe(1)
  expect(await countBtn(m, '知道啦')).toBe(1)
})

test('context: many responses in a row ask for the window once; another model asks again', async ($, on) => {
  const live = { window: 1000000, own: 700000, asks: 0 }
  contextEngine(on, live)
  await engine($, on)
  for (let i = 1; i <= 20; i++) await fill($, i * 10000)
  expect(live.asks).toBe(1)
  live.own = 200000
  await fill($, 100000, 200000)
  expect(live.asks).toBe(2)
})

test('context: without an answer about the window the model limit is used, as before', async ($, on) => {
  contextEngine(on, { window: 1000000, asks: 0, broken: true })
  await engine($, on)
  const m = await mount($, 'desktop')
  await fill($, 210000)
  expect(await bars(m)).toContain('>21%<')
})

test('demo: /pet version tells the context window and takes a changed setting over at once', async ($, on) => {
  const live = { tokens: 210000, window: 1000000, own: 700000, asks: 0 }
  contextEngine(on, live)
  await engine($, on)
  const m = await mount($, 'desktop')
  await fill($, 210000)
  live.own = 500000
  const r: any = await $.command.run({ command: 'pet', args: 'version', origin: { kind: 'composer' }, presentation: {} } as any)
  expect(JSON.stringify(r)).toContain('上下文窗口 50 万（你设置的）')
  expect(await bars(m)).toContain('>42%<')
})

// ---------- 0.7.0: bond, the week, festivals, bars ----------
const dayAt = (y: number, mo: number, d: number, h = 12) => new Date(y, mo - 1, d, h).getTime()
const petSrc = async (m: any) => ((await m.findAll({ type: 'Svg' })).find((n: any) => n.props.alt.startsWith('pet: ')) as any).props.source as string
const runPet = async ($: any, args: string) => JSON.stringify(await $.command.run({ command: 'pet', args, origin: { kind: 'composer' }, presentation: {} } as any))

test('bond: points after Lv.20 count on; the step shows beside the level and a new one is celebrated', async ($, on) => {
  const toasts: string[] = []
  toastSink = toasts
  const clock = await engine($, on, { model: 2, affection: 2224, achieved: ['first', 'lv5', 'lv7', 'lv10', 'lv14', 'lv20', 'bond1'], streak: { last: dayKeyOfStart, n: 1, max: 1 } })
  await startSession($, clock)
  const m = await mount($, 'desktop')
  expect(await hasText(m, /♥ Lv\.20 MAX/)).toBe(true)
  await press($, 'pat')      // +1: 2225 = 1975 + 250
  await counted(clock)
  expect(await hasText(m, /♥ Lv\.20 ✦1/)).toBe(true)
  expect(toasts.filter(t => /羁绊 1 级/.test(t)).length).toBe(1)
  await press($, 'sum')
  await press($, 'st-all')
  expect(await hasText(m, /羁绊 1 级，再 250 点升级/)).toBe(true)
  toastSink = null
})

test('bond: below Lv.20 there is none, and the summary says what the next level needs', async ($, on) => {
  const clock = await engine($, on, { model: 2, affection: 1000, streak: { last: dayKeyOfStart, n: 1, max: 1 } })
  await startSession($, clock)
  const m = await mount($, 'desktop')
  await press($, 'sum')
  await press($, 'st-all')
  expect(await hasText(m, /羁绊/)).toBe(false)
  expect(await hasText(m, /好感度 Lv\.14，再 142 点升级/)).toBe(true)
})

test('week: a finished day is put away once, and the panel draws it beside today', async ($, on) => {
  const clock = await engine($, on, { model: 2, achieved: ['first'], days: [{ d: '2023-11-12', turns: 7, tools: 70, focus: 0 }], today: { d: '2023-11-14', turns: 33, tools: 400, pats: 0, focus: 1, rests: 0, pts: 1 } })
  await clock.set(dayAt(2023, 11, 15))
  await startSession($, clock)
  const m = await mount($, 'desktop')
  for (const id of ['w1', 'w2']) await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: id } as any)
  await press($, 'sum')
  await press($, 'st-week')
  expect(await hasText(m, /共 42 轮 · 470 次工具 · 用了 3 天/)).toBe(true)
  const svg = ((await m.findAll({ type: 'Svg' })).find((n: any) => n.props.alt === 'last seven days') as any).props.source as string
  for (const n of ['>7<', '>33<', '>2<', '>周二<', '>今天<']) expect(svg).toContain(n)
  const term = await mount($, 'terminal')
  expect(await hasText(term, /周日 7 · 周一 0 · 周二 33 · 今天 2/)).toBe(true)
})

test('week: a damaged history in the store does not break the panel', async ($, on) => {
  const clock = await engine($, on, { model: 2, days: [null, 5, { d: 'x' }, { d: '2023-11-13', turns: 'abc', tools: -4 }, { turns: 3 }] })
  await startSession($, clock)
  const m = await mount($, 'desktop')
  await press($, 'sum')
  await press($, 'st-week')
  expect(await hasText(m, /共 0 轮/)).toBe(true)
})

for (const [name, ms, line] of [
  ['Christmas Eve', dayAt(2026, 12, 24), /圣诞/], ['New Year', dayAt(2027, 1, 1), /新年快乐|元旦|新的一年/], ['the eve of the Spring Festival', dayAt(2027, 2, 5), /除夕|守岁|过年|又一年/],
  ['the third day of the Spring Festival', dayAt(2027, 2, 8), /新春|拜年|过年/], ['Mid-Autumn', dayAt(2028, 10, 3), /中秋|月/],
] as [string, number, RegExp][]) {
  test(`festival: ${name}: the first greeting of the day is about it, and something drifts past her`, async ($, on) => {
    const toasts: string[] = []
    toastSink = toasts
    const clock = await engine($, on, { model: 2 })
    await clock.set(ms)
    await startSession($, clock)
    const m = await mount($, 'desktop')
    expect(line.test(toasts[0] ?? '')).toBe(true)
    expect(await petSrc(m)).toContain('fx.end+')
    toastSink = null
  })
}

test('festival: snow around the turn of the year, nothing on a plain day; /pet fest shows one for a minute', async ($, on) => {
  const clock = await engine($, on, { model: 2 })
  const m = await mount($, 'desktop')
  expect(await petSrc(m)).not.toContain('#d6ebff')
  expect(await runPet($, 'fest nothing')).toContain('用法')
  await runPet($, 'fest hearts')
  expect(await petSrc(m)).toContain('#f4587a')
  await clock.advance(61000)
  expect(await petSrc(m)).not.toContain('#f4587a')
  await clock.set(dayAt(2026, 12, 20))
  expect(await petSrc(await mount($, 'desktop'))).toContain('#d6ebff')
  await clock.set(dayAt(2027, 1, 4))
  expect(await petSrc(await mount($, 'desktop'))).not.toContain('#d6ebff')
})

test('bars: CTX also says the tokens in use of the window; the countdown joins the 7D bar only when the right-hand block is gone', async ($, on) => {
  contextEngine(on, { window: 1000000, own: 700000, asks: 0 })
  await engine($, on)
  await fill($, 214040)
  await $.session.measure({ context: { window: 1000000 }, rateLimits: [{ ...WEEK, resetsAt: new Date(DAY0 + 66 * 3600 * 1000).toISOString() }], changed: ['rateLimits'] } as any)
  const wide = await bars(await mountCols($, 120))
  expect(wide).toContain('>31%<')
  expect(wide).toContain('>21/70万<')
  expect(wide).not.toContain('余2d18h')
  expect(await bars(await mountCols($, 60))).toContain('>余2d18h<')
  await $.session.measure({ context: { window: 1000000 }, rateLimits: [], changed: ['context'] } as any)      // just compacted: no count yet
  expect(await bars(await mountCols($, 120))).not.toContain('70万')
})

// the band is not tall and the desktop does not scroll it with the wheel: no page of a panel may grow past what fits
test('panels: no page of the summary has more than five lines of text; the chart is on a page of its own', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  const before = (await m.findAll({ type: 'Text' })).length
  await press($, 'sum')
  for (const id of ['today', 'week', 'all']) {
    await press($, 'st-' + id)
    expect((await m.findAll({ type: 'Text' })).length - before).toBeLessThan(6)
    expect((await m.findAll({ type: 'Svg' })).filter((n: any) => n.props.alt === 'last seven days').length).toBe(id === 'week' ? 1 : 0)
  }
})

test('panels: an achievement group shows five at a time, the next page goes round, and every entry is on one of them', async ($, on) => {
  await engine($, on, { model: 2, achieved: ['first', 't100'], stats: { turns: 450, tools: 10 } })
  const m = await mount($, 'desktop')
  await press($, 'poke')
  const before = (await m.findAll({ type: 'Text' })).length
  await press($, 'ach')
  await press($, 'ag-chat')
  const names = ['初次见面', '小有成就', '得力助手', '千锤百炼', '身经百战', '形影不离', '万里同行', '忙碌的一天', '精力旺盛', '工具达人', '工具大师', '工具宗师', '千手观音']
  const seen: string[] = []
  expect(await hasText(m, /· 得力助手.*450\/500/)).toBe(true)      // the nearest to its goal comes first
  for (let i = 1; i <= 3; i++) {
    expect(await countBtn(m, new RegExp(`第 ${i}/3 页`))).toBe(1)
    expect((await m.findAll({ type: 'Text' })).length - before).toBeLessThan(6)
    for (const n of names) if (await hasText(m, new RegExp('[✓·] ' + n + '　'))) seen.push(n)
    await press($, 'ach-next')
  }
  expect([...seen].sort()).toEqual([...names].sort())
  expect(await countBtn(m, /第 1\/3 页/)).toBe(1)
  await press($, 'ach-next')
  await press($, 'ag-play')      // another group starts at its first page
  expect(await countBtn(m, /第 2\//)).toBe(0)
})

test('context: a conversation that is loaded again shows the right fill at once, before the next answer', async ($, on) => {
  contextEngine(on, { tokens: 370000, window: 1000000, own: 700000, asks: 0 })
  const clock = await engine($, on, { model: 2 })
  const m = await mount($, 'desktop')
  await startSession($, clock)
  expect(await bars(m)).toContain('>53%<')
  expect(await bars(m)).toContain('>37/70万<')
})

// ---------- 0.7.1: figures that went stale ----------
type Live = { read: number; fresh: number; wrote?: number; api?: boolean; limits?: any[]; usd?: number; tokens?: number }
const usageEngine = (on: any, live: Live) => {
  on('session.measure', (_: any, e: any) => ({ changed: e.changed } as any))
  on('session.usage', (_: any, e: any) => {
    const apiUsage = live.api === false ? null : { input_tokens: live.fresh, output_tokens: 1, cache_read_input_tokens: live.read, cache_creation_input_tokens: live.wrote ?? 0 }
    const breakdown = e.breakdown ? { rawMaxTokens: 700000, autocompactSource: 'settings', apiUsage } : undefined
    return { value: { startedAt: 0, rateLimits: live.limits ?? [], cost: live.usd === undefined ? undefined : { usd: live.usd }, context: { tokens: live.tokens ?? 100000, window: 1000000, breakdown } } } as any
  })
}
const endTurn = ($: any, id: string, read: number, fresh: number, reason = 'answer') =>
  $.turn.complete({ reason, answer: '', durationMs: 1000, isAborted: false, turnId: id, usage: { input_tokens: fresh, output_tokens: 1, cache_read_input_tokens: read, cache_creation_input_tokens: 0, model: 'x' } } as any)

test('cache: the figure follows the answers while a long turn is still running', async ($, on) => {
  const live: Live = { read: 100, fresh: 900 }
  usageEngine(on, live)
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  expect(await hasText(m, /^缓存 --$/)).toBe(true)
  await $.turn.start({ text: 'hi', turnId: 'c1' } as any)
  await fill($, 100000)
  expect(await hasText(m, /^缓存 10%$/)).toBe(true)
  Object.assign(live, { read: 996, fresh: 4 })
  await clock.advance(11000)
  await fill($, 110000)
  expect(await hasText(m, /^缓存 99%$/)).toBe(true)      // (rounded down: 100 would mean all of it)
})

test('cache: one answer after the cache ran out shows as what it was, whatever came before; the summary has the turn and the average', async ($, on) => {
  const live: Live = { read: 990, fresh: 10 }
  usageEngine(on, live)
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  for (const id of ['a', 'b', 'c', 'd']) await endTurn($, id, 99000, 1000)
  await clock.advance(1000)
  expect(await hasText(m, /^缓存 99%$/)).toBe(true)
  Object.assign(live, { read: 10, fresh: 20, wrote: 70 })
  await endTurn($, 'e', 10000, 90000)
  await clock.advance(1000)
  expect(await hasText(m, /^缓存 10%$/)).toBe(true)
  await press($, 'sum')
  expect(await hasText(m, /缓存命中　最近一次 10% · 上一轮 10% · 这个对话平均 81%/)).toBe(true)
})

test('cache: without the figure of the last answer, the turn just ended is shown', async ($, on) => {
  usageEngine(on, { read: 0, fresh: 0, api: false })
  const clock = await engine($, on)
  const m = await mount($, 'desktop')
  await endTurn($, 'a', 600, 400)
  await clock.advance(1000)
  expect(await hasText(m, /^缓存 60%$/)).toBe(true)
})

test('cache: a new conversation does not show the figure of another one', async ($, on) => {
  const clock = await engine($, on, { model: 2, cacheHit: 66 })
  await startSession($, clock)
  expect(await hasText(await mount($, 'desktop'), /^缓存 --$/)).toBe(true)
})

const FADED = 'opacity="0.45"'
test('limits: after loading, the figures the engine has are taken over at once and are not shown as old', async ($, on) => {
  usageEngine(on, { read: 9, fresh: 1, limits: [{ ...WEEK, percentUsed: 34 }], usd: 9.47 })
  const clock = await engine($, on, { model: 2, limits: { seven: { p: 27, r: WEEK.resetsAt } } })
  await startSession($, clock)
  const m = await mount($, 'desktop')
  expect(await bars(m)).toContain('>34%<')
  expect((await bars(m)).replaceAll('\\', '')).not.toContain(FADED)
  expect(await hasText(m, /本会话 \$9\.47/)).toBe(true)
})

test('limits: restored figures stay pale until the engine says something, then not, even if nothing moved', async ($, on) => {
  on('session.measure', (_: any, e: any) => ({ changed: e.changed } as any))
  const clock = await engine($, on, { model: 2, limits: { seven: { p: 27, r: WEEK.resetsAt } } })
  await startSession($, clock)
  const m = await mount($, 'desktop')
  expect((await bars(m)).replaceAll('\\', '')).toContain(FADED)
  await $.session.measure({ context: { window: 1000000, percent: 5 }, rateLimits: [{ ...WEEK, percentUsed: 27 }], changed: ['context'] } as any)
  expect((await bars(m)).replaceAll('\\', '')).not.toContain(FADED)
})

test('shared: a conversation that is only open follows what another one does, within a minute', async ($, on) => {
  on('session.measure', (_: any, e: any) => ({ changed: e.changed } as any))
  const other: Record<string, unknown> = { model: 2, affection: 2000, achieved: ['first'], streak: { last: dayKeyOfStart, n: 1, max: 1 }, today: { d: dayKeyOfStart, turns: 3, tools: 5, pats: 0, focus: 0, rests: 0, pts: 1 } }
  const clock = await engine($, on, other, true)
  await startSession($, clock)
  const m = await mount($, 'desktop')
  await $.session.measure({ context: { window: 1000000 }, rateLimits: [{ ...WEEK, percentUsed: 27 }], changed: ['rateLimits'] } as any)
  Object.assign(other, { today: { d: dayKeyOfStart, turns: 40, tools: 900, pats: 0, focus: 0, rests: 0, pts: 20 } })
  other.affection = 2500
  other.achieved = ['first', 't100']
  other.limits = { seven: { p: 34, r: WEEK.resetsAt } }
  expect(await countBtn(m, /今日 3 轮/)).toBe(1)
  await clock.advance(61000)
  expect(await countBtn(m, /今日 40 轮·900 工具/)).toBe(1)
  expect(await countBtn(m, /成就 2\/55/)).toBe(1)
  expect(await hasText(m, /✦2/)).toBe(true)
  expect(await bars(m)).toContain('>34%<')
})

test('shared: an older figure in the store does not push a newer one back; a window that was reset is unknown, not still full', async ($, on) => {
  on('session.measure', (_: any, e: any) => ({ changed: e.changed } as any))
  const other: Record<string, unknown> = { model: 2 }
  const clock = await engine($, on, other, true)
  await startSession($, clock)
  const m = await mount($, 'desktop')
  const soon = new Date(DAY0 + 10 * 60000).toISOString()
  await $.session.measure({ context: { window: 1000000 }, rateLimits: [{ ...FIVE, percentUsed: 72, resetsAt: soon }, { ...WEEK, percentUsed: 34 }], changed: ['rateLimits'] } as any)
  other.limits = { five: { p: 50, r: soon }, seven: { p: 27, r: WEEK.resetsAt } }
  await clock.advance(61000)
  expect(await bars(m)).toContain('>72%<')
  expect(await bars(m)).toContain('>34%<')
  await clock.advance(11 * 60000)
  expect(await bars(m)).not.toContain('>72%<')
  expect(await bars(m)).toContain('>34%<')
})

test('tools: the calls of a turn that was interrupted or failed count too, the turn does not', async ($, on) => {
  await engine($, on)
  const m = await mount($, 'desktop')
  for (const [id, reason] of [['i', 'aborted'], ['f', 'error']] as [string, string][]) {
    await $.turn.start({ text: 'hi', turnId: id } as any)
    await $.tool.call({ tool: 'Bash', tool_use_id: id + '1', command: 'ls' } as any)
    await $.tool.call({ tool: 'Bash', tool_use_id: id + '2', command: 'ls' } as any)
    await endTurn($, id, 1, 1, reason)
  }
  expect(await countBtn(m, /今日 0 轮·4 工具/)).toBe(1)
})

// ---------- 0.7.2: quick clicks, a right-hand block that stays, pictures that rest ----------

for (const key of ['pat', 'poke']) {
  test(`click: ${key} is over as soon as the reaction shows, however long the save file takes; it is counted all the same`, async ($, on) => {
    let open: () => void = () => {}
    const gate = new Promise<void>(r => { open = r })
    let shut = false
    const entries: Record<string, unknown> = { model: 2, affection: 100, achieved: ['first'], today: { d: dayKeyOfStart, turns: 1, tools: 1, pats: 0, focus: 0 } }
    const clock = mock.clock(on)
    on('store.get', async (_: any, e: any) => { if (shut) await gate; return { value: entries[e.key] } as any })
    on('store.set', async (_: any, e: any) => { if (shut) await gate; entries[e.key] = e.value; return { value: undefined } as any })
    on('ui.toast', () => ({ value: undefined } as any))
    on('fs.read', () => ({ value: { base64: 'AAAA' } } as any))
    await clock.set(DAY0)
    const m = await mount($, 'desktop')
    shut = true      // another conversation holds the save file
    let over = false
    const p = press($, key).then(() => { over = true })
    for (let i = 0; i < 200 && !over; i++) await count(m, /./)
    expect(over).toBe(true)
    expect(await faces(m)).toEqual([key === 'pat' ? 'pet: shy' : 'pet: surprised'])
    open()
    await p
    await counted(clock)
    expect(((entries.stats ?? {}) as any)[key + 's']).toBe(1)
    if (key === 'pat') expect(entries.affection).toBe(101)
  })
}

test('window: a long day, a full context and the one-hour reminder at once do not push the right-hand block out', async ($, on) => {
  contextEngine(on, { window: 1000000, own: 700000, asks: 0 })
  const clock = await engine($, on, { model: 2, affection: 3168, today: { d: dayKeyOfStart, turns: 116, tools: 17196, pats: 5, focus: 1, rests: 1, pts: 45 } })
  await startSession($, clock)
  const m = await mountCols($, 93)
  expect(await countBtn(m, /^今日 116 轮 ▸$/)).toBe(1)
  expect(await rightBlock(m)).toBe(1)
  await fill($, 600000)      // 86 %: the compact button and the warning
  expect(await rightBlock(m)).toBe(1)
  expect(await countBtn(m, '压缩')).toBe(1)
  expect(await countBtn(m, '知道啦')).toBe(1)
  expect(await countBtn(m, '摸摸头')).toBe(1)
  expect(await countBtn(m, '隐藏')).toBe(1)
  expect(await countBtn(m, '戳一下')).toBe(0)      // (makes room; it is back when the band is wide or the warning is over)
  const wide = await mountCols($, 140)
  expect(await countBtn(wide, '戳一下')).toBe(1)
  expect(await countBtn(wide, '压缩上下文')).toBe(1)
  expect(await countBtn(wide, /^今日 116 轮·1\.7万 工具·1 番茄 ▸$/)).toBe(1)
})

test('pictures: no pose, helper or drifting flake moves without a pause', async ($, on) => {
  const clock = await engine($, on, { model: 2, affection: 3000 })
  const m = await mount($, 'desktop')
  for (const what of ['read', 'search', 'web', 'edit', 'long', 'hello', 'swarm 6', 'watch', 'mood sleepy', 'mood worried', 'fest snow', 'fest gold', 'fest hearts', 'fest petals']) {
    await runPet($, what)
    const src = await petSrc(m)
    expect(src).not.toContain('indefinite')
    expect((src.match(/<animate/g) ?? []).length).toBeGreaterThan(0)
    await clock.advance(1000)
  }
})

test('usage: the end of a turn goes through the conversation once, not twice', async ($, on) => {
  let asks = 0
  on('session.usage', (_: any, e: any) => {
    if (e.breakdown === 'summary') asks++
    return { value: { context: { tokens: 1000, window: 200000, breakdown: { rawMaxTokens: 200000, autocompactSource: 'auto', apiUsage: { input_tokens: 10, cache_read_input_tokens: 90, cache_creation_input_tokens: 0 } } }, rateLimits: [] } } as any
  })
  const clock = await engine($, on, { model: 2 })
  const m = await mount($, 'desktop')
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1000, isAborted: false, turnId: 'u1', usage: { input_tokens: 50, cache_read_input_tokens: 50, cache_creation_input_tokens: 0 } } as any)
  await clock.advance(1000)
  expect(asks).toBe(1)
  expect(await count(m, '缓存 90%')).toBe(1)      // the last answer's figure, not the turn's 50
})
