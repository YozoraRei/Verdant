import type { Direction } from "../drone/drone-state.ts";

export type MoveCommand = Readonly<{ type: "move"; direction: Direction; line: number }>;
export type Command = MoveCommand;

export type ParseError = Readonly<{ line: number; column: number; message: string }>;

export type ParseResult =
  | Readonly<{ ok: true; commands: readonly Command[] }>
  | Readonly<{ ok: false; errors: readonly ParseError[] }>;
