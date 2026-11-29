import { Fragment } from "react";
import { highlight, type Range } from "../search/albumSearch";

/** A text with the parts a search matched marked. */
export function Highlight({ text, ranges }: { text: string; ranges: readonly Range[] }) {
  if (ranges.length === 0) {
    return <>{text}</>;
  }
  return (
    <>
      {highlight(text, ranges).map((part, index) =>
        part.hit ? (
          <mark className="hit" key={index}>
            {part.text}
          </mark>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}
