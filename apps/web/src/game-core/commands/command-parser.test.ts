import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseProgram } from "./command-parser.ts";

function errorsOf(source: string) {
  const result = parseProgram(source);
  assert.equal(result.ok, false, `expected "${source}" to be rejected`);
  return result.ok ? [] : result.errors;
}

describe("parseProgram", () => {
  it("parses each valid movement command", () => {
    for (const direction of ["up", "down", "left", "right"] as const) {
      const result = parseProgram(`move("${direction}")`);
      assert.deepEqual(result, { ok: true, commands: [{ type: "move", direction, line: 1 }] });
    }
  });

  it("accepts single quotes and spaces inside the parentheses", () => {
    const result = parseProgram(`move( 'up' )`);
    assert.equal(result.ok, true);
  });

  it("parses multiple commands in order, with source line numbers", () => {
    const result = parseProgram(`move("up")\nmove("up")\nmove("right")\nmove("down")\nmove("left")`);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.commands.map(command => command.direction), ["up", "up", "right", "down", "left"]);
    assert.deepEqual(result.commands.map(command => command.line), [1, 2, 3, 4, 5]);
  });

  it("ignores blank lines, comments, and CRLF line endings", () => {
    const result = parseProgram(`# start\r\n\r\nmove("up")   # go\r\n   \r\nmove("left")\r\n`);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(result.commands.map(command => [command.direction, command.line]), [["up", 3], ["left", 5]]);
  });

  it("accepts an empty program", () => {
    assert.deepEqual(parseProgram(""), { ok: true, commands: [] });
    assert.deepEqual(parseProgram("# only a comment\n"), { ok: true, commands: [] });
  });

  it("rejects invalid directions", () => {
    for (const source of [`move("forward")`, `move("UP")`, `move("Up")`, `move("")`]) {
      const [error] = errorsOf(source);
      assert.match(error.message, /Unknown direction/, source);
    }
  });

  it("rejects move() without a direction", () => {
    assert.match(errorsOf("move()")[0].message, /needs a direction/);
  });

  it("rejects a non-string direction", () => {
    assert.match(errorsOf("move(123)")[0].message, /quoted string/);
    assert.match(errorsOf("move(up)")[0].message, /quoted string/);
  });

  it("rejects unsupported commands", () => {
    assert.match(errorsOf(`print("hello")`)[0].message, /Unknown command "print"/);
    assert.match(errorsOf(`while True:`)[0].message, /Unknown command "while"/);
    assert.match(errorsOf(`x = 1`)[0].message, /Unknown command "x"/);
  });

  it("rejects invalid syntax with useful messages", () => {
    assert.match(errorsOf(`move("up"`)[0].message, /Missing closing parenthesis/);
    assert.match(errorsOf(`move("up)`)[0].message, /Unterminated string/);
    assert.match(errorsOf(`move "up"`)[0].message, /Expected "\("/);
    assert.match(errorsOf(`move("up", "down")`)[0].message, /exactly one direction/);
    assert.match(errorsOf(`move("up") move("down")`)[0].message, /one command on each line/);
    assert.match(errorsOf(`move("up"); move("down")`)[0].message, /one command on each line/);
    assert.match(errorsOf(`  move("up")`)[0].message, /indentation/);
    assert.match(errorsOf(`(1)`)[0].message, /Invalid syntax/);
  });

  it("reports every error with line and column, and returns no commands when any line is invalid", () => {
    const result = parseProgram(`move("up")\nmove("sideways")\n\nprint("x")`);
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.deepEqual(result.errors.map(error => [error.line, error.column]), [[2, 6], [4, 1]]);
  });

  it("does not evaluate anything", () => {
    const globalWithFlag = globalThis as { __verdantEvaluated?: boolean };
    parseProgram(`move(globalThis.__verdantEvaluated = true)`);
    assert.equal(globalWithFlag.__verdantEvaluated, undefined);
  });
});
