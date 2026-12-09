/**
 * Experimental Python AST-to-generator transform for the shared-Pyodide migration.
 *
 * Not connected to the live runtime: the worker still uses blocking SharedArrayBuffer RPC.
 * This first slice converts direct Game API calls and statically-known local helper calls
 * into generator suspension points without changing player-facing Python syntax.
 *
 * The transformed source defines _verdant_main(); the host must drive its generator and
 * provide _verdant_api_call. Imported-module call graphs are not inferred yet.
 */
export const PYTHON_CONTINUATION_TRANSFORM_SOURCE = String.raw`
import ast as _ast


class _VerdantContinuationError(Exception):
    pass


class _VerdantContinuationTransformer(_ast.NodeTransformer):
    def __init__(self, api_names, generator_names):
        self.api_names = set(api_names)
        self.generator_names = set(generator_names)

    def visit_Call(self, node):
        node = self.generic_visit(node)
        if isinstance(node.func, _ast.Name) and node.func.id in self.api_names:
            if any(isinstance(arg, _ast.Starred) for arg in node.args):
                raise _VerdantContinuationError(
                    "Starred arguments are not supported for Game API calls (line %s)." % node.lineno
                )
            if any(keyword.arg is None for keyword in node.keywords):
                raise _VerdantContinuationError(
                    "Expanded keyword arguments are not supported for Game API calls (line %s)." % node.lineno
                )
            args = _ast.List(elts=node.args, ctx=_ast.Load())
            kwargs = _ast.Dict(
                keys=[_ast.Constant(value=kw.arg) for kw in node.keywords],
                values=[kw.value for kw in node.keywords],
            )
            call = _ast.Call(
                func=_ast.Name(id="_verdant_api_call", ctx=_ast.Load()),
                args=[_ast.Constant(value=node.func.id), args, kwargs],
                keywords=[],
            )
            return _ast.copy_location(_ast.YieldFrom(value=call), node)
        if isinstance(node.func, _ast.Name) and node.func.id in self.generator_names:
            return _ast.copy_location(_ast.YieldFrom(value=node), node)
        return node


def _verdant_function_calls(function_node):
    calls = set()
    for child in _ast.walk(function_node):
        if child is function_node:
            continue
        if isinstance(child, (_ast.FunctionDef, _ast.AsyncFunctionDef, _ast.Lambda)):
            continue
        if isinstance(child, _ast.Call) and isinstance(child.func, _ast.Name):
            calls.add(child.func.id)
    return calls


def _verdant_contains_api_call(function_node, api_names):
    for child in _ast.walk(function_node):
        if child is function_node:
            continue
        if isinstance(child, (_ast.FunctionDef, _ast.AsyncFunctionDef, _ast.Lambda)):
            continue
        if isinstance(child, _ast.Call) and isinstance(child.func, _ast.Name):
            if child.func.id in api_names:
                return True
    return False


def _verdant_assigned_names(nodes):
    names = set()

    class Collector(_ast.NodeVisitor):
        def visit_Name(self, node):
            if isinstance(node.ctx, (_ast.Store, _ast.Del)):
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


def _verdant_transform_source(source, api_names, imported_generator_names=()):
    tree = _ast.parse(source, filename="main")
    api_names = set(api_names)
    functions = {
        node.name: node for node in tree.body
        if isinstance(node, _ast.FunctionDef)
    }
    if any(isinstance(node, _ast.AsyncFunctionDef) for node in _ast.walk(tree)):
        raise _VerdantContinuationError(
            "Player scripts must use ordinary def functions; async def is not supported."
        )
    if any(isinstance(node, _ast.Await) for node in _ast.walk(tree)):
        raise _VerdantContinuationError("await expressions are not supported in player scripts.")

    top_level_functions = set(functions.values())
    for node in _ast.walk(tree):
        if isinstance(node, _ast.FunctionDef) and node not in top_level_functions:
            if _verdant_contains_api_call(node, api_names):
                raise _VerdantContinuationError(
                    "Game API calls inside nested functions or class methods are not supported yet."
                )
        if isinstance(node, _ast.FunctionDef):
            expressions = list(node.decorator_list) + list(node.args.defaults)
            expressions += [item for item in node.args.kw_defaults if item is not None]
            if any(
                isinstance(child, _ast.Call)
                and isinstance(child.func, _ast.Name)
                and child.func.id in api_names
                for expression in expressions
                for child in _ast.walk(expression)
            ):
                raise _VerdantContinuationError(
                    "Game API calls in decorators or function defaults are not supported."
                )

    imported_generator_names = set(imported_generator_names)
    generator_names = {
        name for name, node in functions.items()
        if _verdant_contains_api_call(node, api_names)
        or (_verdant_function_calls(node) & imported_generator_names)
    }
    changed = True
    while changed:
        changed = False
        for name, node in functions.items():
            if name not in generator_names and _verdant_function_calls(node) & generator_names:
                generator_names.add(name)
                changed = True

    for node in _ast.walk(tree):
        if isinstance(node, _ast.FunctionDef) and node not in top_level_functions:
            if _verdant_function_calls(node) & (generator_names | imported_generator_names):
                raise _VerdantContinuationError(
                    "Nested functions and class methods cannot call suspending helpers yet."
                )
        if isinstance(node, _ast.ClassDef) and _verdant_contains_api_call(node, api_names):
            raise _VerdantContinuationError(
                "Game API calls in class bodies are not supported yet."
            )

    # Yield is invalid inside lambdas and comprehensions; fail closed instead of
    # generating code with subtly different or invalid Python semantics.
    for node in _ast.walk(tree):
        if isinstance(node, _ast.Lambda):
            if any(
                isinstance(child, _ast.Call)
                and isinstance(child.func, _ast.Name)
                and child.func.id in api_names | generator_names
                for child in _ast.walk(node.body)
            ):
                raise _VerdantContinuationError("Game API calls inside lambda expressions are not supported.")
        if isinstance(node, (_ast.ListComp, _ast.SetComp, _ast.DictComp, _ast.GeneratorExp)):
            if any(
                isinstance(child, _ast.Call)
                and isinstance(child.func, _ast.Name)
                and child.func.id in api_names | generator_names
                for child in _ast.walk(node)
            ):
                raise _VerdantContinuationError("Game API calls inside comprehensions are not supported.")

    declarations = []
    executable = []
    for node in tree.body:
        if isinstance(node, (_ast.FunctionDef, _ast.ClassDef, _ast.Import, _ast.ImportFrom)):
            declarations.append(node)
        elif isinstance(node, _ast.Expr) and isinstance(node.value, _ast.Constant) and isinstance(node.value.value, str):
            declarations.append(node)
        else:
            executable.append(node)

    transformer = _VerdantContinuationTransformer(
        api_names, generator_names | set(imported_generator_names)
    )
    declarations = [transformer.visit(node) for node in declarations]
    executable = [transformer.visit(node) for node in executable]

    main_body = []
    global_names = _verdant_assigned_names(executable)
    if global_names:
        main_body.append(_ast.Global(names=global_names))
    main_body.extend(executable)
    main_body.append(_ast.If(
        test=_ast.Constant(value=False),
        body=[_ast.Expr(value=_ast.Yield(value=_ast.Constant(value=None)))],
        orelse=[],
    ))
    main_function = _ast.FunctionDef(
        name="_verdant_main",
        args=_ast.arguments(
            posonlyargs=[], args=[], vararg=None, kwonlyargs=[], kw_defaults=[],
            kwarg=None, defaults=[],
        ),
        body=main_body,
        decorator_list=[],
        returns=None,
        type_comment=None,
    )
    result = _ast.Module(body=declarations + [main_function], type_ignores=[])
    return _ast.unparse(_ast.fix_missing_locations(result)), sorted(generator_names)


def _verdant_api_call(name, args, kwargs):
    result = yield {
        "type": "api",
        "name": name,
        "args": args,
        "kwargs": kwargs,
    }
    return result
`;
