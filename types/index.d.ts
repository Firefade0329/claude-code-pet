declare module 'claude-code' {
  interface PluginState {
    pet: {
      mode: PetMode
      since: number
      isHidden: boolean
      affection: number
      ctx: number | null
      five: number | null
      seven: number | null
      fiveReset: string | null
      sevenReset: string | null
      stale: boolean
      noFive: boolean
      ctxNote: string
      history: DayRec[]
      festDemo: string
      sumTab: SumTab
      achPage: number
      cacheHit: number | null
      cacheRead: number
      cacheAll: number
      cacheTurn: number | null
      cost: number | null
      today: Today
      stats: Stats
      streak: Streak
      achieved: string[]
      showAch: boolean
      openGroup: string
      reactKind: ReactKind
      reactAt: number
      reactToken: number
      flashText: string
      flashSprite: Sprite
      greetText: string
      workStart: number
      workKind: WorkKind
      kindAt: number
      turnStart: number
      agentN: number
      blocked: boolean
      lastActive: number
      nextRemind: number
      remindDue: boolean
      focusEnd: number
      breakEnd: number
      showSum: boolean
      armed5: boolean
      armedC: boolean
      warnKind: '' | '5h' | 'ctx'
      warnUntil: number
      moodKind: '' | 'calm' | 'happy' | 'sleepy' | 'worried' | 'excited'
      moodUntil: number
      moodComforted: boolean
      tick: number
    }
  }
}
export type PetMode = 'idle' | 'work' | 'think' | 'wait' | 'done' | 'sleep' | 'worry' | 'greet' | 'compact'
export type Sprite = PetMode | 'shy' | 'surprised' | 'proud' | 'heart' | 'long' | 'rest' | 'focus' | 'up0' | 'up1' | 'up2' | 'start' | 'giveup' | 'sleepy' | 'read' | 'search' | 'web' | 'watch'
export type WorkKind = '' | 'read' | 'search' | 'web' | 'edit' | 'run' | 'agent' | 'other'
export type ReactKind = 'none' | 'pat' | 'poke' | 'flash'
export type Today = { d: string; turns: number; tools: number; pats: number; focus: number; rests: number; pts: number }
export type SumTab = 'today' | 'week' | 'all'
export type DayRec = { d: string; turns: number; tools: number; focus: number }
export type Stats = { turns: number; tools: number; pats: number; focus: number; night: number; longest: number; pokes: number; compacts: number; breaks: number; errors: number; wakes: number; bursts: number; ignored: number; recoveries: number; busyDays: number; comforts: number; peak: number; agentsMade: number; swarm: number }
export type Streak = { last: string; n: number; max: number }
