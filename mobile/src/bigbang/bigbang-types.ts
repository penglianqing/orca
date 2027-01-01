export type BigBangToken = {
  readonly id: string
  readonly text: string
  readonly start: number
  readonly end: number
}

export type BigBangParagraph = {
  readonly id: string
  readonly text: string
  readonly tokens: readonly BigBangToken[]
}
