type EmptyStateProps = {
  message: string;
  action: string;
  /** Announce the message when it appears. */
  status?: boolean;
} & ({ href: string } | { onAction: () => void });

/** One sentence and one action, as a card (docs/DESIGN.md → Empty or error state). */
export function EmptyState(props: EmptyStateProps) {
  return (
    <div class="card empty">
      <p role={props.status ? 'status' : undefined}>{props.message}</p>
      {'href' in props ? (
        <a class="btn" href={props.href}>
          {props.action}
        </a>
      ) : (
        <button class="btn" type="button" onClick={props.onAction}>
          {props.action}
        </button>
      )}
    </div>
  );
}
