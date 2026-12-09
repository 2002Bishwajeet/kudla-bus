import type { ComponentChildren } from 'preact';
import type { Search } from './icons';

interface ListRowProps {
  icon: typeof Search;
  label: ComponentChildren;
  note?: string;
  onClick: () => void;
}

/** A tappable row of a `ul.list`: icon, label and an optional supporting line. */
export const ListRow = ({ icon: Icon, label, note, onClick }: ListRowProps) => (
  <li>
    <button class="list-item" type="button" onClick={onClick}>
      <Icon />
      <span class="list-item-text">
        {label}
        {note && <span class="list-item-supporting">{note}</span>}
      </span>
    </button>
  </li>
);
