/**
 * Python AST-to-generator compiler source used by the shared-Pyodide runtime.
 *
 * The compiler keeps player code synchronous-looking while turning API boundaries,
 * spawn/wait operations and loop checkpoints into explicit continuation instructions.
 * The production cooperative Worker compiles the main script and workspace modules with it.
 */
export const PYTHON_CONTINUATION_TRANSFORM_SOURCE = String.raw`
class _VerdantContinuationError(Exception):
    pass


def _verdant_dotted_name(node):
    if isinstance(node, _verdant_ast.Name):
        return node.id
    if isinstance(node, _verdant_ast.Attribute):
        parent = _verdant_dotted_name(node.value)
        return parent + "." + node.attr if parent else None
    return None


def _verdant_import_aliases(tree):
    aliases = {}
    for node in tree.body:
        if isinstance(node, _verdant_ast.Import):
            for item in node.names:
                bound = item.asname or item.name.split(".")[0]
                aliases[bound] = item.name if item.asname else item.name.split(".")[0]
        elif isinstance(node, _verdant_ast.ImportFrom) and node.level == 0 and node.module:
            for item in node.names:
                aliases[item.asname or item.name] = node.module + "." + item.name
    return aliases


def _verdant_resolve_call_name(node, aliases):
    dotted = _verdant_dotted_name(node)
    if not dotted:
        return None
    first, separator, rest = dotted.partition(".")
    if first in aliases:
        return aliases[first] + (separator + rest if separator else "")
    return dotted


_VERDANT_SAFE_METHODS = frozenset(
    name for kind in (list, dict, str, set, tuple, int, float) for name in dir(kind)
    if not name.startswith("__")
)


class _VerdantModuleInfo:
    """Names needed to decide, at compile time, whether a call may suspend."""

    def __init__(self, module_name, tree, workspace_functions):
        self.module_name = module_name
        self.aliases = _verdant_import_aliases(tree)
        self.workspace_functions = workspace_functions
        rebound = set()
        classes = set()
        methods = set()
        for node in _verdant_ast.walk(tree):
            if isinstance(node, _verdant_ast.arg):
                rebound.add(node.arg)
            elif isinstance(node, _verdant_ast.Name) and isinstance(node.ctx, _verdant_ast.Store):
                rebound.add(node.id)
            elif isinstance(node, _verdant_ast.ClassDef):
                classes.add(node.name)
                methods.update(item for item in node.body if isinstance(item, _verdant_ast.FunctionDef))
        self.methods = methods
        self.rebound = rebound
        self.functions = {
            node.name for node in _verdant_ast.walk(tree)
            if isinstance(node, _verdant_ast.FunctionDef) and node not in methods
        }
        builtin_names = set(__builtins__ if isinstance(__builtins__, dict) else dir(__builtins__))
        self.safe_names = (builtin_names | classes) - rebound - self.functions

    def target(self, func):
        """Qualified workspace function a call refers to by name, or None."""
        if isinstance(func, _verdant_ast.Name) and func.id in self.functions and func.id not in self.rebound:
            return self.module_name + "." + func.id
        name = _verdant_resolve_call_name(func, self.aliases)
        return name if name in self.workspace_functions else None

    def is_dynamic(self, func):
        """True when only the running program knows what is being called (callback, parameter, table entry...)."""
        if self.target(func):
            return False
        if isinstance(func, _verdant_ast.Name):
            return func.id not in self.safe_names
        if isinstance(func, _verdant_ast.Attribute):
            return func.attr not in _VERDANT_SAFE_METHODS
        return True


class _VerdantContinuationTransformer(_verdant_ast.NodeTransformer):
    def __init__(self, api_names, suspending, info, suspendable):
        self.api_names = set(api_names)
        self.suspending = suspending
        self.info = info
        self.suspendable = suspendable

    def _visit_as(self, node, suspendable):
        previous, self.suspendable = self.suspendable, suspendable
        try:
            return self.visit(node)
        finally:
            self.suspendable = previous

    def visit_FunctionDef(self, node):
        node.decorator_list = [self._visit_as(item, False) for item in node.decorator_list]
        node.args.defaults = [self._visit_as(item, False) for item in node.args.defaults]
        node.args.kw_defaults = [None if item is None else self._visit_as(item, False) for item in node.args.kw_defaults]
        suspendable = node not in self.info.methods and self.info.module_name + "." + node.name in self.suspending
        node.body = [self._visit_as(item, suspendable) for item in node.body]
        return node

    def _visit_sync(self, node):
        previous, self.suspendable = self.suspendable, False
        try:
            return self.generic_visit(node)
        finally:
            self.suspendable = previous

    visit_Lambda = visit_ClassDef = _visit_sync
    visit_ListComp = visit_SetComp = visit_DictComp = visit_GeneratorExp = _visit_sync

    @staticmethod
    def _checkpoint():
        return _verdant_ast.Expr(value=_verdant_ast.YieldFrom(value=_verdant_ast.Call(
            func=_verdant_ast.Name(id="_verdant_checkpoint", ctx=_verdant_ast.Load()),
            args=[], keywords=[],
        )))

    def visit_For(self, node):
        node = self.generic_visit(node)
        node.body = [self._checkpoint(), *node.body]
        return node

    def visit_While(self, node):
        node = self.generic_visit(node)
        node.body = [self._checkpoint(), *node.body]
        return node

    def visit_Call(self, node):
        may_suspend = self.info.target(node.func) in self.suspending or self.info.is_dynamic(node.func)
        takes_callback = (
            isinstance(node.func, _verdant_ast.Name) and node.func.id in {"map", "filter", "iter"}
        ) or any(keyword.arg == "key" for keyword in node.keywords)
        node = self.generic_visit(node)

        if isinstance(node.func, _verdant_ast.Name) and node.func.id == "spawn_drone":
            if not node.args or isinstance(node.args[0], _verdant_ast.Starred) or any(keyword.arg is None for keyword in node.keywords):
                raise _VerdantContinuationError(
                    "spawn_drone() requires a positional function argument."
                )
            if node.keywords:
                raise _VerdantContinuationError("spawn_drone() keyword arguments are not supported.")
            call = _verdant_ast.Call(
                func=_verdant_ast.Name(id="_verdant_spawn_drone", ctx=_verdant_ast.Load()),
                args=[node.args[0], _verdant_ast.List(elts=node.args[1:], ctx=_verdant_ast.Load())],
                keywords=[],
            )
            return _verdant_ast.copy_location(_verdant_ast.YieldFrom(value=call), node)

        if isinstance(node.func, _verdant_ast.Name) and node.func.id == "wait_for":
            if len(node.args) != 1 or node.keywords:
                raise _VerdantContinuationError("wait_for() expects exactly one Drone handle.")
            call = _verdant_ast.Call(
                func=_verdant_ast.Name(id="_verdant_wait_for", ctx=_verdant_ast.Load()),
                args=[node.args[0]],
                keywords=[],
            )
            return _verdant_ast.copy_location(_verdant_ast.YieldFrom(value=call), node)

        if isinstance(node.func, _verdant_ast.Name) and node.func.id in self.api_names:
            if any(isinstance(arg, _verdant_ast.Starred) for arg in node.args):
                raise _VerdantContinuationError(
                    "Starred arguments are not supported for Game API calls (line %s)." % node.lineno
                )
            if node.keywords:
                raise _VerdantContinuationError(
                    "Game API functions accept positional arguments only (line %s)." % node.lineno
                )
            call = _verdant_ast.Call(
                func=_verdant_ast.Name(id="_verdant_api_call", ctx=_verdant_ast.Load()),
                args=[
                    _verdant_ast.Constant(value=node.func.id),
                    _verdant_ast.List(elts=node.args, ctx=_verdant_ast.Load()),
                ],
                keywords=[],
            )
            return _verdant_ast.copy_location(_verdant_ast.YieldFrom(value=call), node)

        if not may_suspend and not takes_callback:
            return node
        yields = may_suspend and self.suspendable
        call = _verdant_ast.copy_location(_verdant_ast.Call(
            func=_verdant_ast.Name(id="_verdant_invoke" if yields else "_verdant_sync_call", ctx=_verdant_ast.Load()),
            args=[node.func, *node.args],
            keywords=node.keywords,
        ), node)
        return _verdant_ast.copy_location(_verdant_ast.YieldFrom(value=call), node) if yields else call


class _VerdantScopeVisitor(_verdant_ast.NodeVisitor):
    def __init__(self, api_names, info):
        self.api_names = set(api_names)
        self.info = info
        self.calls = set()
        self.has_api = False
        self.has_loop = False
        self.has_dynamic = False

    def visit_FunctionDef(self, node):
        return

    def visit_AsyncFunctionDef(self, node):
        return

    def visit_ClassDef(self, node):
        return

    def visit_Lambda(self, node):
        return

    def _visit_comprehension(self, node):
        # Comprehensions cannot yield, so a dynamic call inside one does not make the function resumable.
        previous = self.has_dynamic
        self.generic_visit(node)
        self.has_dynamic = previous

    visit_ListComp = visit_SetComp = visit_DictComp = visit_GeneratorExp = _visit_comprehension

    def visit_Call(self, node):
        if isinstance(node.func, _verdant_ast.Name) and node.func.id in self.api_names | {"spawn_drone", "wait_for"}:
            self.has_api = True
        else:
            target = self.info.target(node.func)
            if target:
                self.calls.add(target)
            elif self.info.is_dynamic(node.func):
                self.has_dynamic = True
        self.generic_visit(node)

    def visit_For(self, node):
        self.has_loop = True
        self.generic_visit(node)

    def visit_While(self, node):
        self.has_loop = True
        self.generic_visit(node)


def _verdant_scope_facts(statements, api_names, info):
    visitor = _VerdantScopeVisitor(api_names, info)
    for statement in statements:
        visitor.visit(statement)
    return visitor


def _verdant_assigned_names(nodes):
    names = set()

    class Collector(_verdant_ast.NodeVisitor):
        def visit_Name(self, node):
            if isinstance(node.ctx, (_verdant_ast.Store, _verdant_ast.Del)):
                names.add(node.id)

        def visit_FunctionDef(self, node):
            names.add(node.name)

        def visit_AsyncFunctionDef(self, node):
            names.add(node.name)

        def visit_ClassDef(self, node):
            names.add(node.name)

        def visit_Lambda(self, node):
            return

    collector = Collector()
    for node in nodes:
        collector.visit(node)
    return sorted(names)


def _verdant_transform_source(source, api_names, info, suspending, is_main=True):
    tree = _verdant_ast.parse(source, filename="main")
    api_names = set(api_names)
    info = _VerdantModuleInfo(info.module_name, tree, info.workspace_functions)
    aliases = info.aliases
    if set(aliases).intersection(api_names | {"spawn_drone", "wait_for"}):
        raise _VerdantContinuationError("Workspace imports cannot shadow reserved Game API names.")
    function_nodes = [
        node for node in _verdant_ast.walk(tree)
        if isinstance(node, _verdant_ast.FunctionDef)
    ]

    if any(isinstance(node, (_verdant_ast.AsyncFunctionDef, _verdant_ast.Await, _verdant_ast.AsyncFor, _verdant_ast.AsyncWith)) for node in _verdant_ast.walk(tree)):
        raise _VerdantContinuationError(
            "Use ordinary Python def/for/with syntax; async def/await/async loops are not supported."
        )
    if any(isinstance(node, (_verdant_ast.Yield, _verdant_ast.YieldFrom)) for node in _verdant_ast.walk(tree)):
        raise _VerdantContinuationError("yield and yield from are reserved for Verdant's cooperative runtime.")
    if any(
        node.name in api_names | {"spawn_drone", "wait_for"}
        for node in _verdant_ast.walk(tree)
        if isinstance(node, _verdant_ast.FunctionDef)
    ):
        raise _VerdantContinuationError("A function cannot shadow a reserved Game API name.")

    parent_map = {}
    for parent in _verdant_ast.walk(tree):
        for child in _verdant_ast.iter_child_nodes(parent):
            parent_map[child] = parent

    for node in _verdant_ast.walk(tree):
        if isinstance(node, (_verdant_ast.Import, _verdant_ast.ImportFrom)) and node not in tree.body:
            raise _VerdantContinuationError("Workspace imports must appear at module scope.")
        if isinstance(node, _verdant_ast.arg) and node.arg in api_names:
            raise _VerdantContinuationError("Function parameters cannot shadow Game API names.")
        if isinstance(node, _verdant_ast.Name) and node.id in api_names and isinstance(node.ctx, (_verdant_ast.Store, _verdant_ast.Del)):
            raise _VerdantContinuationError("Assignments cannot shadow Game API names.")
        if isinstance(node, _verdant_ast.Name) and isinstance(node.ctx, _verdant_ast.Load) and node.id in api_names:
            parent = parent_map.get(node)
            is_direct_call = isinstance(parent, _verdant_ast.Call) and parent.func is node
            is_spawn_target = (
                isinstance(parent, _verdant_ast.Call)
                and isinstance(parent.func, _verdant_ast.Name)
                and parent.func.id == "spawn_drone"
                and parent.args
                and parent.args[0] is node
            )
            if not is_direct_call and not is_spawn_target:
                raise _VerdantContinuationError(
                    "Game API functions must be called directly; assigning them to aliases or passing them as callbacks is not supported."
                )

    def is_suspending_call(child):
        return isinstance(child, _verdant_ast.Call) and (
            (isinstance(child.func, _verdant_ast.Name) and child.func.id in api_names | {"spawn_drone", "wait_for"})
            or info.target(child.func) in suspending
        )

    for node in function_nodes:
        if node in info.methods:
            facts = _verdant_scope_facts(node.body, api_names, info)
            if facts.has_api or facts.has_loop or facts.calls.intersection(suspending):
                raise _VerdantContinuationError(
                    "Class methods containing Game API calls or cooperative loops are not supported yet."
                )
        expressions = list(node.decorator_list) + list(node.args.defaults)
        expressions += [item for item in node.args.kw_defaults if item is not None]
        if any(is_suspending_call(child) for expression in expressions for child in _verdant_ast.walk(expression)):
            raise _VerdantContinuationError(
                "Suspending calls in decorators or function defaults are not supported."
            )

    for node in _verdant_ast.walk(tree):
        if isinstance(node, _verdant_ast.Lambda):
            if any(is_suspending_call(child) for child in _verdant_ast.walk(node.body)):
                raise _VerdantContinuationError("Suspending calls inside lambda expressions are not supported.")
        if isinstance(node, (_verdant_ast.ListComp, _verdant_ast.SetComp, _verdant_ast.DictComp, _verdant_ast.GeneratorExp)):
            if any(is_suspending_call(child) for child in _verdant_ast.walk(node)):
                raise _VerdantContinuationError("Suspending calls inside comprehensions are not supported.")
        if isinstance(node, _verdant_ast.ClassDef):
            facts = _verdant_scope_facts(node.body, api_names, info)
            if facts.has_api or facts.has_loop:
                raise _VerdantContinuationError("Game API calls and loops in class bodies are not supported yet.")

    declarations = []
    executable = []
    for node in tree.body:
        if isinstance(node, (_verdant_ast.FunctionDef, _verdant_ast.ClassDef, _verdant_ast.Import, _verdant_ast.ImportFrom)):
            declarations.append(node)
        elif isinstance(node, _verdant_ast.Expr) and isinstance(node.value, _verdant_ast.Constant) and isinstance(node.value.value, str):
            declarations.append(node)
        else:
            executable.append(node)

    transformer = _VerdantContinuationTransformer(api_names, suspending, info, is_main)

    if not is_main:
        # Imported workspace modules keep ordinary module-level assignments and constants.
        # Gameplay/suspension at import time is rejected; module functions remain resumable.
        top_level = _VerdantScopeVisitor(api_names, info)
        module_executable = []
        for node in executable:
            if isinstance(node, _verdant_ast.If) and isinstance(node.test, _verdant_ast.Compare):
                left = node.test.left
                comparators = node.test.comparators
                if (
                    isinstance(left, _verdant_ast.Name) and left.id == "__name__"
                    and len(node.test.ops) == 1
                    and isinstance(node.test.ops[0], _verdant_ast.Eq)
                    and len(comparators) == 1
                    and isinstance(comparators[0], _verdant_ast.Constant)
                    and comparators[0].value == "__main__"
                ):
                    continue
            top_level.visit(node)
            module_executable.append(node)
        if top_level.has_api or top_level.has_loop or top_level.calls.intersection(suspending):
            raise _VerdantContinuationError(
                "Imported workspace modules cannot execute suspending Game API calls or loops at import time."
            )
        declarations = [transformer.visit(node) for node in declarations]
        module_executable = [transformer.visit(node) for node in module_executable]
        result = _verdant_ast.Module(body=declarations + module_executable, type_ignores=[])
        return _verdant_ast.unparse(_verdant_ast.fix_missing_locations(result))

    declarations = [transformer.visit(node) for node in declarations]
    executable = [transformer.visit(node) for node in executable]
    main_body = []
    global_names = _verdant_assigned_names(executable)
    if global_names:
        main_body.append(_verdant_ast.Global(names=global_names))
    main_body.extend(executable)
    main_body.append(_verdant_ast.If(
        test=_verdant_ast.Constant(value=False),
        body=[_verdant_ast.Expr(value=_verdant_ast.Yield(value=_verdant_ast.Constant(value=None)))],
        orelse=[],
    ))
    main_function = _verdant_ast.parse(
        "def _verdant_main():\n    yield None"
    ).body[0]
    main_function.body = main_body
    result = _verdant_ast.Module(body=declarations + [main_function], type_ignores=[])
    return _verdant_ast.unparse(_verdant_ast.fix_missing_locations(result))


def _verdant_checkpoint():
    yield {"type": "checkpoint"}


def _verdant_api_call(name, args):
    result = yield {
        "type": "api",
        "name": name,
        "args": args,
    }
    return result


def _verdant_is_task(value):
    # Player code cannot write yield, so a non-genexpr generator is always a resumable workspace function.
    code = getattr(value, "gi_code", None)
    return code is not None and code.co_name != "<genexpr>"


def _verdant_is_suspending_function(value):
    code = getattr(getattr(value, "__func__", value), "__code__", None)
    return code is not None and bool(code.co_flags & 0x20) and code.co_name != "<genexpr>"


def _verdant_cannot_suspend(function):
    name = getattr(function, "__name__", "function")
    return _VerdantContinuationError(
        "'" + name + "()' uses Game API calls or loops, so it cannot run inside a lambda, comprehension, "
        "class method, module import or as a callback of map/filter/sorted/min/max. "
        "Call it from a regular function with a for loop instead."
    )


def _verdant_check_callbacks(function, args, kwargs):
    if getattr(function, "__code__", None) is not None:
        return
    callbacks = [kwargs.get("key")]
    if getattr(function, "__name__", "") in ("map", "filter", "iter") and args:
        callbacks.append(args[0])
    for callback in callbacks:
        if _verdant_is_suspending_function(callback):
            raise _verdant_cannot_suspend(callback)


def _verdant_invoke(_verdant_function, /, *args, **kwargs):
    _verdant_check_callbacks(_verdant_function, args, kwargs)
    result = _verdant_function(*args, **kwargs)
    if _verdant_is_task(result):
        result = yield from result
    return result


def _verdant_sync_call(_verdant_function, /, *args, **kwargs):
    _verdant_check_callbacks(_verdant_function, args, kwargs)
    result = _verdant_function(*args, **kwargs)
    if _verdant_is_task(result):
        result.close()
        raise _verdant_cannot_suspend(_verdant_function)
    return result


def _verdant_spawn_drone(function, args):
    module_name = getattr(function, "__module__", None)
    if (
        not _verdant_is_function(function)
        or not function.__name__.isidentifier()
        or (module_name != "__main__" and module_name not in _verdant_workspace_module_names and function.__name__ not in _verdant_api_names)
    ):
        raise TypeError("spawn_drone() expects a named Python function from this workspace or a Game API function.")
    try:
        args = _verdant_deepcopy(args)
    except Exception as error:
        raise TypeError("spawn_drone() arguments must be copyable values.") from error

    def invoke():
        function_name = getattr(function, "__name__", "")
        if function_name in _verdant_api_names:
            return (yield from _verdant_api_call(function_name, args))
        return (yield from _verdant_invoke(function, *args))

    handle = yield {
        "type": "spawn",
        "program": invoke(),
    }
    return handle


def _verdant_install_api_guards(api_names):
    def make_guard(name):
        def guarded_api(*args, **kwargs):
            raise GameAPIError(
                "Game API '" + name + "' must be called directly in cooperative Runs."
            )
        guarded_api.__name__ = name
        guarded_api.__qualname__ = name
        return guarded_api

    namespace = globals()
    for name in api_names:
        namespace[name] = make_guard(name)


def _verdant_compile_workspace(main_source, modules_json, api_names_json):
    modules = _verdant_json.loads(modules_json)
    api_names = set(_verdant_json.loads(api_names_json))
    sources = {"__main__": main_source}
    sources.update(modules)
    trees = {name: _verdant_ast.parse(source, filename=name) for name, source in sources.items()}
    workspace_functions = set()
    for module_name, tree in trees.items():
        info = _VerdantModuleInfo(module_name, tree, set())
        workspace_functions.update(module_name + "." + name for name in info.functions)
    infos = {name: _VerdantModuleInfo(name, tree, workspace_functions) for name, tree in trees.items()}

    # A function is resumable if it calls the Game API, loops, calls something only known at
    # run time, or calls another resumable function.
    suspending = set()
    calls_by_function = {}
    for module_name, tree in trees.items():
        info = infos[module_name]
        for node in _verdant_ast.walk(tree):
            if not isinstance(node, _verdant_ast.FunctionDef) or node.name not in info.functions:
                continue
            if node in info.methods:
                continue
            key = module_name + "." + node.name
            facts = _verdant_scope_facts(node.body, api_names, info)
            calls_by_function.setdefault(key, set()).update(facts.calls)
            if facts.has_api or facts.has_loop or facts.has_dynamic:
                suspending.add(key)

    changed = True
    while changed:
        changed = False
        for key, calls in calls_by_function.items():
            if key not in suspending and calls.intersection(suspending):
                suspending.add(key)
                changed = True

    compiled_modules = {
        module_name: _verdant_transform_source(source, api_names, infos[module_name], suspending, False)
        for module_name, source in modules.items()
    }
    compiled_main = _verdant_transform_source(main_source, api_names, infos["__main__"], suspending, True)
    return _verdant_json.dumps({
        "main": compiled_main,
        "modules": compiled_modules,
        "generators": sorted(key.split(".", 1)[1] for key in suspending if key.startswith("__main__.")),
    })


def _verdant_wait_for(drone_id):
    result = yield {
        "type": "wait-for",
        "droneId": drone_id,
    }
    return result
`;
