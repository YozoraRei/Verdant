/**
 * Tab behaviour: accept the open completion, otherwise indent; Shift+Tab always dedents.
 * Written against injected commands so the rule is testable without a browser.
 */
export type SmartTabDeps<View> = Readonly<{
  completionActive: (view: View) => boolean;
  acceptCompletion: (view: View) => boolean;
  indentMore: (view: View) => boolean;
  indentLess: (view: View) => boolean;
}>;

export type SmartTabBinding<View> = Readonly<{
  key: "Tab";
  run: (view: View) => boolean;
  shift: (view: View) => boolean;
}>;

export function createSmartTab<View>(deps: SmartTabDeps<View>): SmartTabBinding<View> {
  return {
    key: "Tab",
    run: view => (deps.completionActive(view) && deps.acceptCompletion(view)) || deps.indentMore(view),
    shift: view => deps.indentLess(view),
  };
}
