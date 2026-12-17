/**
 * Python half of the bridge. It runs once, with full builtins, when the worker starts. Each Run
 * then gets a fresh namespace with restricted builtins and workspace-only imports. This code contains no game logic: every Game API function only validates the shape
 * of its arguments and forwards `(name, *args)` to Game Core through `rpc`.
 */
export const PYTHON_RUNTIME_SOURCE = `
import ast as _ast
import builtins as _builtins
import json as _json
import types as _types
import copy as _copy
import base64 as _base64
import marshal as _marshal


class GameAPIError(Exception):
    """A Verdant Game API call was rejected."""


class APILockedError(GameAPIError):
    """A Verdant Game API function has not been unlocked yet."""


_FORBIDDEN_CALLS = {"__import__", "eval", "exec", "compile"}
_REMOVED_BUILTINS = ("__import__", "eval", "exec", "compile", "open", "input")
_ARGUMENT_TYPES = (str, int, float, bool, type(None))


def _verdant_validate_source(source, filename, modules):
    tree = _ast.parse(source, filename=filename)
    for node in _ast.walk(tree):
        if isinstance(node, _ast.Name) and node.id.startswith("_verdant_"):
            raise PermissionError("A name beginning with _verdant_ is reserved by Verdant.")
        if isinstance(node, (_ast.FunctionDef, _ast.AsyncFunctionDef, _ast.ClassDef)) and node.name.startswith("_verdant_"):
            raise PermissionError("A name beginning with _verdant_ is reserved by Verdant.")
        if isinstance(node, _ast.Import):
            for alias in node.names:
                if alias.name not in modules:
                    raise ImportError(f"'{alias.name}' is not a workspace script. Only scripts in this game can be imported (line {node.lineno}).")
        elif isinstance(node, _ast.ImportFrom):
            if node.level != 0 or node.module not in modules:
                raise ImportError(f"'{node.module or ''}' is not a workspace script. Only scripts in this game can be imported (line {node.lineno}).")
        if isinstance(node, _ast.Call) and isinstance(node.func, _ast.Name) and node.func.id in _FORBIDDEN_CALLS:
            raise PermissionError(f"The function '{node.func.id}' is not available in Verdant (line {node.lineno}).")


def _verdant_validate(source, modules_json="{}"):
    modules = _json.loads(modules_json)
    for module_name, module_source in modules.items():
        if not module_name.isidentifier() or not isinstance(module_source, str):
            raise ImportError("Workspace imports require valid Python script names.")
    _verdant_validate_source(source, "main", modules)


def _verdant_new_namespace():
    allowed = dict(vars(_builtins))
    for name in _REMOVED_BUILTINS:
        allowed.pop(name, None)
    return {"__builtins__": allowed, "__name__": "__main__", "__file__": "main", "_verdant_ast": _ast, "_verdant_json": _json}


def _verdant_populate(namespace, manifest_json, rpc, modules_json="{}", source="", compiled_modules_json="{}"):
    manifest = _json.loads(manifest_json)
    module_sources = _json.loads(modules_json)
    compiled_module_sources = _json.loads(compiled_modules_json)
    namespace["_verdant_workspace_module_names"] = set(module_sources)
    module_cache = {}

    def import_workspace(name, globals=None, locals=None, fromlist=(), level=0):
        if level != 0 or name not in module_sources:
            raise ImportError(f"'{name}' is not a script in this Verdant workspace. External libraries are not available.")
        module = module_cache.get(name)
        if module is None:
            module = _types.ModuleType(name)
            module.__file__ = name
            module_cache[name] = module
            for key, value in namespace.items():
                if key not in ("__builtins__", "__name__", "__file__"):
                    module.__dict__[key] = value
            # Imported scripts get their module name (not "__main__"), so the
            # standard "if __name__ == '__main__'" guard skips gameplay on import.
            module.__dict__["__name__"] = name
            module.__dict__["__builtins__"] = allowed_builtins
            _verdant_validate_source(module_sources[name], module.__file__, module_sources)
            executable_source = compiled_module_sources.get(name, module_sources[name])
            _builtins.exec(compile(executable_source, module.__file__, "exec"), module.__dict__, module.__dict__)
        return module

    allowed_builtins = dict(namespace["__builtins__"])
    allowed_builtins["__import__"] = import_workspace
    namespace["__builtins__"] = allowed_builtins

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
    api_names = {spec["name"] for spec in manifest["apis"]}
    namespace["_verdant_api_names"] = api_names
    namespace["_verdant_is_function"] = lambda value: isinstance(value, _types.FunctionType)
    namespace["_verdant_deepcopy"] = _copy.deepcopy

    def encode_value(value):
        if isinstance(value, _types.FunctionType):
            if value.__name__ in api_names:
                return {"__verdant_api__": value.__name__}
            if getattr(value, "__module__", None) == "__main__" and value.__qualname__ == value.__name__:
                return {"__verdant_function__": value.__name__}
        if isinstance(value, tuple):
            return {"__verdant_tuple__": [encode_value(item) for item in value]}
        if isinstance(value, list):
            return [encode_value(item) for item in value]
        if isinstance(value, dict):
            return {key: encode_value(item) for key, item in value.items()}
        return value

    def decode_value(value):
        if isinstance(value, dict) and set(value) == {"__verdant_tuple__"}:
            return tuple(decode_value(item) for item in value["__verdant_tuple__"])
        if isinstance(value, dict) and set(value) == {"__verdant_api__"}:
            name = value["__verdant_api__"]
            if name not in namespace:
                raise ValueError("Unknown copied Game API function: " + name)
            return namespace[name]
        if isinstance(value, dict) and set(value) == {"__verdant_function__"}:
            name = value["__verdant_function__"]
            if name not in namespace:
                raise ValueError("Unknown copied Python function: " + name)
            return namespace[name]
        if isinstance(value, list):
            return [decode_value(item) for item in value]
        if isinstance(value, dict):
            return {key: decode_value(item) for key, item in value.items()}
        return value

    namespace["_verdant_encode"] = lambda value: _json.dumps(encode_value(value))
    namespace["_verdant_decode"] = decode_value
    # The cooperative continuation bridge uses the same JSON module but keeps
    # Python task/result objects inside this interpreter instead of serializing them.
    namespace["_verdant_json"] = _json

    def make_cell(value):
        return (lambda captured: lambda: captured)(value).__closure__[0]

    def make_spawned_function(payload_json):
        payload = _json.loads(payload_json)
        if "api" in payload:
            return namespace[payload["api"]]
        code = _marshal.loads(_base64.b64decode(payload["code"]))
        closure_values = [decode_value(value) for value in (payload.get("closure") or [])]
        closure = tuple(make_cell(value) for value in closure_values) or None
        defaults = decode_value(payload.get("defaults"))
        if defaults is not None:
            defaults = tuple(defaults)
        function = _types.FunctionType(code, namespace, payload["name"], defaults, closure)
        function.__kwdefaults__ = decode_value(payload.get("kwdefaults"))
        return function

    namespace["_verdant_make_function"] = make_spawned_function

    def spawn_drone(function, *args):
        if not isinstance(function, _types.FunctionType) or (function.__name__ not in api_names and getattr(function, "__module__", "__main__") != "__main__") or not function.__name__.isidentifier():
            raise TypeError("spawn_drone() expects a named Python or Game API function.")
        tree = _ast.parse(source, filename="main")
        allowed_nodes = (_ast.FunctionDef, _ast.AsyncFunctionDef, _ast.ClassDef, _ast.Import, _ast.ImportFrom)
        child_nodes = []
        for node in tree.body:
            if isinstance(node, allowed_nodes):
                child_nodes.append(node)
            elif isinstance(node, (_ast.Assign, _ast.AnnAssign)) and not any(isinstance(child, _ast.Call) for child in _ast.walk(node)):
                child_nodes.append(node)
        child_source = _ast.unparse(_ast.Module(body=child_nodes, type_ignores=[]))
        copied_globals = {}
        for key, value in namespace.items():
            if key in ("__builtins__", "__name__", "__file__", "_verdant_encode", "_verdant_decode", "_verdant_make_function") or key in manifest["constants"] or key in manifest["namespaces"]:
                continue
            try:
                encoded = encode_value(value)
                _json.dumps(encoded)
                copied_globals[key] = encoded
            except (TypeError, ValueError):
                continue
        try:
            args_json = _json.dumps([encode_value(value) for value in args])
            globals_json = _json.dumps(copied_globals)
        except (TypeError, ValueError) as error:
            raise TypeError("spawn_drone() arguments and globals must be JSON-serializable.") from error
        if function.__name__ in api_names:
            function_payload = {"api": function.__name__}
        else:
            function_payload = {
                "name": function.__name__,
                "code": _base64.b64encode(_marshal.dumps(function.__code__)).decode("ascii"),
                "closure": [encode_value(cell.cell_contents) for cell in (function.__closure__ or ())],
                "defaults": encode_value(function.__defaults__),
                "kwdefaults": encode_value(function.__kwdefaults__),
            }
        function_payload_json = _json.dumps(function_payload)
        reply = _json.loads(rpc("spawn_drone", function.__name__, function_payload_json, child_source, args_json, globals_json, _json.dumps(module_sources)))
        if reply["ok"]:
            return reply["value"]
        raise GameAPIError(reply["error"]["message"])

    namespace["spawn_drone"] = spawn_drone

    wait_for_rpc = namespace["wait_for"]
    def wait_for(drone):
        return decode_value(wait_for_rpc(drone))
    wait_for.__name__ = "wait_for"
    wait_for.__qualname__ = "wait_for"
    wait_for.__doc__ = wait_for_rpc.__doc__
    namespace["wait_for"] = wait_for
`;

export type FormattedPythonError = Readonly<{ line: number | null; message: string }>;

/** Reduces a Pyodide traceback to the last line plus the user's source line number. */
export function formatPythonError(raw: string): FormattedPythonError {
  const lines = raw.split(/\r?\n/).map(line => line.trimEnd()).filter(line => line.trim() !== "");
  const last = lines[lines.length - 1] ?? raw.trim();
  let line: number | null = null;
  for (const match of raw.matchAll(/File "[^"]+", line (\d+)/g)) line = Number(match[1]);
  if (line === null) {
    const inline = /\(line (\d+)\)/.exec(last);
    if (inline) line = Number(inline[1]);
  }
  return { line, message: last };
}
