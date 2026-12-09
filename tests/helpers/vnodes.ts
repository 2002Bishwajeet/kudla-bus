import type { ComponentChildren, VNode } from 'preact';

export type Node = VNode<{ children?: ComponentChildren } & Record<string, unknown>>;

export function nodes(tree: ComponentChildren): Node[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object') return [];
  const v = tree as Node;
  return [v, ...nodes(v.props.children)];
}
