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


class _VerdantContinuationTransformer(_verdant_ast.NodeTransformer):
    def __init__(self, api_names, generator_names, aliases):
        self.api_names = set(api_names)
        self.generator_names = set(generator_names)
        self.aliases = aliases

    @staticmethod
    def _checkpoint():
        return _verdant_ast.Expr(value=_verdant_ast.YieldFrom(value=_verdant_ast.Call(
            func=_verdant_ast.Name(id="_verdant_checkpoint", ctx=_verdant_ast.Load()),
            args=[], keywords=[],
        )))

    def _visit_suite(self, nodes):
        visited = [self.visit(node) for node in nodes]
        return [self._checkpoint(), *visited] if visited else [self._checkpoint()]

    def visit_For(self, node):
        node = self.generic_visit(node)
        node.body = [self._checkpoint(), *node.body]
        return node

    def visit_While(self, node):
        node = self.generic_visit(node)
        node.body = [self._checkpoint(), *node.body]
        return node

    def visit_Call(self, node):
        node = self.generic_visit(node)
        call_name = _verdant_resolve_call_name(node.func, self.aliases)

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

        if call_name in self.generator_names:
            return _verdant_ast.copy_location(_verdant_ast.YieldFrom(value=node), node)
        return node


class _VerdantScopeVisitor(_verdant_ast.NodeVisitor):
    def __init__(self, api_names, aliases):
        self.api_names = set(api_names)
        self.aliases = aliases
        self.calls = set()
        self.has_api = False
        self.has_loop = False

    def visit_FunctionDef(self, node):
        return

    def visit_AsyncFunctionDef(self, node):
        return

    def visit_ClassDef(self, node):
        return

    def visit_Lambda(self, node):
        return

    def visit_Call(self, node):
        name = _verdant_resolve_call_name(node.func, self.aliases)
        if isinstance(node.func, _verdant_ast.Name) and node.func.id in self.api_names | {"spawn_drone", "wait_for"}:
            self.has_api = True
        elif name:
            self.calls.add(name)
        self.generic_visit(node)

    def visit_For(self, node):
        self.has_loop = True
        self.generic_visit(node)

    def visit_While(self, node):
        self.has_loop = True
        self.generic_visit(node)


def _verdant_scope_facts(node, api_names, aliases):
    visitor = _VerdantScopeVisitor(api_names, aliases)
    for statement in node.body:
        visitor.visit(statement)
    return visitor.calls, visitor.has_api, visitor.has_loop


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


def _verdant_transform_source(source, api_names, imported_generator_names=(), is_main=True):
    tree = _verdant_ast.parse(source, filename="main")
    api_names = set(api_names)
    imported_generator_names = set(imported_generator_names)
    aliases = _verdant_import_aliases(tree)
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

    function_facts_by_node = {
        node: _verdant_scope_facts(node, api_names, aliases)
        for node in function_nodes
    }
    generator_names = {
        node.name for node, (calls, has_api, has_loop) in function_facts_by_node.items()
        if has_api or has_loop or calls.intersection(imported_generator_names)
    }

    changed = True
    while changed:
        changed = False
        for node, (calls, _has_api, _has_loop) in function_facts_by_node.items():
            if node.name not in generator_names and calls.intersection(generator_names):
                generator_names.add(node.name)
                changed = True

    duplicate_names = {
        name for name in (node.name for node in function_nodes)
        if sum(1 for node in function_nodes if node.name == name) > 1
    }
    if duplicate_names.intersection(generator_names):
        raise _VerdantContinuationError(
            "Suspending nested functions must have unique names within a module."
        )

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
        if isinstance(node, (_verdant_ast.Name, _verdant_ast.Attribute)):
            call_name = _verdant_resolve_call_name(node, aliases)
            if call_name in generator_names | imported_generator_names:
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
                        "Suspending workspace functions must be called directly or passed directly to spawn_drone()."
                    )

    def is_class_method(node):
        parent = parent_map.get(node)
        while parent is not None:
            if isinstance(parent, _verdant_ast.ClassDef):
                return True
            parent = parent_map.get(parent)
        return False

    for node in function_nodes:
        if is_class_method(node) and node.name in generator_names:
            raise _VerdantContinuationError(
                "Class methods containing Game API calls or cooperative loops are not supported yet."
            )
        expressions = list(node.decorator_list) + list(node.args.defaults)
        expressions += [item for item in node.args.kw_defaults if item is not None]
        if any(
            isinstance(child, _verdant_ast.Call)
            and (
                (isinstance(child.func, _verdant_ast.Name) and child.func.id in api_names | generator_names | {"spawn_drone", "wait_for"})
                or _verdant_resolve_call_name(child.func, aliases) in imported_generator_names
            )
            for expression in expressions
            for child in _verdant_ast.walk(expression)
        ):
            raise _VerdantContinuationError(
                "Suspending calls in decorators or function defaults are not supported."
            )

    suspending_names = api_names | generator_names | imported_generator_names | {"spawn_drone", "wait_for"}
    for node in _verdant_ast.walk(tree):
        if isinstance(node, _verdant_ast.Lambda):
            if any(
                isinstance(child, _verdant_ast.Call)
                and (
                    _verdant_resolve_call_name(child.func, aliases) in suspending_names
                    or (isinstance(child.func, _verdant_ast.Name) and child.func.id in suspending_names)
                )
                for child in _verdant_ast.walk(node.body)
            ):
                raise _VerdantContinuationError("Suspending calls inside lambda expressions are not supported.")
        if isinstance(node, (_verdant_ast.ListComp, _verdant_ast.SetComp, _verdant_ast.DictComp, _verdant_ast.GeneratorExp)):
            if any(
                isinstance(child, _verdant_ast.Call)
                and (
                    _verdant_resolve_call_name(child.func, aliases) in suspending_names
                    or (isinstance(child.func, _verdant_ast.Name) and child.func.id in suspending_names)
                )
                for child in _verdant_ast.walk(node)
            ):
                raise _VerdantContinuationError("Suspending calls inside comprehensions are not supported.")
        if isinstance(node, _verdant_ast.ClassDef):
            _calls, has_api, has_loop = _verdant_scope_facts(node, api_names, aliases)
            if has_api or has_loop:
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

    transformer = _VerdantContinuationTransformer(
        api_names, generator_names | imported_generator_names, aliases
    )

    if not is_main:
        # Imported workspace modules keep ordinary module-level assignments and constants.
        # Gameplay/suspension at import time is rejected; module functions remain resumable.
        top_level = _VerdantScopeVisitor(api_names, aliases)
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
        if top_level.has_api or top_level.has_loop or top_level.calls.intersection(generator_names | imported_generator_names):
            raise _VerdantContinuationError(
                "Imported workspace modules cannot execute suspending Game API calls or loops at import time."
            )
        declarations = [transformer.visit(node) for node in declarations]
        module_executable = [transformer.visit(node) for node in module_executable]
        result = _verdant_ast.Module(body=declarations + module_executable, type_ignores=[])
        return _verdant_ast.unparse(_verdant_ast.fix_missing_locations(result)), sorted(generator_names)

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
    return _verdant_ast.unparse(_verdant_ast.fix_missing_locations(result)), sorted(generator_names)


def _verdant_checkpoint():
    yield {"type": "checkpoint"}


def _verdant_api_call(name, args):
    result = yield {
        "type": "api",
        "name": name,
        "args": args,
    }
    return result


def _verdant_spawn_drone(function, args):
    module_name = getattr(function, "__module__", None)
    if (
        not _verdant_is_function(function)
        or not function.__name__.isidentifier()
        or (module_name != "__main__" and module_name not in _verdant_workspace_module_names and function.__name__ not in _verdant_api_names)
    ):
        raise TypeError("spawn_drone() expects a named Python function from this workspace or a Game API function.")

    def invoke():
        function_name = getattr(function, "__name__", "")
        if function_name in _verdant_api_names:
            return (yield from _verdant_api_call(function_name, args))
        result = function(*args)
        if hasattr(result, "__next__"):
            return (yield from result)
        return result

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
    function_facts = {}
    for module_name, tree in trees.items():
        aliases = _verdant_import_aliases(tree)
        functions = [
            node for node in _verdant_ast.walk(tree)
            if isinstance(node, _verdant_ast.FunctionDef)
        ]
        function_names = {node.name for node in functions}
        for node in functions:
            function_name = node.name
            calls, has_api, has_loop = _verdant_scope_facts(node, api_names, aliases)
            qualified_calls = set()
            for called in calls:
                if called in function_names:
                    qualified_calls.add(module_name + "." + called)
                else:
                    qualified_calls.add(called)
            function_facts[module_name + "." + function_name] = (
                module_name, function_name, qualified_calls, has_api, has_loop
            )

    generator_functions = {
        name for name, (_module, _function, _calls, has_api, has_loop) in function_facts.items()
        if has_api or has_loop
    }
    changed = True
    while changed:
        changed = False
        for name, (_module, _function, calls, _has_api, _has_loop) in function_facts.items():
            if name not in generator_functions and calls.intersection(generator_functions):
                generator_functions.add(name)
                changed = True

    compiled_modules = {}
    for module_name, source in modules.items():
        tree = trees[module_name]
        aliases = _verdant_import_aliases(tree)
        imported_generators = set()
        for name in generator_functions:
            owner, function_name = name.rsplit(".", 1)
            if owner != module_name:
                imported_generators.add(name)
        compiled, _local_generators = _verdant_transform_source(
            source, api_names, imported_generators, False
        )
        compiled_modules[module_name] = compiled

    main_imported_generators = {
        name for name in generator_functions if not name.startswith("__main__.")
    }
    compiled_main, main_generators = _verdant_transform_source(
        main_source, api_names, main_imported_generators, True
    )
    return _verdant_json.dumps({
        "main": compiled_main,
        "modules": compiled_modules,
        "generators": main_generators,
    })


def _verdant_wait_for(drone_id):
    result = yield {
        "type": "wait-for",
        "droneId": drone_id,
    }
    return result
`;
