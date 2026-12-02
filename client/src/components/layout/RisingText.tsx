import { Fragment } from 'react';

// A greeting that rises into place word by word (the new chat and the Agent page). Screen readers get the sentence
// whole; with reduced motion it simply shows.
export default function RisingText({ text, delay = 0 }: { text: string; delay?: number }) {
  return (
    <span aria-label={text}>
      {text.split(' ').map((w, i) => (
        <Fragment key={i}>
          {i > 0 && ' ' /* a plain space between the moving words: the line still wraps there */}
          <span aria-hidden className="rising-word inline-block animate-in duration-500 ease-out fade-in slide-in-from-bottom-3 motion-reduce:animate-none" style={{ animationDelay: `${delay + i * 70}ms`, animationFillMode: 'both' }}>
            {w}
          </span>
        </Fragment>
      ))}
    </span>
  );
}
