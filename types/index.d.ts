/** The outside models the council can call, by the CLI that carries each. */
export type GuestId = 'gpt' | 'gemini' | 'commandcode' | 'opencode' | 'kilo' | 'qwen' | 'muse' | 'copilot'

export type RunStatus = 'running' | 'done' | 'failed' | 'stopped'

/** One CLI run (or Claude's roundtable seat) of a job on the Work tab. Times are epoch ms. */
export type Run = {
  id: string
  kind: 'helper' | 'roundtable' | 'brain'
  seat: GuestId | 'claude'
  title: string
  /** The job it belongs to (a roundtable, a helper, a subagent): one card per group. */
  group: string
  /** The card's title: the question, the task, the subagent's description. */
  groupTitle: string
  /** What the card says once the job ended (where a record was saved). */
  note: string
  status: RunStatus
  startedAt: number
  endedAt: number | null
  /** The last few things it said or did. */
  lines: string[]
  /** The message it is writing right now, as it streams. */
  live: string
  /** Tokens as the CLI reported them (input counts its cached part too). */
  tokensIn: number
  tokensOut: number
}

/** Tokens each guest's CLI reported this session: what counts toward the person's plan limits. */
export type Totals = Record<GuestId, { tokensIn: number; tokensOut: number; runs: number }>

/** One line of a guest's chat on the Talk tab. */
export type ChatEntry = {
  id: string
  /** person = typed in the box or /ask; claude = the ask tool; guest = the model's reply; note = the mod's own line. */
  from: 'person' | 'claude' | 'guest' | 'note'
  text: string
  /** When it was written, or when its reply started. */
  at: number
  status: 'queued' | 'running' | 'done' | 'failed' | 'stopped'
  /** What the model did while replying, in plain words, marked ›, ✓ or ✗. */
  actions: string[]
  /** The reply as it streams. */
  live: string
  ms: number
  tokens: number
  /** A special line: a check of Claude's answer, a reply passed between models, a usage note. */
  kind?: 'check' | 'pass' | 'usage'
  /** A dim quoted first line drawn under it (the answer a check is about). */
  quote?: string
  /** Set once the reply was handed to Claude with → Claude. */
  isShared?: boolean
  /** How many of Claude's recent messages the message carried, when it carried any. */
  contextCount?: number
  /** A screenshot went with the message. */
  hasShot?: boolean
  /** What a reply nobody asked for is about (a second opinion): → Claude names it. */
  about?: string
  /** The model that wrote a reply, as its lane named it when it ran (`GPT-6.2-Sol`), and the effort it ran at. */
  model?: string
  effort?: string | null
  /** A reply's output tokens alone (`tokens` counts its input too): what its speed is worked out from. */
  tokensOut?: number
}

/** Each guest's chat, the conversation the person and Claude share. */
export type Chats = Record<GuestId, ChatEntry[]>

/** A background helper job. */
export type Job = {
  id: string
  guest: GuestId
  task: string
  /** Where it was asked to work. */
  folder: string
  /** Where it really works: its own worktree, or `folder` when not isolated. */
  workdir: string
  isIsolated: boolean
  branch: string | null
  status: RunStatus
  startedAt: number
  endedAt: number | null
  answer: string
  error: string | null
  /** `git status --short` of the workdir once it ended. */
  changes: string
}

/** Each guest's conversation that the chat continues. */
export type Threads = Record<GuestId, string | null>

/** A chat box's own choices, set with /effort and /model; null keeps the CLI's own setting. */
export type GuestSettings = { effort: string | null; model: string | null }
export type ChatSettings = Record<GuestId, GuestSettings>

/** Who the shared prompt sends to; `both` is everyone in the line-up, however many. */
export type Target = GuestId | 'both'

/** What a lane's picker lists. */
export type PickKind = 'model' | 'effort' | 'resume'
export type PickItem = { value: string; label: string; detail: string; isCurrent: boolean }
/** `start`: the first row of the page shown, once the person pages with `more`. */
export type Picker = { kind: PickKind; items: PickItem[]; isLoading: boolean; error: string | null; start?: number }

/** One plan limit window, as % used; resetsAt in epoch ms. */
export type UsageWindow = { label: string; short: '5h' | 'wk'; usedPercent: number; resetsAt: number | null }
export type Usage = { plan: string | null; windows: UsageWindow[]; checkedAt: number }

/** A chat Council started in a lane, titled by its first message. */
export type LaneChat = { id: string; title: string; at: number; /** Where it began, for a CLI whose chats go on only there. */ folder?: string }

/**
 * A lane's automatic rounds: a finished reply wakes Claude, and Claude sends the next message.
 * `ready` waits for a message, `working` has a round running, `claude` waits for Claude's move.
 */
export type Auto = {
  isOn: boolean
  phase: 'ready' | 'working' | 'claude'
  /** What the person asked for, in their words; later messages of theirs join it. */
  goal: string
  /** Where the rounds work; fixed when auto is switched on. */
  folder: string
  round: number
  limit: number
  /** Rounds in a row Claude saw no progress in, and runs in a row that failed. */
  stalled: number
  failed: number
}

/** The question a lane asks before CommandCode may work by itself in a folder. */
export type FolderAsk = { guest: GuestId; folder: string; limit: number }

declare module 'claude-code' {
  interface PluginState {
    council: {
      runs: Shaped<Run[]>
      jobs: Shaped<Job[]>
      threads: Shaped<Threads>
      totals: Shaped<Totals>
      chats: Shaped<Chats>
      settings: Shaped<ChatSettings>
      /** Replies that landed while the person was not on the Talk tab, per guest. */
      unseen: Record<GuestId, number>
      /** The clock at the last one-second tick: what the pane's timers count to. */
      tick: number
      isOpen: boolean
      tab: 'talk' | 'work'
      /** Who the shared prompt sends to. */
      to: Target
      /** Claude's recent conversation rides on the next message. */
      withContext: boolean
      /** The screenshot that rides on the next message, saved from the clipboard. */
      shot: string | null
      /** /watch: a guest reads each commit Claude makes and speaks only when it finds a problem. */
      isWatching: boolean
      /** What the shared prompt is drawn holding: set on a send or a menu fill. */
      draft: string
      /** What the person has typed into it since: the / menu reads it. */
      typed: string
      /** Rows each lane is scrolled up from its newest line. */
      scroll: Record<GuestId, number>
      /** Long replies the person unfolded, by entry id. */
      folds: Record<string, boolean>
      pickers: Record<GuestId, Picker | null>
      usage: Record<GuestId, Usage | null>
      laneChats: Shaped<Record<GuestId, LaneChat[]>>
      /** The next message explains the setup again (a resumed chat that never had it). */
      intro: Record<GuestId, boolean>
      /** A chat resumed from the person's own CLI history: Claude's asks never go into it. */
      personal: Record<GuestId, string | null>
      /** The folder each chat belongs to, for a CLI that can only continue a chat there (CommandCode). */
      chatFolder: Record<GuestId, string | null>
      /** Who is in, in drawing order. */
      members: GuestId[]
      /** The line-up picker while it shows: who is ticked. */
      lineup: { ticked: GuestId[] } | null
      /** The opening's frame while it plays. */
      opening: number | null
      autos: Shaped<Record<GuestId, Auto>>
      folderAsk: FolderAsk | null
    }
  }
}
