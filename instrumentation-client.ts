/** Next calls this the moment any navigation starts. lib/navigating.ts listens. */
export function onRouterTransitionStart(url: string, type: "push" | "replace" | "traverse") {
  window.dispatchEvent(new CustomEvent("screen-change", { detail: { url, type } }));
}
