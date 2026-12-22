import { useState } from 'react';

export function Bad({ open }: { open: boolean }) {
  if (open) {
    const [value] = useState(0);
    return <span>{value}</span>;
  }
  return null;
}
