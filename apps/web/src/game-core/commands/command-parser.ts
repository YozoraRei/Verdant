import { DIRECTIONS, isDirection } from "../drone/drone-state.ts";
import type { Command, ParseError, ParseResult } from "./command-types.ts";

const DIRECTION_HINT = DIRECTIONS.map(direction => `"${direction}"`).join(", ");
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*/;

/**
 * Parses the Python-like subset supported in this milestone:
 *
 *   move("up") | move("down") | move("left") | move("right")
 *
 * one command per line, with blank lines and `#` comments allowed. This is a
 * strict line grammar, not a Python interpreter: nothing is evaluated.
 * The whole program is validated, and every error is reported, before the
 * caller is given any command to run.
 */
export function parseProgram(source: string): ParseResult {
  const commands: Command[] = [];
  const errors: ParseError[] = [];

  source.split(/\r\n|\r|\n/).forEach((text, index) => {
    const line = index + 1;
    const result = parseLine(text, line);
    if (result === null) return;
    if ("message" in result) errors.push(result);
    else commands.push(result);
  });

  return errors.length > 0 ? { ok: false, errors } : { ok: true, commands };
}

/** Returns a command, a parse error, or null for blank/comment lines. */
function parseLine(text: string, line: number): Command | ParseError | null {
  const error = (column: number, message: string): ParseError => ({ line, column, message });
  const trimmed = text.trim();
  if (trimmed === "" || trimmed.startsWith("#")) return null;

  const indent = text.length - text.trimStart().length;
  if (indent > 0) return error(1, "Unexpected indentation. Start each command at the beginning of the line.");

  const name = IDENTIFIER.exec(text)?.[0];
  if (name === undefined) return error(1, `Invalid syntax: expected a command such as move("up").`);
  if (name !== "move") return error(1, `Unknown command "${name}". Only move(direction) is supported right now.`);

  let pos = skipSpaces(text, name.length);
  if (text[pos] !== "(") return error(pos + 1, `Expected "(" after move, like move("up").`);
  pos = skipSpaces(text, pos + 1);

  if (pos >= text.length) return error(pos + 1, `Missing closing parenthesis ")".`);
  if (text[pos] === ")") return error(pos + 1, `move() needs a direction: ${DIRECTION_HINT}.`);

  const argumentStart = pos;
  const quote = text[pos];
  let argument: string;
  if (quote === `"` || quote === "'") {
    const close = text.indexOf(quote, pos + 1);
    if (close === -1) return error(pos + 1, "Unterminated string: the direction is missing its closing quote.");
    argument = text.slice(pos + 1, close);
    pos = skipSpaces(text, close + 1);
  } else {
    const end = text.slice(pos).search(/[)#]/);
    const raw = (end === -1 ? text.slice(pos) : text.slice(pos, pos + end)).trim();
    return error(argumentStart + 1, `The direction must be a quoted string such as "up", but got ${raw}.`);
  }

  if (pos >= text.length) return error(pos + 1, `Missing closing parenthesis ")".`);
  if (text[pos] !== ")") return error(pos + 1, `move() takes exactly one direction; expected ")" here.`);
  pos = skipSpaces(text, pos + 1);
  if (pos < text.length && text[pos] !== "#") {
    return error(pos + 1, "Unexpected text after move(...). Put one command on each line.");
  }

  if (!isDirection(argument)) {
    return error(argumentStart + 1, `Unknown direction "${argument}". Use ${DIRECTION_HINT} (lowercase).`);
  }
  return { type: "move", direction: argument, line };
}

function skipSpaces(text: string, from: number): number {
  let pos = from;
  while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) pos += 1;
  return pos;
}
