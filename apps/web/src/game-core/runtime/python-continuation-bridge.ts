import type { CooperativeInstruction, CooperativeProgram } from "./cooperative-scheduler.ts";

type PyCallable = ((...args: unknown[]) => unknown) & { destroy?: () => void };

export type PythonValueReference = Readonly<{ __verdantPythonValue: string }>;

export type PythonContinuationBridgeFunctions = Readonly<{
  start: PyCallable;
  step: PyCallable;
  close: PyCallable;
  clear: PyCallable;
}>;

/**
 * Python-side driver installed in the same Pyodide namespace as the transformed program.
 * It keeps Python generators and arbitrary Python return objects inside the interpreter;
 * JavaScript only receives opaque task/value handles and JSON-safe Game API instructions.
 */
export const PYTHON_CONTINUATION_BRIDGE_SOURCE = String.raw`
_verdant_task_table = {}
_verdant_value_table = {}
_verdant_next_task_token = 1
_verdant_next_value_token = 1


def _verdant_bridge_store_task(program):
    global _verdant_next_task_token
    token = str(_verdant_next_task_token)
    _verdant_next_task_token += 1
    _verdant_task_table[token] = {"program": program, "started": False}
    return token


def _verdant_bridge_store_value(value):
    global _verdant_next_value_token
    token = str(_verdant_next_value_token)
    _verdant_next_value_token += 1
    _verdant_value_table[token] = value
    return token


def _verdant_bridge_start(function, args_json):
    args = _verdant_json.loads(args_json)

    def invoke():
        result = function(*args)
        if hasattr(result, "__next__"):
            return (yield from result)
        return result

    return _verdant_bridge_store_task(invoke())


def _verdant_bridge_resume_value(value_json):
    value = _verdant_json.loads(value_json)
    if isinstance(value, dict) and set(value) == {"__verdant_python_value__"}:
        token = value["__verdant_python_value__"]
        if token not in _verdant_value_table:
            raise RuntimeError("The Python task result is no longer available.")
        return _verdant_value_table.pop(token)
    return _verdant_decode(value)


def _verdant_bridge_step(token, input_json=None, error_json=None):
    record = _verdant_task_table.get(str(token))
    if record is None:
        return _verdant_json.dumps({"done": True, "error": "Unknown Python continuation handle."})

    program = record["program"]
    try:
        if error_json is not None:
            error = _verdant_json.loads(error_json)
            message = str(error.get("message", "A Drone task failed."))
            code = error.get("code", "internal")
            if code == "stopped":
                raised = KeyboardInterrupt(message)
            elif code == "locked":
                raised = APILockedError(message)
            elif code == "bad_arguments":
                raised = ValueError(message)
            else:
                raised = GameAPIError(message)
            yielded = program.throw(raised)
        elif not record["started"]:
            record["started"] = True
            yielded = next(program)
        elif input_json is not None:
            yielded = program.send(_verdant_bridge_resume_value(input_json))
        else:
            yielded = program.send(None)
    except StopIteration as completed:
        _verdant_task_table.pop(str(token), None)
        value_token = _verdant_bridge_store_value(completed.value)
        return _verdant_json.dumps({"done": True, "valueToken": value_token})
    except BaseException as cause:
        _verdant_task_table.pop(str(token), None)
        return _verdant_json.dumps({
            "done": True,
            "error": str(cause),
            "errorType": type(cause).__name__,
            "stopped": isinstance(cause, KeyboardInterrupt),
        })

    if not isinstance(yielded, dict) or "type" not in yielded:
        return _verdant_json.dumps({
            "done": True,
            "error": "Python continuation yielded an unsupported instruction.",
        })

    instruction_type = yielded["type"]
    if instruction_type == "spawn":
        child_token = _verdant_bridge_store_task(yielded["program"])
        instruction = {"type": "spawn", "programToken": child_token}
    elif instruction_type == "api":
        instruction = {
            "type": "api",
            "name": yielded["name"],
            "args": _verdant_json.loads(_verdant_encode(yielded.get("args", []))),
        }
    elif instruction_type == "wait-for":
        instruction = {"type": "wait-for", "droneId": int(yielded["droneId"])}
    elif instruction_type == "checkpoint":
        instruction = {"type": "checkpoint"}
    else:
        return _verdant_json.dumps({
            "done": True,
            "error": "Unknown Python continuation instruction: " + str(instruction_type),
        })

    return _verdant_json.dumps({"done": False, "instruction": instruction})


def _verdant_bridge_close(token):
    record = _verdant_task_table.pop(str(token), None)
    if record is None:
        return
    try:
        record["program"].close()
    except BaseException:
        pass


def _verdant_bridge_clear():
    for token in list(_verdant_task_table):
        _verdant_bridge_close(token)
    _verdant_task_table.clear()
    _verdant_value_table.clear()
`;

/**
 * Adapts a Python generator held inside Pyodide to the JavaScript Generator contract consumed
 * by CooperativeDroneScheduler. Child generator objects never leave the Python interpreter.
 */
export class PythonContinuationProgram implements CooperativeProgram {
  readonly #token: string;
  readonly #bridge: PythonContinuationBridgeFunctions;
  #started = false;
  #closed = false;

  constructor(token: string, bridge: PythonContinuationBridgeFunctions) {
    this.#token = token;
    this.#bridge = bridge;
  }

  [Symbol.iterator](): CooperativeProgram {
    return this;
  }

  next(value?: unknown): IteratorResult<CooperativeInstruction, unknown> {
    return this.#advance(false, value, false, undefined);
  }

  throw(error?: unknown): IteratorResult<CooperativeInstruction, unknown> {
    return this.#advance(false, undefined, true, error);
  }

  return(value?: unknown): IteratorResult<CooperativeInstruction, unknown> {
    if (!this.#closed) {
      this.#closed = true;
      this.#bridge.close(this.#token);
    }
    return { done: true, value };
  }

  #advance(
    _unused: boolean,
    input: unknown,
    hasError: boolean,
    error: unknown,
  ): IteratorResult<CooperativeInstruction, unknown> {
    if (this.#closed) return { done: true, value: undefined };
    const inputJson = this.#started && !hasError ? encodeResumeValue(input) : null;
    const errorJson = hasError ? JSON.stringify(serializeThrown(error)) : null;
    this.#started = true;

    const raw = this.#bridge.step(this.#token, inputJson, errorJson);
    if (typeof raw !== "string") {
      throw new TypeError("Pyodide continuation bridge returned a non-text response.");
    }
    const response = JSON.parse(raw) as {
      done: boolean;
      valueToken?: string;
      error?: string;
      errorType?: string;
      stopped?: boolean;
      instruction?: {
        type: string;
        name?: string;
        args?: unknown[];
        droneId?: number;
        programToken?: string;
      };
    };

    if (response.done) {
      this.#closed = true;
      if (response.error !== undefined) {
        if (response.stopped) throw new Error("Program stopped.");
        throw new Error(response.error);
      }
      return {
        done: true,
        value: response.valueToken
          ? { __verdantPythonValue: response.valueToken } satisfies PythonValueReference
          : undefined,
      };
    }

    const instruction = response.instruction;
    if (!instruction) throw new TypeError("Pyodide continuation bridge omitted its instruction.");
    switch (instruction.type) {
      case "checkpoint":
        return { done: false, value: { type: "checkpoint" } };
      case "api":
        return {
          done: false,
          value: {
            type: "api",
            name: instruction.name ?? "",
            args: instruction.args ?? [],
          },
        };
      case "spawn":
        if (!instruction.programToken) throw new TypeError("Spawn continuation omitted its Python task token.");
        return {
          done: false,
          value: {
            type: "spawn",
            program: new PythonContinuationProgram(instruction.programToken, this.#bridge),
          },
        };
      case "wait-for":
        return {
          done: false,
          value: { type: "wait-for", droneId: Number(instruction.droneId) },
        };
      default:
        throw new TypeError("Unsupported continuation instruction: " + instruction.type);
    }
  }
}

export function createPythonContinuationBridge(
  get: (name: string) => PyCallable,
): PythonContinuationBridgeFunctions {
  return {
    start: get("_verdant_bridge_start"),
    step: get("_verdant_bridge_step"),
    close: get("_verdant_bridge_close"),
    clear: get("_verdant_bridge_clear"),
  };
}

function encodeResumeValue(value: unknown): string | null {
  if (isPythonValueReference(value)) {
    return JSON.stringify({ __verdant_python_value__: value.__verdantPythonValue });
  }
  if (value === undefined) return null;
  return JSON.stringify(value);
}

function isPythonValueReference(value: unknown): value is PythonValueReference {
  return typeof value === "object" && value !== null
    && "__verdantPythonValue" in value
    && typeof (value as PythonValueReference).__verdantPythonValue === "string";
}

function serializeThrown(error: unknown): Readonly<{ code: string; message: string }> {
  if (typeof error === "object" && error !== null && "code" in error && "message" in error) {
    return {
      code: String((error as { code: unknown }).code),
      message: String((error as { message: unknown }).message),
    };
  }
  return {
    code: "internal",
    message: error instanceof Error ? error.message : String(error),
  };
}
