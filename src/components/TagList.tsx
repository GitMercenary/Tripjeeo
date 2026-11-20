'use client';

import { useState } from 'react';

/** Shows the first few tags and a "+N more" pill that opens the rest. */
export function TagList({ tags, show = 4 }: { tags: string[]; show?: number }) {
  const [open, setOpen] = useState(false);
  const visible = open ? tags : tags.slice(0, show);
  const hidden = tags.length - show;
  return (
    <div>
      {visible.map((t) => <span key={t} className="pill">{t}</span>)}
      {hidden > 0 && (
        <button type="button" className="pill pill-more" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? 'Show less' : `+${hidden} more`}
        </button>
      )}
    </div>
  );
}
