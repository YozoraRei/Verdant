/**
 * Python half of the bridge. It runs once, with full builtins, when the worker starts. Each Run
 * then gets a fresh namespace (restricted builtins, no imports) populated from the registry's
 * manifest. This code contains no game logic: every Game API function only validates the shape
 * of its arguments and forwards `(name, *args)` to Game Core through `rpc`.
 */
export const PYTHON_RUNTIME_SOURCE = `
import ast as _ast
import builtins as _builtins
import json as _json
import types as _types


class GameAPIError(Exception):
    """A Verdant Game API call was rejected."""


class APILockedError(GameAPIError):
    """A Verdant Game API function has not been unlocked yet."""


_FORBIDDEN_CALLS = {"__import__", "eval", "exec", "compile"}
_REMOVED_BUILTINS = ("__import__", "eval", "exec", "compile", "open", "input")
_ARGUMENT_TYPES = (str, int, float, bool, type(None))


def _verdant_validate(source):
    tree = _ast.parse(source, filename="main.py")
    for node in _ast.walk(tree):
        if isinstance(node, (_ast.Import, _ast.ImportFrom)):
            raise ImportError(f"Python imports are disabled in Verdant (line {node.lineno}). Use the unlocked Game API.")
        if isinstance(node, _ast.Call) and isinstance(node.func, _ast.Name) and node.func.id in _FORBIDDEN_CALLS:
            raise PermissionError(f"The function '{node.func.id}' is not available in Verdant (line {node.lineno}).")


def _verdant_new_namespace():
    allowed = dict(vars(_builtins))
    for name in _REMOVED_BUILTINS:
        allowed.pop(name, None)
    return {"__builtins__": allowed, "__name__": "__main__", "__file__": "main.py"}


def _verdant_populate(namespace, manifest_json, rpc):
    manifest = _json.loads(manifest_json)

    def make_api(spec):
        name = spec["name"]
        arity = len(spec["params"])
        min_args = spec.get("minArgs", arity)

        def api(*args):
            if not (min_args <= len(args) <= arity):
                if min_args == arity:
                    plural = "" if arity == 1 else "s"
                    raise TypeError(f"{name}() takes {arity} argument{plural} but {len(args)} were given")
                raise TypeError(f"{name}() takes {min_args} to {arity} arguments but {len(args)} were given")
            for value in args:
                if not isinstance(value, _ARGUMENT_TYPES):
                    raise TypeError(f"{name}() only accepts text, numbers, booleans or None, not {type(value).__name__}")
            reply = _json.loads(rpc(name, *args))
            if reply["ok"]:
                return reply["value"]
            code = reply["error"]["code"]
            message = reply["error"]["message"]
            if code == "stopped":
                raise KeyboardInterrupt(message)
            if code == "locked":
                raise APILockedError(message)
            if code == "bad_arguments":
                raise ValueError(message)
            raise GameAPIError(message)

        api.__name__ = name
        api.__qualname__ = name
        api.__doc__ = spec["doc"]
        return api

    for spec in manifest["apis"]:
        namespace[spec["name"]] = make_api(spec)
    for key, value in manifest["constants"].items():
        namespace[key] = value
    for key, members in manifest["namespaces"].items():
        namespace[key] = _types.SimpleNamespace(**members)
    namespace["GameAPIError"] = GameAPIError
    namespace["APILockedError"] = APILockedError
`;

export type FormattedPythonError = Readonly<{ line: number | null; message: string }>;

/** Reduces a Pyodide traceback to the last line plus the user's source line number. */
export function formatPythonError(raw: string): FormattedPythonError {
  const lines = raw.split(/\r?\n/).map(line => line.trimEnd()).filter(line => line.trim() !== "");
  const last = lines[lines.length - 1] ?? raw.trim();
  let line: number | null = null;
  for (const match of raw.matchAll(/File "main\.py", line (\d+)/g)) line = Number(match[1]);
  if (line === null) {
    const inline = /\(line (\d+)\)/.exec(last);
    if (inline) line = Number(inline[1]);
  }
  return { line, message: last };
}
