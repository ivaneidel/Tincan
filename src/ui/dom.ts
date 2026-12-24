import { createElement, type IconNode } from 'lucide'

type Child = Node | string | null | undefined | false
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener)
    else if (k in el && k !== 'list') (el as any)[k] = v
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  el.append(...children.filter((c): c is Node | string => !!c))
  return el
}
export function icon(node: IconNode, size = 22) {
  return createElement(node, { width: size, height: size, 'stroke-width': 1.9, 'aria-hidden': 'true' })
}
/** `act` is a stable name for tests, whatever the language. */
export const iconButton = (node: IconNode, label: string, onclick: () => void, act = '') =>
  h('button', { className: 'icon-btn ' + act, type: 'button', 'aria-label': label, title: label, onclick }, icon(node))

/** The string between two cans: taut when direct, sagging through relays, cut when nobody is there. */
export function line(route: string, trying: boolean) {
  const box = h('span', { className: `line ${route}${trying ? ' trying' : ''}`, 'aria-hidden': 'true' })
  const string = route === 'direct' ? 'M13 9H59' : route === 'relay' ? 'M13 9Q36 23 59 9' : 'M13 9Q22 10 24 18M59 9Q50 10 48 18'
  box.innerHTML = `<svg viewBox="0 0 72 22"><path class="string" d="${string}"/><path class="can" d="M2 3h9q2 0 2 2v8q0 2-2 2H2zM70 3h-9q-2 0-2 2v8q0 2 2 2h9z"/></svg>`
  return box
}
