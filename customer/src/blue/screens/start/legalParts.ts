import { htmlToText } from '@/lib/html';

export interface Part {
  title: string;
  body: string;
}

/** The server's legal text cut at its headings, so each part opens with a tap. Words before the first heading have no title. */
export function legalParts(html: string): Part[] {
  const pieces = html.split(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/);
  const parts: Part[] = [];
  const first = htmlToText(pieces[0] ?? '');
  if (first) parts.push({ title: '', body: first });
  for (let i = 1; i < pieces.length; i += 2) parts.push({ title: htmlToText(pieces[i] ?? ''), body: htmlToText(pieces[i + 1] ?? '') });
  return parts;
}
