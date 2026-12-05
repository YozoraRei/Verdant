/**
 * Python names offered by autocomplete. Only things that really work inside a Verdant program are
 * listed: python-vocabulary.test.ts checks every entry against CPython's builtins/keywords and the
 * runtime's removed-builtins list, so nothing unsupported can be suggested.
 */
export type VocabularyEntry = Readonly<{ name: string; detail: string; info: string }>;

export const PYTHON_BUILTINS: readonly VocabularyEntry[] = [
  { name: "print", detail: "(*values)", info: "Show values in the editor console." },
  { name: "range", detail: "(stop) / (start, stop[, step])", info: "A sequence of integers, usually used in a for loop." },
  { name: "len", detail: "(sequence)", info: "Number of items in a list, string or dictionary." },
  { name: "enumerate", detail: "(iterable)", info: "Pairs each item with its index: for i, x in enumerate(items)." },
  { name: "int", detail: "(value)", info: "Convert to an integer." },
  { name: "float", detail: "(value)", info: "Convert to a decimal number." },
  { name: "str", detail: "(value)", info: "Convert to text." },
  { name: "bool", detail: "(value)", info: "Convert to True or False." },
  { name: "list", detail: "(iterable)", info: "Create a list." },
  { name: "dict", detail: "()", info: "Create a dictionary." },
  { name: "tuple", detail: "(iterable)", info: "Create a tuple." },
  { name: "set", detail: "(iterable)", info: "Create a set." },
  { name: "abs", detail: "(number)", info: "Absolute value." },
  { name: "min", detail: "(a, b, ...)", info: "Smallest value." },
  { name: "max", detail: "(a, b, ...)", info: "Largest value." },
  { name: "sum", detail: "(iterable)", info: "Add up all items." },
  { name: "sorted", detail: "(iterable)", info: "A new sorted list." },
  { name: "reversed", detail: "(sequence)", info: "Iterate in reverse order." },
  { name: "zip", detail: "(a, b, ...)", info: "Pair up items from several sequences." },
  { name: "round", detail: "(number[, digits])", info: "Round a number." },
  { name: "any", detail: "(iterable)", info: "True if any item is true." },
  { name: "all", detail: "(iterable)", info: "True if every item is true." },
  { name: "isinstance", detail: "(value, type)", info: "Check the type of a value." },
  { name: "divmod", detail: "(a, b)", info: "Quotient and remainder." },
  { name: "pow", detail: "(base, exponent)", info: "Raise to a power." },
  { name: "chr", detail: "(code)", info: "Character for a code point." },
  { name: "ord", detail: "(character)", info: "Code point of a character." },
  { name: "repr", detail: "(value)", info: "Developer-friendly text of a value." },
];

/** Keywords usable in Verdant programs. Imports resolve only to .py files in this workspace. */
export const PYTHON_KEYWORDS: readonly string[] = [
  "for", "while", "if", "elif", "else", "in", "not", "and", "or", "True", "False", "None", "def", "return", "import", "from", "as",
  "break", "continue", "pass", "is", "lambda", "try", "except", "finally", "raise", "class", "del", "assert",
  "global", "nonlocal",
];
