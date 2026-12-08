import {
  type ApiDescriptor, type ApiParam, type GameApiDefinition, type PythonApiManifest, type UnlockCondition,
} from "./api-types.ts";

const PYTHON_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PYTHON_RESERVED = new Set(["None", "True", "False", "and", "as", "assert", "break", "class", "continue", "def", "del", "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try", "while", "with", "yield"]);

function assertPythonName(kind: string, name: string): void {
  if (!PYTHON_IDENTIFIER.test(name) || PYTHON_RESERVED.has(name)) {
    throw new RangeError(`${kind} "${name}" is not a valid Python identifier.`);
  }
}

/**
 * Central catalogue of everything the player's Python can call. It holds metadata and
 * handlers only; the Python worker is generated from `pythonManifest()` and contains no
 * game logic, so adding an API never requires touching the runtime.
 */
export class GameApiRegistry {
  readonly #apis = new Map<string, GameApiDefinition>();
  readonly #constants = new Map<string, string>();
  readonly #namespaces = new Map<string, Record<string, string>>();

  register(definition: GameApiDefinition): this {
    assertPythonName("API name", definition.name);
    if (this.#apis.has(definition.name) || this.#constants.has(definition.name) || this.#namespaces.has(definition.name)) {
      throw new RangeError(`"${definition.name}" is already registered.`);
    }
    if (!Number.isInteger(definition.ticks) || definition.ticks < 0) {
      throw new RangeError(`${definition.name}: ticks must be a non-negative integer.`);
    }
    if (definition.kind === "action" && definition.ticks === 0) {
      throw new RangeError(`${definition.name}: actions must cost at least 1 tick.`);
    }
    const seen = new Set<string>();
    let optionalSeen = false;
    for (const param of definition.params) {
      assertPythonName("Parameter name", param.name);
      if (seen.has(param.name)) throw new RangeError(`${definition.name}: duplicate parameter "${param.name}".`);
      seen.add(param.name);
      if (optionalSeen && !param.optional) throw new RangeError(`${definition.name}: required parameter "${param.name}" cannot follow an optional one.`);
      optionalSeen ||= param.optional === true;
    }
    this.#apis.set(definition.name, definition);
    return this;
  }

  registerConstant(name: string, value: string): this {
    assertPythonName("Constant name", name);
    if (this.#apis.has(name) || this.#constants.has(name) || this.#namespaces.has(name)) {
      throw new RangeError(`"${name}" is already registered.`);
    }
    this.#constants.set(name, value);
    return this;
  }

  registerNamespace(name: string, members: Readonly<Record<string, string>>): this {
    assertPythonName("Namespace name", name);
    if (this.#apis.has(name) || this.#constants.has(name) || this.#namespaces.has(name)) {
      throw new RangeError(`"${name}" is already registered.`);
    }
    for (const member of Object.keys(members)) assertPythonName("Namespace member", member);
    this.#namespaces.set(name, { ...members });
    return this;
  }

  get(name: string): GameApiDefinition | undefined {
    return this.#apis.get(name);
  }

  list(): readonly GameApiDefinition[] {
    return [...this.#apis.values()];
  }

  names(): readonly string[] {
    return [...this.#apis.keys()];
  }

  /** Research nodes referenced by unlock conditions, for validating against the research tree. */
  referencedResearchNodes(): readonly string[] {
    const nodes = new Set<string>();
    for (const api of this.#apis.values()) if (api.unlock.kind === "research") nodes.add(api.unlock.node);
    return [...nodes];
  }

  /** Bindings for the Python worker. Locked APIs are included on purpose: calling one gives a clear "locked" error rather than NameError. */
  pythonManifest(): PythonApiManifest {
    return {
      apis: this.list().map(api => ({
        name: api.name,
        params: api.params.map(p => p.name),
        minArgs: api.params.filter(p => !p.optional).length,
        doc: formatDoc(api),
      })),
      constants: Object.fromEntries(this.#constants),
      namespaces: Object.fromEntries([...this.#namespaces].map(([name, members]) => [name, { ...members }])),
    };
  }

  /** Editor-facing metadata (autocomplete, tooltips) including current unlock state. */
  describe(isUnlocked: (condition: UnlockCondition) => boolean): readonly ApiDescriptor[] {
    return this.list().map(api => {
      const unlocked = isUnlocked(api.unlock);
      return {
        name: api.name,
        group: api.group,
        kind: api.kind,
        signature: api.signature ?? formatSignature(api.name, api.params),
        summary: api.summary,
        params: api.params,
        returns: api.returns,
        ticks: api.ticks,
        unlocked,
        unlockHint: unlocked ? null : lockedHint(api),
      };
    });
  }
}

export function formatSignature(name: string, params: readonly ApiParam[]): string {
  return `${name}(${params.map(p => (p.optional ? `${p.name}=${p.defaultText ?? "None"}` : p.name)).join(", ")})`;
}

export function lockedHint(api: Pick<GameApiDefinition, "name" | "unlock">): string | null {
  return api.unlock.kind === "research" ? `Research "${api.unlock.node}" to unlock ${api.name}().` : null;
}

function formatDoc(api: GameApiDefinition): string {
  const lines = [`${api.signature ?? formatSignature(api.name, api.params)} -> ${api.returns}`, "", api.summary];
  if (!api.signature) for (const param of api.params) lines.push(`  ${param.name}: ${param.description}`);
  return lines.join("\n");
}
